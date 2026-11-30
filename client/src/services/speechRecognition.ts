import { getLanguageConfig } from '@shared/languages.js';
import type { SpeechProviderId } from '../types/storage.ts';

export interface SpeechProviderInfo {
  id: SpeechProviderId;
  name: string;
  available: boolean;
  availableOffline: boolean;
  requiresNetwork: boolean;
  honestNote: string;
}

export interface SpeechSessionCallbacks {
  onInterimTranscript: (text: string) => void;
  onFinalTranscript: (text: string) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}

interface BrowserSpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: { transcript: string };
    };
  };
}

export function getBrowserSpeechRecognitionCtor():
  | (new () => BrowserSpeechRecognitionInstance)
  | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognitionInstance;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function getSpeechProviderInfo(params: {
  providerId: SpeechProviderId;
  isOffline: boolean;
  sarvamSpeechConfigured: boolean;
  allowCloudSpeech: boolean;
}): SpeechProviderInfo {
  if (params.providerId === 'sarvam_realtime') {
    if (params.isOffline) {
      return {
        id: 'sarvam_realtime',
        name: 'Sarvam Saaras v4 Realtime (WebSocket PCM)',
        available: false,
        availableOffline: false,
        requiresNetwork: true,
        honestNote:
          'Offline mode active: live Sarvam Saaras v4 streaming is unavailable without internet. Audio can still be recorded locally or tested via phrasebook/manual text.',
      };
    }
    if (!params.sarvamSpeechConfigured) {
      return {
        id: 'sarvam_realtime',
        name: 'Sarvam Saaras v4 Realtime (WebSocket PCM)',
        available: false,
        availableOffline: false,
        requiresNetwork: true,
        honestNote:
          'SARVAM_API_KEY is not set on backend. Live Sarvam Saaras v4 streaming requires a backend API key; use Browser Speech (if supported) or local audio + manual text.',
      };
    }
    if (!params.allowCloudSpeech) {
      return {
        id: 'sarvam_realtime',
        name: 'Sarvam Saaras v4 Realtime (WebSocket PCM)',
        available: false,
        availableOffline: false,
        requiresNetwork: true,
        honestNote:
          'Sarvam Saaras v4 Realtime is ready on the backend. Enable Cloud Speech & Translation permission to stream live speech.',
      };
    }
    return {
      id: 'sarvam_realtime',
      name: 'Sarvam Saaras v4 Realtime (WebSocket PCM)',
      available: true,
      availableOffline: false,
      requiresNetwork: true,
      honestNote:
        'Streams 16 kHz mono linear16 PCM via AudioWorklet to backend /ws/speech -> Sarvam Saaras v4 for live partial & final transcripts.',
    };
  }

  if (params.providerId === 'sarvam_saaras') {
    if (params.isOffline) {
      return {
        id: 'sarvam_saaras',
        name: 'Sarvam Saaras v4 REST Fallback (<=30s)',
        available: false,
        availableOffline: false,
        requiresNetwork: true,
        honestNote:
          'Sarvam Saaras v4 REST fallback requires internet. Audio will be saved locally only if recording storage is enabled.',
      };
    }
    if (!params.sarvamSpeechConfigured) {
      return {
        id: 'sarvam_saaras',
        name: 'Sarvam Saaras v4 REST Fallback (<=30s)',
        available: false,
        availableOffline: false,
        requiresNetwork: true,
        honestNote:
          'SARVAM_API_KEY is not configured on backend. Short-clip REST transcription is unavailable.',
      };
    }
    if (!params.allowCloudSpeech) {
      return {
        id: 'sarvam_saaras',
        name: 'Sarvam Saaras v4 REST Fallback (<=30s)',
        available: false,
        availableOffline: false,
        requiresNetwork: true,
        honestNote:
          'Sarvam Saaras v4 REST fallback requires cloud speech consent.',
      };
    }
    return {
      id: 'sarvam_saaras',
      name: 'Sarvam Saaras v4 REST Fallback (<=30s)',
      available: true,
      availableOffline: false,
      requiresNetwork: true,
      honestNote:
        'Uploads finished short audio recordings (up to 30s) to POST /api/speech/transcribe after stopping.',
    };
  }

  if (params.providerId === 'browser_speech') {
    const hasApi = Boolean(getBrowserSpeechRecognitionCtor());
    if (!hasApi) {
      return {
        id: 'browser_speech',
        name: 'Browser SpeechRecognition',
        available: false,
        availableOffline: false,
        requiresNetwork: true,
        honestNote:
          'Browser SpeechRecognition API is unavailable in this browser. Audio can still be captured locally for manual entry.',
      };
    }
    if (params.isOffline) {
      return {
        id: 'browser_speech',
        name: 'Browser SpeechRecognition',
        available: false,
        availableOffline: false,
        requiresNetwork: true,
        honestNote:
          'Browser SpeechRecognition depends on online vendor services and is disabled in offline mode.',
      };
    }
    return {
      id: 'browser_speech',
      name: 'Browser SpeechRecognition',
      available: true,
      availableOffline: false,
      requiresNetwork: true,
      honestNote:
        'Uses the browser Web Speech API with the selected explicit language code (auto-detect is not reliably supported by Web Speech API).',
    };
  }

  return {
    id: 'manual_audio',
    name: 'Local Audio Capture + Manual Entry',
    available: true,
    availableOffline: true,
    requiresNetwork: false,
    honestNote:
      'Captures microphone audio locally without automatic ASR. Type or edit the transcript manually.',
  };
}

export function startBrowserLiveRecognition(
  languageCode: string,
  callbacks: SpeechSessionCallbacks
): () => void {
  const Ctor = getBrowserSpeechRecognitionCtor();
  if (!Ctor) {
    callbacks.onError('Browser SpeechRecognition is unavailable.');
    callbacks.onEnd();
    return () => undefined;
  }

  if (!languageCode || languageCode === 'auto' || languageCode === 'unknown') {
    callbacks.onError(
      'Browser SpeechRecognition requires an explicit language (te-IN, hi-IN, gu-IN, or en-IN); Auto-detect requires Sarvam Saaras v4.'
    );
    callbacks.onEnd();
    return () => undefined;
  }

  const langCfg = getLanguageConfig(languageCode);
  if (!langCfg) {
    callbacks.onError(`Unsupported browser speech language "${languageCode}".`);
    callbacks.onEnd();
    return () => undefined;
  }

  const recognition = new Ctor();
  recognition.lang = langCfg.bcp47;
  recognition.interimResults = true;
  recognition.continuous = true;

  let finalAggregate = '';

  recognition.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      const piece = result[0]?.transcript ?? '';
      if (result.isFinal) {
        finalAggregate = `${finalAggregate} ${piece}`.trim();
        callbacks.onFinalTranscript(finalAggregate);
      } else {
        interim += piece;
      }
    }
    if (interim) {
      callbacks.onInterimTranscript(`${finalAggregate} ${interim}`.trim());
    }
  };

  recognition.onerror = (event) => {
    const code = event.error ?? 'unknown';
    if (code === 'no-speech') {
      callbacks.onError(
        'Browser speech recognizer detected no clear speech. Edit transcript manually or retry.'
      );
    } else if (code === 'network') {
      callbacks.onError(
        'Browser speech recognizer could not reach its online service. Audio is captured locally; retry or type manually.'
      );
    } else if (code === 'language-not-supported') {
      callbacks.onError(
        `Browser SpeechRecognition does not support ${langCfg.bcp47} on this device.`
      );
    } else if (code !== 'aborted') {
      callbacks.onError(`Browser speech error: ${code}`);
    }
  };

  recognition.onend = () => {
    callbacks.onEnd();
  };

  try {
    recognition.start();
  } catch (err) {
    callbacks.onError(err instanceof Error ? err.message : 'Unable to start speech recognition.');
    callbacks.onEnd();
  }

  return () => {
    try {
      recognition.stop();
    } catch {
      // ignore stop errors
    }
  };
}
