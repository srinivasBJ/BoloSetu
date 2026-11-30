import React, { useEffect, useRef, useState } from 'react';
import {
  Delete02Icon,
  InformationCircleIcon,
  Mic01Icon,
  RefreshIcon,
  RotateLeft01Icon,
  StopCircleIcon,
} from '@hugeicons/core-free-icons';
import {
  SUPPORTED_LANGUAGES,
  detectLanguageWithMix,
  getLanguageConfig,
} from '@shared/languages.js';
import { VERIFIED_PHRASEBOOK } from '@shared/phrasebook.js';
import {
  CIVIC_SPEECH_LANGUAGE_MODES,
  isDurationEligibleForSyncRest,
  MAX_SYNC_REST_DURATION_SEC,
  resolveSpeechLanguageModeSpec,
  selectPostCaptureSpeechRoute,
} from '@shared/speechPolicy.js';
import type { RecordingDurableState } from '@shared/types.js';
import {
  formatAudioDuration,
  useAudioRecorder,
  type RecordedAudio,
} from '../hooks/useAudioRecorder.ts';
import { DURABLE_STATE_LABELS } from '../services/civicDraftStateMachine.ts';
import {
  startSharedSpeechSession,
  transcribeSavedAudioWithExplicitRoute,
  type SharedSpeechSessionHandle,
} from '../services/sharedSpeechEngine.ts';
import { getSpeechProviderInfo } from '../services/speechRecognition.ts';
import type { SpeechProviderId } from '../types/storage.ts';
import { AudioBlobPlayer } from './AudioBlobPlayer.tsx';
import { MicrophonePermissionHelp } from './MicrophonePermissionHelp.tsx';
import { Ripple } from './react-bits/Ripple.tsx';
import { Icon } from './ui/Icon.tsx';

export type TranscriptionLifecycleState = 'idle' | 'pending' | 'completed' | 'failed';

interface VoiceInputPanelProps {
  speakerLabel: string;
  language: string;
  allowAutoDetect?: boolean;
  enableCivicLanguageModes?: boolean;
  onLanguageChange?: (code: string) => void;
  transcript: string;
  onTranscriptChange: (value: string) => void;
  rawTranscript?: string;
  onRawTranscriptChange?: (value: string) => void;
  isOffline: boolean;
  speechProviderId: SpeechProviderId;
  sarvamSpeechConfigured: boolean;
  allowCloudSpeech: boolean;
  preferredDeviceId?: string;
  saveAudioLocally?: boolean;
  actionLabel: string;
  actionBusy?: boolean;
  restoredAudio?: RecordedAudio | null;
  restoredDurableState?: RecordingDurableState;
  restoredPartialTranscript?: string;
  restoredBatchJobId?: string;
  restoredError?: string | null;
  clientRequestId?: string;
  onAudioCapturedForDurableSave?: (
    audio: RecordedAudio,
    partialTranscript: string
  ) => Promise<void> | void;
  onDurableStateChange?: (state: RecordingDurableState, note?: string) => void;
  onPartialTranscriptUpdate?: (partial: string, detectedLanguage?: string) => void;
  onBatchJobUpdate?: (jobId: string, state: string) => void;
  onClearSavedAudio?: () => Promise<void> | void;
  onSubmit: (payload: {
    audio: RecordedAudio | null;
    speechProviderUsed: string;
    detectedLanguage?: string;
    routeUsed?: string;
    rawTranscript?: string;
  }) => void;
  phraseFilter?: Array<
    'civic_complaint' | 'bridge_dialogue' | 'agent_query' | 'confirmation' | 'greeting'
  >;
  compactHeader?: boolean;
}

export const VoiceInputPanel: React.FC<VoiceInputPanelProps> = ({
  speakerLabel,
  language,
  allowAutoDetect = false,
  enableCivicLanguageModes = false,
  onLanguageChange,
  transcript,
  onTranscriptChange,
  rawTranscript,
  onRawTranscriptChange,
  isOffline,
  speechProviderId,
  sarvamSpeechConfigured,
  allowCloudSpeech,
  preferredDeviceId,
  saveAudioLocally = true,
  actionLabel,
  actionBusy = false,
  restoredAudio,
  restoredDurableState,
  restoredPartialTranscript,
  restoredBatchJobId,
  restoredError,
  clientRequestId,
  onAudioCapturedForDurableSave,
  onDurableStateChange,
  onPartialTranscriptUpdate,
  onBatchJobUpdate,
  onClearSavedAudio,
  onSubmit,
  phraseFilter,
  compactHeader = false,
}) => {
  const {
    permission,
    deviceState,
    activeDeviceLabel,
    recordingState,
    recording,
    durationSec,
    audioLevel,
    pcmStreamActive,
    recordedAudio,
    error: micError,
    startRecording,
    stopRecording,
    flushPcm,
    clearRecording,
    restoreRecordedAudio,
    checkPermission,
  } = useAudioRecorder();

  const [durableState, setDurableState] = useState<RecordingDurableState>(
    restoredDurableState ?? 'IDLE'
  );
  const [speechNotice, setSpeechNotice] = useState<string | null>(restoredError ?? null);
  const [interimText, setInterimText] = useState<string>(restoredPartialTranscript ?? '');
  const [lastUsedSpeechProvider, setLastUsedSpeechProvider] = useState<string>('manual_audio');
  const [lastRouteUsed, setLastRouteUsed] = useState<string | undefined>(undefined);
  const [detectedLanguage, setDetectedLanguage] = useState<string | undefined>(undefined);
  const [activeBatchJobId, setActiveBatchJobId] = useState<string | undefined>(restoredBatchJobId);
  const [retrying, setRetrying] = useState<boolean>(false);

  const sessionHandleRef = useRef<SharedSpeechSessionHandle | null>(null);

  useEffect(() => {
    if (restoredAudio && (!recordedAudio || recordedAudio.byteSize === 0)) {
      restoreRecordedAudio(restoredAudio);
    }
  }, [recordedAudio, restoreRecordedAudio, restoredAudio]);

  useEffect(() => {
    if (restoredDurableState && restoredDurableState !== durableState && !recording && !retrying) {
      setDurableState(restoredDurableState);
    }
  }, [durableState, recording, restoredDurableState, retrying]);

  useEffect(() => {
    if (restoredBatchJobId) setActiveBatchJobId(restoredBatchJobId);
  }, [restoredBatchJobId]);

  useEffect(() => {
    if (restoredError && !speechNotice) setSpeechNotice(restoredError);
  }, [restoredError, speechNotice]);

  useEffect(() => {
    return () => {
      sessionHandleRef.current?.abort();
      sessionHandleRef.current = null;
    };
  }, []);

  const providerInfo = getSpeechProviderInfo({
    providerId: speechProviderId,
    isOffline,
    sarvamSpeechConfigured,
    allowCloudSpeech,
  });

  const activeModeSpec = resolveSpeechLanguageModeSpec(language);

  const updateDurableState = (next: RecordingDurableState, note?: string) => {
    setDurableState(next);
    if (note !== undefined) setSpeechNotice(note);
    onDurableStateChange?.(next, note);
  };

  const handleStart = async () => {
    setSpeechNotice(null);
    setInterimText('');
    updateDurableState('REQUESTING_MICROPHONE', 'Requesting microphone permission...');

    const handle = await startSharedSpeechSession({
      speechProviderId,
      sarvamSpeechConfigured,
      allowCloudSpeech,
      isOffline,
      languageModeOrCode: language,
      streamType: 'balanced',
      endpointing: 'vad',
      saveAudioLocally,
      deviceId: preferredDeviceId,
      startRecording,
      stopRecording,
      flushPcm,
      onStateChange: (nextState, note) => {
        updateDurableState(nextState, note);
      },
      onPartialTranscript: (partial, detected) => {
        if (detected) setDetectedLanguage(detected);
        setInterimText(partial);
        onPartialTranscriptUpdate?.(partial, detected);
      },
      onFinalSegment: (combined, detected) => {
        if (detected) setDetectedLanguage(detected);
        setInterimText(combined);
        onPartialTranscriptUpdate?.(combined, detected);
      },
      onAudioSavedBeforeStt: async (audio, partialText) => {
        if (partialText) {
          onRawTranscriptChange?.(partialText);
          if (!transcript.trim()) onTranscriptChange(partialText);
        }
        await onAudioCapturedForDurableSave?.(audio, partialText);
      },
      onBatchJobCreated: (jobId, jobState) => {
        setActiveBatchJobId(jobId);
        onBatchJobUpdate?.(jobId, jobState);
      },
      onCompleted: (res) => {
        setInterimText('');
        const text = res.transcript.trim();
        if (res.detectedLanguage && res.detectedLanguage !== 'unknown') {
          setDetectedLanguage(res.detectedLanguage);
        }
        setLastUsedSpeechProvider(res.provider);
        setLastRouteUsed(res.routeUsed);
        if (res.jobId) setActiveBatchJobId(res.jobId);
        if (text) {
          onRawTranscriptChange?.(text);
          onTranscriptChange(text);
          updateDurableState(
            'TRANSCRIPT_READY',
            `Transcribed via ${res.provider} (${res.routeUsed ?? 'speech'}${
              res.detectedLanguage && res.detectedLanguage !== 'unknown'
                ? ` · ${res.detectedLanguage}`
                : ''
            }). Edit below if needed before continuing.`
          );
        } else {
          updateDurableState(
            res.routeUsed === 'manual' ? 'NEEDS_REVIEW' : 'FAILED_RETRYABLE',
            res.error ??
              'Audio saved locally in IndexedDB. Enter text below or retry transcription.'
          );
        }
      },
      onRecoverableError: (errMsg, ctx) => {
        if (ctx.partialText) {
          onRawTranscriptChange?.(ctx.partialText);
          if (!transcript.trim()) onTranscriptChange(ctx.partialText);
        }
        setInterimText('');
        updateDurableState(
          'FAILED_RETRYABLE',
          `${errMsg} Full audio (${formatAudioDuration(
            ctx.audio?.durationSec ?? 0
          )}) and any partial text are preserved locally.`
        );
      },
    });

    sessionHandleRef.current = handle;
  };

  const handleStop = async () => {
    const handle = sessionHandleRef.current;
    if (!handle) {
      await stopRecording();
      return;
    }
    sessionHandleRef.current = null;
    await handle.stopAndFinalize();
  };

  /**
   * Retries transcription on ALREADY SAVED audio in IndexedDB — NEVER deletes or clears the recording.
   */
  const handleRetryTranscription = async (forceRoute: 'auto' | 'rest' | 'batch' = 'auto') => {
    const activeBlob = recordedAudio?.blob ?? restoredAudio?.blob;
    const activeMime = recordedAudio?.mimeType ?? restoredAudio?.mimeType ?? 'audio/webm';
    const activeDuration = recordedAudio?.durationSec ?? restoredAudio?.durationSec ?? durationSec;

    if (!activeBlob || activeBlob.size === 0) {
      setSpeechNotice('No saved audio recording available to retry. Record audio first.');
      return;
    }

    setRetrying(true);
    const chosenRoute =
      forceRoute === 'auto'
        ? selectPostCaptureSpeechRoute({ durationSec: activeDuration })
        : forceRoute;
    updateDurableState(
      'TRANSCRIBING',
      chosenRoute === 'batch'
        ? `Submitting ${Math.round(activeDuration)}s recording to Sarvam Batch STT (${activeModeSpec.mode})...`
        : `Retrying ${Math.round(activeDuration)}s recording via Sarvam ${chosenRoute.toUpperCase()} STT...`
    );

    try {
      const res = await transcribeSavedAudioWithExplicitRoute({
        blob: activeBlob,
        mimeType: activeMime,
        durationSec: activeDuration,
        languageModeOrCode: language,
        forceRoute,
        allowCloudSpeech,
        isOffline,
        clientRequestId: clientRequestId ?? `CIV-RETRY-${Math.round(activeBlob.size)}-${Math.round(activeDuration)}`,
        onBatchJobCreated: (jobId, jobState) => {
          setActiveBatchJobId(jobId);
          onBatchJobUpdate?.(jobId, jobState);
        },
      });

      if (res.success && res.transcript) {
        onRawTranscriptChange?.(res.transcript);
        onTranscriptChange(res.transcript);
        setLastUsedSpeechProvider(res.provider);
        setLastRouteUsed(res.routeUsed);
        if (res.detectedLanguage && res.detectedLanguage !== 'unknown') {
          setDetectedLanguage(res.detectedLanguage);
        }
        updateDurableState(
          'TRANSCRIPT_READY',
          `Recovered transcript via ${res.routeUsed?.toUpperCase() ?? 'Sarvam'} (${res.model ?? 'saaras:v4'}, ${res.mode ?? activeModeSpec.mode}).`
        );
      } else {
        updateDurableState(
          'FAILED_RETRYABLE',
          res.error ??
            'Transcription retry did not succeed. Your audio recording remains safely preserved for another attempt or manual editing.'
        );
      }
    } finally {
      setRetrying(false);
    }
  };

  const handleExplicitDeleteRecording = async () => {
    clearRecording();
    setInterimText('');
    setSpeechNotice(null);
    setActiveBatchJobId(undefined);
    updateDurableState('IDLE');
    await onClearSavedAudio?.();
  };

  const samplePhrases = VERIFIED_PHRASEBOOK.filter(
    (entry) => !phraseFilter || phraseFilter.includes(entry.category)
  );
  const sampleLang =
    language.startsWith('auto') ? 'te' : language;
  const langCfg = getLanguageConfig(sampleLang);
  const mixInfo = transcript.trim() ? detectLanguageWithMix(transcript) : null;

  const permissionStatusText =
    permission === 'granted'
      ? 'Permission granted'
      : permission === 'denied'
        ? 'Permission denied'
        : permission === 'unsupported'
          ? 'Unsupported browser'
          : 'Permission not requested';

  const deviceStatusText =
    deviceState === 'no_microphone'
      ? 'No microphone detected'
      : activeDeviceLabel
        ? activeDeviceLabel
        : deviceState === 'ready'
          ? 'Microphone ready'
          : 'Checking audio devices';

  const activeAudio =
    recordedAudio && recordedAudio.byteSize > 0
      ? recordedAudio
      : restoredAudio && restoredAudio.byteSize > 0
        ? restoredAudio
        : null;
  const eligibleForShortRest = isDurationEligibleForSyncRest(activeAudio?.durationSec);

  const handleActionClick = () => {
    onSubmit({
      audio: activeAudio,
      speechProviderUsed: lastUsedSpeechProvider,
      detectedLanguage,
      routeUsed: lastRouteUsed,
      rawTranscript,
    });
  };

  const statusTone =
    durableState === 'TRANSCRIPT_READY' || durableState === 'COMPLETED'
      ? 'border-accent-teal bg-[#E6F4F0] text-[#0B534B]'
      : durableState === 'FAILED_RETRYABLE'
        ? 'border-accent-saffron bg-[#FDECEC] text-[#991B1B]'
        : durableState === 'RECORDING' || durableState === 'TRANSCRIBING' || durableState === 'TRANSCRIPTION_FINALIZING'
          ? 'border-accent-royal bg-[#E6E8FA] text-accent-royal'
          : 'border-ink/40 bg-paper text-ink-muted';

  return (
    <div className="csss-frame p-4 sm:p-6 shadow-crisp-sm space-y-5 min-w-0 w-full overflow-hidden">
      {/* Header + Language/Code-Mix Mode Selector */}
      {!compactHeader && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-ink">{speakerLabel}</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Streams live PCM for any duration (&gt;30s routes to Batch STT automatically). Audio is saved locally before cloud STT runs.
              </p>
            </div>
            <span
              className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${statusTone}`}
            >
              {durableState.replace(/_/g, ' ')}
            </span>
          </div>

          {onLanguageChange && (
            <div className="space-y-1">
              <label
                htmlFor={`lang-select-${speakerLabel}`}
                className="block font-mono text-[10px] font-bold uppercase tracking-wider text-ink-muted"
              >
                Spoken Language &amp; Code-Mix Mode
              </label>
              <select
                id={`lang-select-${speakerLabel}`}
                aria-label={`Language for ${speakerLabel}`}
                value={language}
                onChange={(e) => onLanguageChange(e.target.value)}
                disabled={recording}
                className="w-full min-w-0 max-w-full rounded-xl border-[1.5px] border-ink/70 bg-surface px-3 py-2 text-xs font-medium text-ink focus:border-accent-royal focus:outline-none disabled:opacity-60"
              >
                {enableCivicLanguageModes ? (
                  CIVIC_SPEECH_LANGUAGE_MODES.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))
                ) : (
                  <>
                    {allowAutoDetect && <option value="auto">Auto-detect</option>}
                    {SUPPORTED_LANGUAGES.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.name} ({lang.nativeName})
                      </option>
                    ))}
                  </>
                )}
              </select>
              {enableCivicLanguageModes && (
                <p className="text-[11px] text-ink-muted">{activeModeSpec.description}</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Prominent Single-Tap Microphone Control */}
      <div className="rounded-xl border border-ink/30 bg-lavender/60 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex items-center gap-3">
            {!recording ? (
              <button
                type="button"
                onClick={handleStart}
                disabled={recordingState === 'requesting' || retrying}
                aria-label={`Start recording for ${speakerLabel}`}
                className="inline-flex items-center gap-2.5 rounded-full border-[1.5px] border-ink bg-accent-teal px-5 py-2.5 text-sm font-semibold text-white hover:bg-accent-tealHover shadow-crisp-sm disabled:opacity-50 transition"
              >
                <Icon icon={Mic01Icon} className="h-4 w-4" />
                {recordingState === 'requesting'
                  ? 'Requesting microphone...'
                  : 'Tap to Speak'}
              </button>
            ) : (
              <div className="relative">
                <Ripple color="#D13B3B" numCircles={3} />
                <button
                  type="button"
                  onClick={handleStop}
                  aria-label={`Stop recording for ${speakerLabel}`}
                  className="relative z-10 inline-flex items-center gap-2.5 rounded-full border-[1.5px] border-ink bg-accent-saffron px-5 py-2.5 text-sm font-semibold text-white shadow-crisp-sm hover:opacity-95 transition"
                >
                  <Icon icon={StopCircleIcon} className="h-4 w-4" />
                  Tap to Stop ({formatAudioDuration(durationSec)})
                </button>
              </div>
            )}
          </div>

          <div className="text-right font-mono text-xs text-ink-muted space-y-0.5">
            <div className="font-semibold text-ink">{permissionStatusText}</div>
            <div className="text-[11px] text-ink-subtle">{deviceStatusText}</div>
          </div>
        </div>

        {/* Live RMS Audio Level Bar & Continuous Elapsed Timer */}
        {recording && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span className="inline-flex items-center gap-1.5 font-medium text-accent-saffron">
                <span className="h-2 w-2 rounded-full bg-accent-saffron animate-pulse" />
                {pcmStreamActive
                  ? 'Streaming live PCM + saving local audio (no 30s limit)'
                  : 'Recording live audio'}
              </span>
              <span className="font-mono font-semibold text-ink">
                {formatAudioDuration(durationSec)}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-border">
              <div
                className="h-full bg-accent-teal transition-all duration-75"
                style={{ width: `${Math.max(4, Math.round(audioLevel * 100))}%` }}
              />
            </div>
          </div>
        )}

        {/* Saved Audio Playback + Retry / Route Fallbacks */}
        {activeAudio && !recording && (
          <div className="space-y-2.5 pt-2 border-t border-border">
            <AudioBlobPlayer
              blob={activeAudio.blob}
              durationSec={activeAudio.durationSec}
              mimeType={activeAudio.mimeType}
              label="Preserved audio:"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={retrying || !allowCloudSpeech || isOffline || !sarvamSpeechConfigured}
                  onClick={() => handleRetryTranscription('auto')}
                  className="inline-flex items-center gap-1 rounded-full border border-ink/60 bg-surface px-3 py-1 font-medium text-ink hover:bg-paper disabled:opacity-40"
                >
                  <Icon icon={RotateLeft01Icon} className="h-3.5 w-3.5" />
                  {retrying ? 'Transcribing...' : 'Retry Transcription'}
                </button>

                {eligibleForShortRest && (
                  <button
                    type="button"
                    disabled={retrying || !allowCloudSpeech || isOffline || !sarvamSpeechConfigured}
                    onClick={() => handleRetryTranscription('rest')}
                    className="inline-flex items-center gap-1 rounded-full border border-ink/40 bg-paper px-2.5 py-1 font-mono text-[11px] text-ink-muted hover:text-ink disabled:opacity-40"
                  >
                    REST (&le;30s)
                  </button>
                )}

                <button
                  type="button"
                  disabled={retrying || !allowCloudSpeech || isOffline || !sarvamSpeechConfigured}
                  onClick={() => handleRetryTranscription('batch')}
                  className="inline-flex items-center gap-1 rounded-full border border-accent-royal/50 bg-[#E6E8FA] px-2.5 py-1 font-mono text-[11px] font-medium text-accent-royal hover:bg-lavender disabled:opacity-40"
                >
                  Batch STT (&gt;30s safe)
                </button>
              </div>

              <button
                type="button"
                onClick={handleExplicitDeleteRecording}
                title="Delete saved recording explicitly"
                className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2.5 py-1 text-[11px] text-ink-subtle hover:text-[#991B1B]"
              >
                <Icon icon={Delete02Icon} className="h-3.5 w-3.5" />
                Delete Audio
              </button>
            </div>
            {!eligibleForShortRest && (
              <p className="font-mono text-[10px] text-accent-royal">
                Recording exceeds {MAX_SYNC_REST_DURATION_SEC}s ({formatAudioDuration(activeAudio.durationSec)}): synchronous REST disabled; uses Realtime or Sarvam Batch STT.
              </p>
            )}
            {activeBatchJobId && (
              <p className="font-mono text-[10px] text-ink-muted">
                Batch Job ID: <strong>{activeBatchJobId}</strong>
              </p>
            )}
          </div>
        )}

        {/* Honest Speech Engine Status Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-subtle pt-1 border-t border-border">
          <span className="inline-flex items-center gap-1.5">
            <Icon icon={InformationCircleIcon} className="h-3.5 w-3.5 shrink-0" />
            Speech engine: <strong className="text-ink-muted">{providerInfo.name}</strong>
          </span>
          <span className="font-mono text-[10px] text-ink-muted">
            {DURABLE_STATE_LABELS[durableState]}
          </span>
        </div>
      </div>

      {/* Permission & Hardware Troubleshooting */}
      <MicrophonePermissionHelp
        permission={permission}
        deviceState={deviceState}
        error={micError}
        onRetryCheck={checkPermission}
      />

      {speechNotice && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-lg border px-3.5 py-2.5 text-xs ${
            durableState === 'FAILED_RETRYABLE'
              ? 'border-accent-saffron/60 bg-[#FDECEC] text-[#991B1B]'
              : 'border-border bg-subtle text-ink-muted'
          }`}
        >
          {speechNotice}
        </div>
      )}

      {/* Raw Transcript Preservation Disclosure if edited */}
      {rawTranscript && rawTranscript.trim() && rawTranscript.trim() !== transcript.trim() && (
        <div className="rounded-lg border border-ink/25 bg-paper px-3 py-2 text-[11px] text-ink-muted space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-mono font-semibold uppercase text-ink">
              Raw Speech Transcript (Preserved Unchanged)
            </span>
            <button
              type="button"
              onClick={() => onTranscriptChange(rawTranscript)}
              className="inline-flex items-center gap-1 text-accent-royal underline"
            >
              <Icon icon={RefreshIcon} className="h-3 w-3" />
              Restore Raw
            </button>
          </div>
          <p className="italic">{rawTranscript}</p>
        </div>
      )}

      {/* Editable Transcript */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor={`transcript-${speakerLabel}`} className="text-xs font-medium text-ink">
            Spoken or edited complaint description
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {(detectedLanguage || (mixInfo && mixInfo.primary !== 'unknown')) && (
              <span className="rounded-full border border-border bg-subtle px-2 py-0.5 text-[11px] text-ink-muted">
                {mixInfo?.isCodeMixed
                  ? `Mixed: ${mixInfo.scriptsDetected.join(' + ').toUpperCase()}`
                  : `Detected: ${
                      detectedLanguage
                        ? (getLanguageConfig(detectedLanguage)?.name ?? detectedLanguage)
                        : (getLanguageConfig(mixInfo!.primary)?.name ?? mixInfo!.primary)
                    }`}
              </span>
            )}
            {transcript && (
              <button
                type="button"
                onClick={() => onTranscriptChange('')}
                className="text-xs text-ink-subtle hover:text-ink underline"
              >
                Clear Text
              </button>
            )}
          </div>
        </div>

        <textarea
          id={`transcript-${speakerLabel}`}
          rows={4}
          value={recording && interimText ? interimText : transcript}
          onChange={(e) => onTranscriptChange(e.target.value)}
          placeholder={`Speak in Telugu, Hindi, Gujarati, English, or mixed (e.g. "Vadodara mein Ward 12 ke paas pothole hai")...`}
          className="w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-subtle focus:border-accent-teal focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <select
            aria-label={`Insert sample phrase for ${speakerLabel}`}
            value=""
            onChange={(e) => {
              const selected = samplePhrases.find((p) => p.id === e.target.value);
              if (selected) {
                const phrase = selected.translations[sampleLang] ?? selected.translations.en;
                onRawTranscriptChange?.(phrase);
                onTranscriptChange(phrase);
              }
            }}
            className="rounded-lg border border-border bg-paper px-3 py-2 text-xs text-ink-muted focus:border-accent-teal focus:outline-none max-w-full sm:max-w-xs"
          >
            <option value="">Insert sample phrase ({langCfg?.name ?? 'Telugu'})...</option>
            {samplePhrases.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={actionBusy || !transcript.trim() || recording}
            onClick={handleActionClick}
            className="inline-flex items-center justify-center rounded-full border-[1.5px] border-ink bg-accent-royal px-5 py-2.5 text-sm font-semibold text-white hover:bg-accent-royalHover shadow-crisp-sm disabled:opacity-40 disabled:cursor-not-allowed transition"
          >
            {actionBusy ? 'Analyzing...' : actionLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
