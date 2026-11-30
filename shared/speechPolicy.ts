import { getLanguageConfig, toBcp47LanguageCode } from './languages.js';
import type { CivicSpeechLanguageMode } from './types.js';

/**
 * Sarvam synchronous REST speech-to-text hard limit documented as <= 30 seconds.
 * Anything above 30 seconds MUST route to Realtime streaming or Sarvam Batch STT.
 */
export const MAX_SYNC_REST_DURATION_SEC = 30;

export interface SpeechLanguageModeSpec {
  id: CivicSpeechLanguageMode;
  label: string;
  shortLabel: string;
  description: string;
  wsLanguageCode: string;
  restBatchLanguageCode: string;
  mode: 'transcribe' | 'codemix';
  codeMixSupported: boolean;
}

export const CIVIC_SPEECH_LANGUAGE_MODES: SpeechLanguageModeSpec[] = [
  {
    id: 'auto_codemix',
    label: 'Auto-detect + Natural Mixed Speech (Recommended)',
    shortLabel: 'Auto + Code-Mix',
    description:
      'Automatically identifies Hindi, Telugu, Gujarati, or English and keeps mixed English street/landmark words in Latin script.',
    wsLanguageCode: 'auto',
    restBatchLanguageCode: 'unknown',
    mode: 'codemix',
    codeMixSupported: true,
  },
  {
    id: 'auto_transcribe',
    label: 'Auto-detect spoken language (Native Script)',
    shortLabel: 'Auto-detect',
    description: 'Identifies spoken language automatically and outputs native script.',
    wsLanguageCode: 'auto',
    restBatchLanguageCode: 'unknown',
    mode: 'transcribe',
    codeMixSupported: false,
  },
  {
    id: 'te',
    label: 'Fixed Telugu (తెలుగు · te-IN)',
    shortLabel: 'Telugu',
    description: 'Biases Saaras v4 specifically toward Telugu speech.',
    wsLanguageCode: 'te-IN',
    restBatchLanguageCode: 'te-IN',
    mode: 'transcribe',
    codeMixSupported: false,
  },
  {
    id: 'hi',
    label: 'Fixed Hindi (हिन्दी · hi-IN)',
    shortLabel: 'Hindi',
    description: 'Biases Saaras v4 specifically toward Hindi speech.',
    wsLanguageCode: 'hi-IN',
    restBatchLanguageCode: 'hi-IN',
    mode: 'transcribe',
    codeMixSupported: false,
  },
  {
    id: 'gu',
    label: 'Fixed Gujarati (ગુજરાતી · gu-IN)',
    shortLabel: 'Gujarati',
    description: 'Biases Saaras v4 specifically toward Gujarati speech.',
    wsLanguageCode: 'gu-IN',
    restBatchLanguageCode: 'gu-IN',
    mode: 'transcribe',
    codeMixSupported: false,
  },
  {
    id: 'en',
    label: 'Fixed English (en-IN)',
    shortLabel: 'English',
    description: 'Biases Saaras v4 specifically toward Indian/Global English speech.',
    wsLanguageCode: 'en-IN',
    restBatchLanguageCode: 'en-IN',
    mode: 'transcribe',
    codeMixSupported: false,
  },
];

export function resolveSpeechLanguageModeSpec(
  modeOrLang?: string,
  overrideSttMode?: 'transcribe' | 'codemix'
): SpeechLanguageModeSpec {
  const found = CIVIC_SPEECH_LANGUAGE_MODES.find((m) => m.id === modeOrLang);
  if (found) {
    if (overrideSttMode && found.id === 'auto_transcribe' && overrideSttMode === 'codemix') {
      return CIVIC_SPEECH_LANGUAGE_MODES[0];
    }
    return found;
  }

  if (!modeOrLang || modeOrLang === 'auto' || modeOrLang === 'unknown') {
    return overrideSttMode === 'codemix'
      ? CIVIC_SPEECH_LANGUAGE_MODES[0]
      : CIVIC_SPEECH_LANGUAGE_MODES[1];
  }

  const cfg = getLanguageConfig(modeOrLang);
  const bcp = cfg?.bcp47 ?? toBcp47LanguageCode(modeOrLang);
  const sarvamCode = cfg?.sarvamCode ?? 'unknown';
  const mode: 'transcribe' | 'codemix' = overrideSttMode === 'codemix' ? 'codemix' : 'transcribe';

  return {
    id: (cfg?.code as CivicSpeechLanguageMode) ?? 'auto_codemix',
    label: cfg ? `${cfg.name} (${cfg.nativeName})` : modeOrLang,
    shortLabel: cfg?.name ?? modeOrLang,
    description: 'Configured spoken language option.',
    wsLanguageCode: bcp,
    restBatchLanguageCode: sarvamCode,
    mode,
    codeMixSupported: mode === 'codemix',
  };
}

export type PostCaptureSpeechRoute = 'rest' | 'batch';

/**
 * Strict duration-aware fallback route selector:
 * - <= 30s -> synchronous REST fallback (/api/speech/transcribe)
 * - > 30s -> asynchronous Batch STT (/api/speech/batch) — NEVER synchronous REST.
 */
export function selectPostCaptureSpeechRoute(params: {
  durationSec?: number;
  preferBatch?: boolean;
}): PostCaptureSpeechRoute {
  if (params.preferBatch) return 'batch';
  if (typeof params.durationSec === 'number' && params.durationSec > MAX_SYNC_REST_DURATION_SEC) {
    return 'batch';
  }
  return 'rest';
}

export function isDurationEligibleForSyncRest(durationSec?: number): boolean {
  if (typeof durationSec !== 'number' || !Number.isFinite(durationSec) || durationSec <= 0) {
    return true;
  }
  return durationSec <= MAX_SYNC_REST_DURATION_SEC;
}
