import { getLanguageConfig, toBcp47LanguageCode } from '../../../shared/languages.js';
import type {
  TtsProviderBackendStatus,
  TtsSynthesisResult,
  VoiceProfileId,
} from '../../../shared/types.js';
import {
  BULBUL_V3_SPEAKER_ALLOWLIST,
  BULBUL_V4_FLASH_PERSONAS,
  DEFAULT_BULBUL_V3_SPEAKERS,
  DEFAULT_BULBUL_V4_FLASH_SPEAKERS,
  isPersonaCompatibleWithLanguage,
  resolveVoiceSpecForLanguage,
} from '../../../shared/voiceRegistry.js';

export {
  BULBUL_V3_SPEAKER_ALLOWLIST,
  BULBUL_V4_FLASH_PERSONAS,
  DEFAULT_BULBUL_V3_SPEAKERS,
  DEFAULT_BULBUL_V4_FLASH_SPEAKERS,
};

export interface SarvamTtsOptions {
  apiKey: string | null;
  model?: 'bulbul:v4-flash' | 'bulbul:v3';
  fetchFn?: typeof fetch;
  endpoint?: string;
}

interface SarvamTtsApiResponse {
  request_id?: string;
  audios?: string[];
  error?: { message?: string } | string;
  message?: string;
}

const DEFAULT_SARVAM_TTS_ENDPOINT = 'https://api.sarvam.ai/text-to-speech';

/**
 * Sarvam Bulbul Text-to-Speech backend provider.
 * Supports both Sarvam Bulbul v4 Flash personas (default when unspecified)
 * and the Reference Bulbul v3 profile (`reference_v3`: priya / kavitha / pooja / aditya @ 0.92x).
 */
export class SarvamTtsProvider {
  readonly id = 'sarvam_bulbul' as const;
  private readonly apiKey: string | null;
  private readonly model: 'bulbul:v4-flash' | 'bulbul:v3';
  private readonly fetchFn: typeof fetch;
  private readonly endpoint: string;

  constructor(options: SarvamTtsOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model ?? 'bulbul:v4-flash';
    this.fetchFn = options.fetchFn ?? fetch;
    this.endpoint = options.endpoint ?? DEFAULT_SARVAM_TTS_ENDPOINT;
  }

  getDefaultSpeakers(): Record<string, string> {
    return this.model === 'bulbul:v3'
      ? { ...DEFAULT_BULBUL_V3_SPEAKERS }
      : { ...DEFAULT_BULBUL_V4_FLASH_SPEAKERS };
  }

  getSpeakerForLanguage(
    targetLanguage: string,
    requestedSpeaker?: string,
    modelOverride?: 'bulbul:v4-flash' | 'bulbul:v3'
  ): string {
    const activeModel = modelOverride ?? this.model;
    const bcp47 = toBcp47LanguageCode(targetLanguage);
    if (activeModel === 'bulbul:v3') {
      if (requestedSpeaker && BULBUL_V3_SPEAKER_ALLOWLIST.has(requestedSpeaker)) {
        return requestedSpeaker;
      }
      return DEFAULT_BULBUL_V3_SPEAKERS[bcp47] ?? 'priya';
    }

    if (
      requestedSpeaker &&
      requestedSpeaker !== 'auto' &&
      isPersonaCompatibleWithLanguage(requestedSpeaker, bcp47, 'bulbul:v4-flash')
    ) {
      return requestedSpeaker;
    }
    return DEFAULT_BULBUL_V4_FLASH_SPEAKERS[bcp47] ?? 'simran_en_customer';
  }

  getStatus(): TtsProviderBackendStatus {
    return {
      id: 'sarvam_bulbul',
      name: 'Sarvam Bulbul Text-to-Speech',
      configured: Boolean(this.apiKey),
      availableOffline: false,
      model: this.model,
      speakers: this.getDefaultSpeakers(),
      referenceSpeakers: { ...DEFAULT_BULBUL_V3_SPEAKERS },
      defaultPace: 0.92,
      detail: this.apiKey
        ? `Configured on backend (${this.model} + reference bulbul:v3 profile). Speaks te-IN, hi-IN, gu-IN, and en-IN.`
        : 'Missing SARVAM_API_KEY on backend. Cloud synthesis requires API key + consent; browser fallback uses strictly matching target voices only.',
    };
  }

  async synthesize(input: {
    text: string;
    targetLanguage: string;
    voiceProfile?: VoiceProfileId;
    model?: 'bulbul:v4-flash' | 'bulbul:v3';
    speaker?: string;
    pace?: number;
    timeoutMs?: number;
  }): Promise<TtsSynthesisResult> {
    const trimmed = input.text.trim();
    const langCfg = getLanguageConfig(input.targetLanguage);
    const bcp47 = langCfg?.ttsLang ?? toBcp47LanguageCode(input.targetLanguage);

    const activeProfile: VoiceProfileId | undefined = input.voiceProfile;
    const activeModel: 'bulbul:v4-flash' | 'bulbul:v3' =
      input.model === 'bulbul:v3' || activeProfile === 'reference_v3'
        ? 'bulbul:v3'
        : input.model === 'bulbul:v4-flash' || activeProfile === 'sarvam_v4_flash'
          ? 'bulbul:v4-flash'
          : this.model;

    if (!langCfg) {
      return {
        provider: 'sarvam_bulbul',
        model: activeModel,
        voiceProfile: activeProfile,
        languageCode: bcp47,
        success: false,
        error: `Unsupported TTS target language: ${input.targetLanguage}`,
      };
    }

    if (!trimmed) {
      return {
        provider: 'sarvam_bulbul',
        model: activeModel,
        voiceProfile: activeProfile,
        languageCode: bcp47,
        success: false,
        error: 'Cannot synthesize empty text.',
      };
    }

    if (trimmed.length > 2500) {
      return {
        provider: 'sarvam_bulbul',
        model: activeModel,
        voiceProfile: activeProfile,
        languageCode: bcp47,
        success: false,
        error: 'Text exceeds Sarvam TTS limit of 2500 characters.',
      };
    }

    if (input.speaker && input.speaker !== 'auto') {
      const valid = isPersonaCompatibleWithLanguage(input.speaker, bcp47, activeModel);
      if (!valid) {
        return {
          provider: 'sarvam_bulbul',
          model: activeModel,
          voiceProfile: activeProfile,
          languageCode: bcp47,
          success: false,
          error: `Speaker "${input.speaker}" is not valid for model ${activeModel} and language ${bcp47}.`,
        };
      }
    }

    if (!this.apiKey) {
      return {
        provider: 'sarvam_bulbul',
        model: activeModel,
        voiceProfile: activeProfile,
        languageCode: bcp47,
        success: false,
        error: 'SARVAM_API_KEY is not configured on the backend for Sarvam Bulbul TTS.',
      };
    }

    const spec = resolveVoiceSpecForLanguage(bcp47, {
      voiceProfile: activeProfile,
      modelOverride: activeModel,
      requestedSpeaker: input.speaker,
      pace: input.pace,
    });
    const speaker = spec.speaker;
    const pace =
      typeof input.pace === 'number' && Number.isFinite(input.pace)
        ? Math.min(2.0, Math.max(0.5, input.pace))
        : activeProfile
          ? spec.pace
          : activeModel === 'bulbul:v3'
            ? 0.92
            : 1.0;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 20000);

    try {
      const response = await this.fetchFn(this.endpoint, {
        method: 'POST',
        headers: {
          'api-subscription-key': this.apiKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          text: trimmed,
          language_code: bcp47,
          model: activeModel,
          speaker,
          speech_sample_rate: 22050,
          output_audio_codec: 'wav',
          pace,
          enable_preprocessing: true,
        }),
        signal: controller.signal,
      });

      const body = (await response.json().catch(() => ({}))) as SarvamTtsApiResponse;
      const audioBase64 = Array.isArray(body.audios) ? body.audios[0] : undefined;

      if (!response.ok || !audioBase64) {
        const apiMessage =
          typeof body.error === 'string'
            ? body.error
            : body.error?.message ?? body.message ?? `HTTP ${response.status}`;
        return {
          provider: 'sarvam_bulbul',
          model: activeModel,
          voiceProfile: activeProfile,
          speaker,
          pace,
          languageCode: bcp47,
          success: false,
          error: `Sarvam TTS error: ${apiMessage}`,
        };
      }

      return {
        provider: 'sarvam_bulbul',
        model: activeModel,
        voiceProfile: activeProfile,
        speaker,
        pace,
        languageCode: bcp47,
        audioBase64,
        mimeType: 'audio/wav',
        requestId: body.request_id,
        success: true,
      };
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const msg = isAbort
        ? 'Sarvam TTS request timed out.'
        : err instanceof Error
          ? err.message
          : 'Network failure';
      return {
        provider: 'sarvam_bulbul',
        model: activeModel,
        voiceProfile: activeProfile,
        speaker,
        pace,
        languageCode: bcp47,
        success: false,
        error: `Sarvam TTS connection error: ${msg}`,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
