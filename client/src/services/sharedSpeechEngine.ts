import {
  isDurationEligibleForSyncRest,
  MAX_SYNC_REST_DURATION_SEC,
  resolveSpeechLanguageModeSpec,
  selectPostCaptureSpeechRoute,
} from '@shared/speechPolicy.js';
import type {
  RecordingDurableState,
  SpeechTranscriptionResult,
} from '@shared/types.js';
import type { RecordedAudio, StartRecordingOptions } from '../hooks/useAudioRecorder.ts';
import type { SpeechProviderId } from '../types/storage.ts';
import {
  submitSpeechBatchWithSarvam,
  transcribeAudioWithSarvam,
  transcribeSavedAudioDurationAware,
} from './apiClient.ts';
import { RealtimeSttClient } from './realtimeSttClient.ts';
import { startBrowserLiveRecognition } from './speechRecognition.ts';

export interface SharedSpeechSessionParams {
  speechProviderId: SpeechProviderId;
  sarvamSpeechConfigured: boolean;
  allowCloudSpeech: boolean;
  isOffline: boolean;
  languageModeOrCode: string;
  sttModeOverride?: 'transcribe' | 'codemix';
  streamType?: 'fast' | 'balanced';
  endpointing?: 'vad' | 'manual';
  saveAudioLocally?: boolean;
  deviceId?: string;
  startRecording: (opts?: StartRecordingOptions) => Promise<boolean>;
  stopRecording: () => Promise<RecordedAudio | null>;
  flushPcm: () => void;
  onStateChange?: (state: RecordingDurableState, statusNote?: string) => void;
  onPartialTranscript?: (combinedText: string, detectedLanguage?: string) => void;
  onFinalSegment?: (
    combinedText: string,
    detectedLanguage?: string,
    languageProbability?: number
  ) => void;
  onAudioSavedBeforeStt?: (audio: RecordedAudio, partialSoFar: string) => Promise<void> | void;
  onBatchJobCreated?: (jobId: string, state: string) => void;
  onCompleted?: (result: SpeechTranscriptionResult & { audio: RecordedAudio | null }) => void;
  onRecoverableError?: (
    errorMessage: string,
    context: {
      audio: RecordedAudio | null;
      partialText: string;
      detectedLanguage?: string;
      errorCode?: string;
    }
  ) => void;
}

export interface SharedSpeechSessionHandle {
  stopAndFinalize: () => Promise<void>;
  abort: () => void;
  getAccumulatedTranscript: () => string;
  getDetectedLanguage: () => string | undefined;
}

/**
 * Joins committed VAD segments with current active partial without overwriting
 * earlier spoken sentences during continuous >30s recordings.
 */
export function combineCommittedAndPartialSegments(
  committedSegments: string[],
  activePartial: string
): string {
  const cleanCommitted = committedSegments.map((s) => s.trim()).filter(Boolean);
  const partialClean = activePartial.trim();
  if (partialClean) {
    // Avoid duplicating identical tail if upstream emitted duplicate partial == last final
    const last = cleanCommitted[cleanCommitted.length - 1];
    if (last && (last === partialClean || partialClean === last)) {
      return cleanCommitted.join(' ');
    }
    return [...cleanCommitted, partialClean].join(' ');
  }
  return cleanCommitted.join(' ');
}

/**
 * Shared Speech Engine used consistently by Voice Bridge and Civic Help:
 * 1) Realtime WebSocket AudioWorklet 16 kHz PCM capture (continuous >30s without forced stop)
 * 2) Pre-transcription persistence hook BEFORE calling REST or Batch fallback
 * 3) Strict duration-aware fallback routing (<=30s REST, >30s Batch — never >30s REST!)
 */
export async function startSharedSpeechSession(
  params: SharedSpeechSessionParams
): Promise<SharedSpeechSessionHandle | null> {
  const spec = resolveSpeechLanguageModeSpec(params.languageModeOrCode, params.sttModeOverride);
  const committedSegments: string[] = [];
  let activePartial = '';
  let lastDetectedLang: string | undefined;
  let lastLangProb: number | undefined;
  let wsClient: RealtimeSttClient | null = null;
  let stopBrowserSpeech: (() => void) | null = null;
  let wsErrorOccurred: string | null = null;
  let finalized = false;

  const getCombined = () => combineCommittedAndPartialSegments(committedSegments, activePartial);

  params.onStateChange?.('REQUESTING_MICROPHONE', 'Requesting microphone permission...');

  // Route 1: Realtime WebSocket Streaming (Primary for Voice Bridge & Civic Help)
  const useRealtimePrimary =
    params.speechProviderId === 'sarvam_realtime' &&
    params.sarvamSpeechConfigured &&
    params.allowCloudSpeech &&
    !params.isOffline;

  if (useRealtimePrimary) {
    const client = new RealtimeSttClient();
    wsClient = client;

    try {
      await client.connect(
        {
          languageCode: spec.wsLanguageCode,
          mode: spec.mode,
          streamType: params.streamType ?? 'balanced',
          endpointing: params.endpointing ?? 'vad',
          allowCloud: true,
        },
        {
          onPartial: (partial, detected) => {
            if (detected) lastDetectedLang = detected;
            activePartial = partial;
            const full = getCombined();
            params.onPartialTranscript?.(full, lastDetectedLang);
          },
          onFinal: (finalSeg, detected, prob) => {
            if (detected) lastDetectedLang = detected;
            if (typeof prob === 'number') lastLangProb = prob;
            const cleanSeg = finalSeg.trim();
            if (cleanSeg) {
              const prevLast = committedSegments[committedSegments.length - 1];
              if (prevLast !== cleanSeg) {
                committedSegments.push(cleanSeg);
              }
            }
            activePartial = '';
            const full = getCombined();
            params.onFinalSegment?.(full, lastDetectedLang, lastLangProb);
          },
          onError: (_code, msg, recoverable) => {
            if (!recoverable) {
              wsErrorOccurred = msg;
            }
          },
        }
      );

      const started = await params.startRecording({
        saveAudioBlob: params.saveAudioLocally !== false,
        deviceId: params.deviceId,
        onPcmFrame: (pcmBuf) => {
          client.sendPcmFrame(pcmBuf);
        },
      });

      if (!started) {
        client.stop();
        wsClient = null;
        params.onStateChange?.('IDLE');
        return null;
      }

      params.onStateChange?.(
        'RECORDING',
        `Streaming live 16 kHz PCM to Sarvam Saaras v4 (${spec.shortLabel})...`
      );
    } catch (err) {
      client.stop();
      wsClient = null;
      const errMsg = err instanceof Error ? err.message : 'Unable to open realtime speech stream.';
      wsErrorOccurred = errMsg;
      // Do not give up on recording! Start local capture so audio can use REST (<=30s) or Batch (>30s)
      const started = await params.startRecording({
        saveAudioBlob: true,
        deviceId: params.deviceId,
      });
      if (!started) {
        params.onStateChange?.('IDLE');
        return null;
      }
      params.onStateChange?.(
        'RECORDING',
        `Realtime stream unavailable (${errMsg}) — recording locally for duration-aware fallback.`
      );
    }
  } else if (
    params.speechProviderId === 'browser_speech' &&
    !params.isOffline
  ) {
    const started = await params.startRecording({
      saveAudioBlob: params.saveAudioLocally !== false,
      deviceId: params.deviceId,
    });
    if (!started) {
      params.onStateChange?.('IDLE');
      return null;
    }
    params.onStateChange?.('RECORDING', 'Listening with Browser SpeechRecognition...');
    stopBrowserSpeech = startBrowserLiveRecognition(spec.wsLanguageCode === 'auto' ? 'en-IN' : spec.wsLanguageCode, {
      onInterimTranscript: (txt) => {
        activePartial = txt;
        params.onPartialTranscript?.(getCombined(), lastDetectedLang);
      },
      onFinalTranscript: (txt) => {
        const clean = txt.trim();
        if (clean) committedSegments.push(clean);
        activePartial = '';
        params.onFinalSegment?.(getCombined(), lastDetectedLang, undefined);
      },
      onError: (msg) => {
        wsErrorOccurred = msg;
      },
      onEnd: () => {
        stopBrowserSpeech = null;
      },
    });
  } else {
    // REST/Batch post-capture OR manual local recording
    const started = await params.startRecording({
      saveAudioBlob: true,
      deviceId: params.deviceId,
    });
    if (!started) {
      params.onStateChange?.('IDLE');
      return null;
    }
    params.onStateChange?.(
      'RECORDING',
      params.speechProviderId === 'sarvam_saaras' && params.sarvamSpeechConfigured && params.allowCloudSpeech && !params.isOffline
        ? `Recording for Sarvam duration-aware STT (${spec.shortLabel})...`
        : 'Recording local audio (saved in IndexedDB after stop)...'
    );
  }

  return {
    getAccumulatedTranscript: getCombined,
    getDetectedLanguage: () => lastDetectedLang,
    abort: () => {
      finalized = true;
      wsClient?.stop();
      wsClient = null;
      stopBrowserSpeech?.();
      stopBrowserSpeech = null;
      void params.stopRecording();
    },
    stopAndFinalize: async () => {
      if (finalized) return;
      finalized = true;

      params.onStateChange?.('AUDIO_CAPTURED', 'Finalizing captured audio stream...');
      params.flushPcm();
      if (wsClient) {
        wsClient.endTurnGracefully();
        await new Promise((r) => setTimeout(r, 1100));
      }
      if (stopBrowserSpeech) {
        stopBrowserSpeech();
        stopBrowserSpeech = null;
      }

      const audio = await params.stopRecording();
      wsClient?.stop();
      wsClient = null;

      const streamingTranscript = getCombined().trim();

      // Guarantee full audio + partials are saved to IndexedDB BEFORE any transcription fallback!
      if (audio && params.onAudioSavedBeforeStt) {
        await params.onAudioSavedBeforeStt(audio, streamingTranscript);
      }
      params.onStateChange?.('SAVED_LOCALLY', 'Audio preserved in IndexedDB.');

      const useCloudFallback =
        params.sarvamSpeechConfigured &&
        params.allowCloudSpeech &&
        !params.isOffline &&
        (params.speechProviderId === 'sarvam_saaras' ||
          (params.speechProviderId === 'sarvam_realtime' && (!streamingTranscript || Boolean(wsErrorOccurred))));

      if (useCloudFallback && audio && audio.byteSize > 0) {
        const route = selectPostCaptureSpeechRoute({ durationSec: audio.durationSec });
        params.onStateChange?.(
          'TRANSCRIBING',
          route === 'batch'
            ? `Recording is ${Math.round(audio.durationSec)}s (>30s) — routing to Sarvam Batch STT (${spec.mode})...`
            : `Transcribing ${Math.round(audio.durationSec)}s clip via Sarvam REST STT (${spec.mode})...`
        );

        const sttRes = await transcribeSavedAudioDurationAware({
          blob: audio.blob,
          mimeType: audio.mimeType,
          durationSec: audio.durationSec,
          languageCode: spec.restBatchLanguageCode,
          mode: spec.mode,
          allowCloud: params.allowCloudSpeech,
          isOffline: params.isOffline,
          onBatchJobCreated: params.onBatchJobCreated,
        });

        params.onStateChange?.('TRANSCRIPTION_FINALIZING');
        if (sttRes.success && sttRes.transcript) {
          params.onStateChange?.('TRANSCRIPT_READY');
          params.onCompleted?.({ ...sttRes, audio });
          return;
        }

        params.onStateChange?.('FAILED_RETRYABLE', sttRes.error);
        params.onRecoverableError?.(
          sttRes.error ??
            'Speech transcription did not return text. Your audio and partial transcript are safely preserved.',
          {
            audio,
            partialText: streamingTranscript,
            detectedLanguage: lastDetectedLang,
            errorCode: sttRes.errorCode,
          }
        );
        return;
      }

      if (streamingTranscript) {
        params.onStateChange?.('TRANSCRIPT_READY');
        params.onCompleted?.({
          transcript: streamingTranscript,
          languageCode: lastDetectedLang ?? spec.wsLanguageCode,
          detectedLanguage: lastDetectedLang ?? spec.wsLanguageCode,
          languageProbability: lastLangProb,
          provider:
            params.speechProviderId === 'browser_speech'
              ? 'browser_speech'
              : 'sarvam_saaras_realtime',
          routeUsed: params.speechProviderId === 'browser_speech' ? 'browser' : 'realtime',
          model: 'saaras:v4',
          mode: spec.mode,
          success: true,
          audio,
        });
        return;
      }

      if (wsErrorOccurred) {
        params.onStateChange?.('FAILED_RETRYABLE', wsErrorOccurred);
        params.onRecoverableError?.(wsErrorOccurred, {
          audio,
          partialText: streamingTranscript,
          detectedLanguage: lastDetectedLang,
        });
        return;
      }

      if (params.speechProviderId === 'manual_audio' || !params.allowCloudSpeech || params.isOffline || !params.sarvamSpeechConfigured) {
        params.onStateChange?.('NEEDS_REVIEW', 'Local audio captured; enter or edit transcript below.');
        params.onCompleted?.({
          transcript: '',
          languageCode: spec.wsLanguageCode,
          detectedLanguage: 'unknown',
          provider: 'manual_audio',
          routeUsed: 'manual',
          success: true,
          audio,
        });
        return;
      }

      params.onStateChange?.(
        'FAILED_RETRYABLE',
        'No speech transcript received. Your recording is saved — click Retry Transcription or type below.'
      );
      params.onRecoverableError?.(
        'No speech transcript received. Your recording is saved — click Retry Transcription or type below.',
        {
          audio,
          partialText: streamingTranscript,
          detectedLanguage: lastDetectedLang,
        }
      );
    },
  };
}

/**
 * Explicitly retries or runs REST (<=30s) or Batch (>30s) on a persisted audio recording.
 * Enforces the 30s REST firewall strictly so long recordings always route to Batch.
 */
export async function transcribeSavedAudioWithExplicitRoute(params: {
  blob: Blob;
  mimeType: string;
  durationSec?: number;
  languageModeOrCode: string;
  sttModeOverride?: 'transcribe' | 'codemix';
  forceRoute?: 'auto' | 'rest' | 'batch';
  allowCloudSpeech: boolean;
  isOffline: boolean;
  clientRequestId?: string;
  onBatchJobCreated?: (jobId: string, state: string) => void;
}): Promise<SpeechTranscriptionResult> {
  const spec = resolveSpeechLanguageModeSpec(params.languageModeOrCode, params.sttModeOverride);

  if (params.forceRoute === 'rest') {
    if (!isDurationEligibleForSyncRest(params.durationSec)) {
      return {
        transcript: '',
        languageCode: spec.restBatchLanguageCode,
        detectedLanguage: 'unknown',
        provider: 'sarvam_saaras',
        routeUsed: 'rest',
        errorCode: 'DURATION_EXCEEDS_REST_LIMIT',
        retryableWithBatch: true,
        success: false,
        error: `Audio is ${Math.round(params.durationSec ?? 0)}s (> ${MAX_SYNC_REST_DURATION_SEC}s). Synchronous REST is blocked; use Batch STT instead.`,
      };
    }
    return transcribeAudioWithSarvam({
      blob: params.blob,
      mimeType: params.mimeType,
      languageCode: spec.restBatchLanguageCode,
      mode: spec.mode,
      allowCloud: params.allowCloudSpeech,
      isOffline: params.isOffline,
      durationSec: params.durationSec,
    });
  }

  if (params.forceRoute === 'batch') {
    const batchRes = await submitSpeechBatchWithSarvam({
      blob: params.blob,
      mimeType: params.mimeType,
      languageCode: spec.restBatchLanguageCode,
      mode: spec.mode,
      allowCloud: params.allowCloudSpeech,
      isOffline: params.isOffline,
      clientRequestId: params.clientRequestId,
      waitMs: 9000,
    });
    if (batchRes.jobId) params.onBatchJobCreated?.(batchRes.jobId, batchRes.jobState);
    if (batchRes.success && batchRes.jobState === 'Completed') {
      return {
        transcript: batchRes.transcript,
        languageCode: batchRes.languageCode,
        detectedLanguage: batchRes.detectedLanguage,
        languageProbability: batchRes.languageProbability,
        provider: 'sarvam_saaras_batch',
        routeUsed: 'batch',
        model: batchRes.model,
        mode: batchRes.mode,
        jobId: batchRes.jobId,
        success: true,
      };
    }
    // Continue polling via shared duration-aware router
  }

  return transcribeSavedAudioDurationAware({
    blob: params.blob,
    mimeType: params.mimeType,
    durationSec: params.durationSec,
    languageCode: spec.restBatchLanguageCode,
    mode: spec.mode,
    allowCloud: params.allowCloudSpeech,
    isOffline: params.isOffline,
    preferBatch: params.forceRoute === 'batch',
    clientRequestId: params.clientRequestId,
    onBatchJobCreated: params.onBatchJobCreated,
  });
}
