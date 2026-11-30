import { getLanguageConfig, normalizeLanguageCode, toBcp47LanguageCode } from '@shared/languages.js';
import type { TtsSynthesisResult, VoiceProfileId } from '@shared/types.js';
import { resolveVoiceSpecForLanguage } from '@shared/voiceRegistry.js';
import { synthesizeSpeechWithSarvam } from './apiClient.ts';

export type TtsPlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'unavailable' | 'error';

export interface TtsSpeakResult {
  played: boolean;
  provider: 'sarvam_bulbul' | 'browser_tts' | 'unavailable';
  voiceName?: string;
  speaker?: string;
  model?: string;
  audioBlob?: Blob;
  audioMimeType?: string;
  languageCode: string;
  message: string;
}

export interface TtsSpeakOptions {
  allowCloudTts?: boolean;
  sarvamTtsConfigured?: boolean;
  isOffline?: boolean;
  preferredProvider?: 'sarvam_bulbul' | 'browser_tts' | 'none';
  voiceProfile?: VoiceProfileId;
  speaker?: string;
  pace?: number;
  onStart?: (provider: 'sarvam_bulbul' | 'browser_tts') => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

export const UNAVAILABLE_VOICE_MESSAGE = 'Target-language voice unavailable on this device.';

let activeAudioEl: HTMLAudioElement | null = null;
let activeAudioUrl: string | null = null;
const memoryClipCache = new Map<
  string,
  { blob: Blob; mimeType: string; speaker?: string; model?: string }
>();

function getCacheKey(params: {
  voiceProfile?: VoiceProfileId;
  speaker?: string;
  pace?: number;
  bcp47: string;
  text: string;
}): string {
  return `${params.voiceProfile ?? 'default'}|${params.speaker ?? 'auto'}|${
    params.pace ?? 0.92
  }|${params.bcp47}|${params.text.trim().toLowerCase()}`;
}

export function clearTtsSessionCache(): void {
  memoryClipCache.clear();
}

function revokeActiveAudio(): void {
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.onended = null;
      activeAudioEl.onerror = null;
      activeAudioEl.src = '';
    } catch {
      // ignore
    }
    activeAudioEl = null;
  }
  if (activeAudioUrl) {
    URL.revokeObjectURL(activeAudioUrl);
    activeAudioUrl = null;
  }
}

export function isTtsSupported(): boolean {
  return (
    (typeof window !== 'undefined' && 'speechSynthesis' in window) ||
    typeof Audio !== 'undefined'
  );
}

/**
 * Waits for browser speechSynthesis.getVoices() (handling Chromium's async 'voiceschanged' event).
 */
export async function loadBrowserVoices(timeoutMs: number = 800): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const synth = window.speechSynthesis;
  const immediate = synth.getVoices();
  if (immediate.length > 0) return immediate;

  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      synth.removeEventListener?.('voiceschanged', onChanged);
      resolve(synth.getVoices());
    };
    const onChanged = () => finish();
    synth.addEventListener?.('voiceschanged', onChanged);
    window.setTimeout(finish, timeoutMs);
  });
}

/**
 * Strictly filters installed voices matching the requested language (never falls back to English
 * for Hindi, Telugu, or Gujarati).
 */
export function findVoicesForTargetLanguage(
  voices: readonly SpeechSynthesisVoice[],
  languageCode: string
): SpeechSynthesisVoice[] {
  const targetShort = normalizeLanguageCode(languageCode);
  const targetBcp47 = toBcp47LanguageCode(languageCode).toLowerCase();

  const strict = voices.filter((voice) => {
    const vLang = voice.lang.trim().toLowerCase();
    return vLang === targetBcp47 || vLang.startsWith(`${targetShort}-`) || vLang === targetShort;
  });

  // Prefer exact *-IN regional match first (e.g. te-IN before te, hi-IN before hi)
  return strict.sort((a, b) => {
    const aExact = a.lang.toLowerCase() === targetBcp47 ? 0 : 1;
    const bExact = b.lang.toLowerCase() === targetBcp47 ? 0 : 1;
    return aExact - bExact;
  });
}

export function base64ToAudioBlob(base64: string, mimeType: string = 'audio/wav'): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function pauseSpeaking(): void {
  if (activeAudioEl && !activeAudioEl.paused) {
    activeAudioEl.pause();
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.pause();
  }
}

export function resumeSpeaking(): void {
  if (activeAudioEl && activeAudioEl.paused && activeAudioEl.src) {
    activeAudioEl.play().catch(() => undefined);
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.resume();
  }
}

export function stopSpeaking(): void {
  revokeActiveAudio();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

async function playAudioBlobInternal(params: {
  blob: Blob;
  mimeType: string;
  langName: string;
  languageCode: string;
  speaker?: string;
  model?: string;
  options?: TtsSpeakOptions;
}): Promise<TtsSpeakResult> {
  const { blob, mimeType, langName, languageCode, speaker, model, options } = params;
  revokeActiveAudio();
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  activeAudioEl = audio;
  activeAudioUrl = url;

  audio.onended = () => {
    revokeActiveAudio();
    options?.onEnd?.();
  };
  audio.onerror = () => {
    revokeActiveAudio();
    options?.onError?.(`Unable to decode or play synthesized ${langName} audio.`);
  };

  try {
    await audio.play();
    options?.onStart?.('sarvam_bulbul');
    const isOrigRecording =
      speaker === 'Original Mic Recording' || model === 'Original Mic Recording';
    return {
      played: true,
      provider: 'sarvam_bulbul',
      speaker,
      model: isOrigRecording ? 'Original Mic Recording' : (model ?? 'bulbul:v4-flash'),
      audioBlob: blob,
      audioMimeType: mimeType,
      voiceName: isOrigRecording
        ? `Original ${langName} Microphone Recording`
        : `Sarvam Bulbul (${model ?? 'bulbul:v4-flash'} · ${speaker ?? 'persona'})`,
      languageCode,
      message: isOrigRecording
        ? `Playing original recorded ${langName} audio.`
        : `Speaking ${langName} using Sarvam ${model ?? 'bulbul:v4-flash'} (${speaker ?? 'persona'}).`,
    };
  } catch (err) {
    const blocked =
      err instanceof Error && (err.name === 'NotAllowedError' || /user.*interact|autoplay/i.test(err.message));
    revokeActiveAudio();
    const msg = blocked
      ? 'Browser blocked automatic audio playback. Tap Play on the turn to listen.'
      : err instanceof Error
        ? err.message
        : 'Unable to play synthesized audio.';
    options?.onError?.(msg);
    return {
      played: false,
      provider: 'sarvam_bulbul',
      speaker,
      model: model ?? 'bulbul:v4-flash',
      audioBlob: blob,
      audioMimeType: mimeType,
      languageCode,
      message: msg,
    };
  }
}

export async function playStoredAudioBlob(
  blob: Blob,
  languageCode: string,
  meta?: {
    mimeType?: string;
    speaker?: string;
    model?: string;
  },
  options?: TtsSpeakOptions
): Promise<TtsSpeakResult> {
  const langConfig = getLanguageConfig(languageCode);
  const bcp47 = langConfig?.ttsLang ?? toBcp47LanguageCode(languageCode);
  const langName = langConfig?.name ?? languageCode;
  stopSpeaking();
  return playAudioBlobInternal({
    blob,
    mimeType: meta?.mimeType ?? (blob.type || 'audio/wav'),
    langName,
    languageCode: bcp47,
    speaker: meta?.speaker,
    model: meta?.model,
    options,
  });
}

async function playSarvamAudio(
  result: TtsSynthesisResult,
  langName: string,
  options?: TtsSpeakOptions
): Promise<TtsSpeakResult> {
  if (!result.success || !result.audioBase64) {
    return {
      played: false,
      provider: 'unavailable',
      languageCode: result.languageCode,
      message: result.error ?? `Sarvam Bulbul audio missing for ${langName}.`,
    };
  }

  const mimeType = result.mimeType ?? 'audio/wav';
  const blob = base64ToAudioBlob(result.audioBase64, mimeType);
  return playAudioBlobInternal({
    blob,
    mimeType,
    langName,
    languageCode: result.languageCode,
    speaker: result.speaker,
    model: result.model,
    options,
  });
}

export async function speakText(
  text: string,
  languageCode: string,
  options?: TtsSpeakOptions
): Promise<TtsSpeakResult> {
  const cleanText = text.trim();
  const langConfig = getLanguageConfig(languageCode);
  const bcp47 = langConfig?.ttsLang ?? toBcp47LanguageCode(languageCode);
  const langName = langConfig?.name ?? languageCode;

  if (!cleanText) {
    return {
      played: false,
      provider: 'unavailable',
      languageCode: bcp47,
      message: 'Nothing to play: translated text is empty.',
    };
  }

  stopSpeaking();

  if (options?.preferredProvider === 'none') {
    return {
      played: false,
      provider: 'unavailable',
      languageCode: bcp47,
      message: 'Voice playback is disabled in Settings.',
    };
  }

  // 1) Check in-memory session clip cache or call Sarvam Bulbul TTS
  const shouldTrySarvam =
    options?.preferredProvider !== 'browser_tts' &&
    !options?.isOffline &&
    options?.allowCloudTts === true &&
    options?.sarvamTtsConfigured === true;

  let cloudError: string | undefined;
  if (shouldTrySarvam) {
    const resolvedSpec = resolveVoiceSpecForLanguage(bcp47, {
      voiceProfile: options?.voiceProfile ?? 'reference_v3',
      requestedSpeaker: options?.speaker,
      pace: options?.pace ?? 0.92,
    });
    const cacheKey = getCacheKey({
      voiceProfile: options?.voiceProfile ?? 'reference_v3',
      speaker: resolvedSpec.speaker,
      pace: resolvedSpec.pace,
      bcp47,
      text: cleanText,
    });
    const cachedClip = memoryClipCache.get(cacheKey);
    if (cachedClip) {
      return playAudioBlobInternal({
        blob: cachedClip.blob,
        mimeType: cachedClip.mimeType,
        langName,
        languageCode: bcp47,
        speaker: cachedClip.speaker,
        model: cachedClip.model,
        options,
      });
    }

    const cloudRes = await synthesizeSpeechWithSarvam({
      text: cleanText,
      targetLanguage: bcp47,
      allowCloud: true,
      isOffline: Boolean(options?.isOffline),
      voiceProfile: options?.voiceProfile ?? 'reference_v3',
      speaker: resolvedSpec.speaker,
      pace: resolvedSpec.pace,
    });
    if (cloudRes.success && cloudRes.audioBase64) {
      const mimeType = cloudRes.mimeType ?? 'audio/wav';
      const blob = base64ToAudioBlob(cloudRes.audioBase64, mimeType);
      if (memoryClipCache.size >= 50) {
        const oldestKey = memoryClipCache.keys().next().value;
        if (oldestKey) memoryClipCache.delete(oldestKey);
      }
      memoryClipCache.set(cacheKey, {
        blob,
        mimeType,
        speaker: cloudRes.speaker,
        model: cloudRes.model,
      });
      return playSarvamAudio(cloudRes, langName, options);
    }
    cloudError = cloudRes.error;
  }

  // 2) Fallback strictly to matching browser SpeechSynthesis voice (never substitute English)
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    options?.onError?.(cloudError ?? UNAVAILABLE_VOICE_MESSAGE);
    return {
      played: false,
      provider: 'unavailable',
      languageCode: bcp47,
      message: cloudError ?? UNAVAILABLE_VOICE_MESSAGE,
    };
  }

  const voices = await loadBrowserVoices();
  const matching = findVoicesForTargetLanguage(voices, bcp47);

  if (matching.length === 0) {
    const msg = cloudError
      ? `${UNAVAILABLE_VOICE_MESSAGE} (${cloudError})`
      : UNAVAILABLE_VOICE_MESSAGE;
    options?.onError?.(msg);
    return {
      played: false,
      provider: 'unavailable',
      languageCode: bcp47,
      message: msg,
    };
  }

  const selectedVoice = matching[0];
  const utterance = new SpeechSynthesisUtterance(cleanText);
  utterance.lang = selectedVoice.lang || bcp47;
  utterance.voice = selectedVoice;
  utterance.rate =
    typeof options?.pace === 'number' && Number.isFinite(options.pace)
      ? Math.min(2.0, Math.max(0.5, options.pace))
      : 0.92;

  // Retain reference during playback to guard Chromium GC cancellation
  (window as unknown as { __bolosetuUtterance?: SpeechSynthesisUtterance | null }).__bolosetuUtterance =
    utterance;

  utterance.onstart = () => options?.onStart?.('browser_tts');
  utterance.onend = () => {
    (window as unknown as { __bolosetuUtterance?: SpeechSynthesisUtterance | null }).__bolosetuUtterance =
      null;
    options?.onEnd?.();
  };
  utterance.onerror = (ev) => {
    (window as unknown as { __bolosetuUtterance?: SpeechSynthesisUtterance | null }).__bolosetuUtterance =
      null;
    const errMsg = ev.error === 'not-allowed'
      ? 'Browser blocked automatic speech playback. Tap Play to listen.'
      : UNAVAILABLE_VOICE_MESSAGE;
    options?.onError?.(errMsg);
  };

  window.speechSynthesis.speak(utterance);

  return {
    played: true,
    provider: 'browser_tts',
    voiceName: selectedVoice.name,
    languageCode: bcp47,
    message: `Speaking ${langName} (${selectedVoice.lang}) via browser voice "${selectedVoice.name}".`,
  };
}
