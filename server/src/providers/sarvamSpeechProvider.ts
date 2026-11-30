import { getLanguageConfig, normalizeLanguageCode } from '../../../shared/languages.js';
import { MAX_SYNC_REST_DURATION_SEC } from '../../../shared/speechPolicy.js';
import type { SpeechProviderBackendStatus, SpeechTranscriptionResult } from '../../../shared/types.js';

export interface SarvamSpeechOptions {
  apiKey: string | null;
  model?: 'saaras:v4' | 'saaras:v3';
  fetchFn?: typeof fetch;
  endpoint?: string;
}

interface SarvamSttApiResponse {
  request_id?: string;
  transcript?: string;
  language_code?: string;
  language_probability?: number;
  error?: { message?: string } | string;
  message?: string;
}

const DEFAULT_SARVAM_STT_ENDPOINT = 'https://api.sarvam.ai/speech-to-text';

/**
 * Optional Sarvam AI Speech-to-Text provider using Saaras v4.
 * Endpoint: POST https://api.sarvam.ai/speech-to-text (multipart/form-data)
 * Header: api-subscription-key
 */
export class SarvamSpeechProvider {
  readonly id = 'sarvam_saaras' as const;
  private readonly apiKey: string | null;
  private readonly model: 'saaras:v4' | 'saaras:v3';
  private readonly fetchFn: typeof fetch;
  private readonly endpoint: string;

  constructor(options: SarvamSpeechOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model ?? 'saaras:v4';
    this.fetchFn = options.fetchFn ?? fetch;
    this.endpoint = options.endpoint ?? DEFAULT_SARVAM_STT_ENDPOINT;
  }

  getStatus(): SpeechProviderBackendStatus {
    return {
      id: 'sarvam_saaras',
      name: 'Sarvam Saaras v4 Speech-to-Text',
      configured: Boolean(this.apiKey),
      availableOffline: false,
      model: this.model,
      detail: this.apiKey
        ? `Configured on backend (${this.model}). Supports te-IN, hi-IN, gu-IN, en-IN, and auto-detect in transcribe (default) or codemix mode.`
        : 'Not configured (SARVAM_API_KEY is unset). Using browser speech recognition or local audio capture with manual entry.',
    };
  }

  private resolveLanguageCode(code?: string): string {
    if (!code || code === 'auto' || code === 'unknown') {
      return 'unknown';
    }
    const cfg = getLanguageConfig(code);
    return cfg?.sarvamCode ?? 'unknown';
  }

  async transcribeAudio(input: {
    audioBuffer: Buffer;
    mimeType: string;
    languageCode?: string;
    mode?: 'transcribe' | 'codemix';
    durationSec?: number;
    timeoutMs?: number;
  }): Promise<SpeechTranscriptionResult> {
    if (!input.audioBuffer || input.audioBuffer.byteLength === 0) {
      return {
        transcript: '',
        languageCode: input.languageCode ?? 'unknown',
        detectedLanguage: 'unknown',
        provider: 'sarvam_saaras',
        routeUsed: 'rest',
        model: this.model,
        errorCode: 'EMPTY_AUDIO',
        success: false,
        error: 'Audio recording is empty (0 bytes). Cannot transcribe empty audio.',
      };
    }

    if (
      typeof input.durationSec === 'number' &&
      Number.isFinite(input.durationSec) &&
      input.durationSec > MAX_SYNC_REST_DURATION_SEC
    ) {
      return {
        transcript: '',
        languageCode: input.languageCode ?? 'unknown',
        detectedLanguage: 'unknown',
        provider: 'sarvam_saaras',
        routeUsed: 'rest',
        model: this.model,
        mode: input.mode ?? 'transcribe',
        errorCode: 'DURATION_EXCEEDS_REST_LIMIT',
        retryableWithBatch: true,
        success: false,
        error: `Recording duration (${Math.round(input.durationSec)}s) exceeds Sarvam REST limit of ${MAX_SYNC_REST_DURATION_SEC}s. Route to Sarvam Batch STT (/api/speech/batch).`,
      };
    }

    if (!this.apiKey) {
      return {
        transcript: '',
        languageCode: input.languageCode ?? 'unknown',
        detectedLanguage: 'unknown',
        provider: 'sarvam_saaras',
        routeUsed: 'rest',
        model: this.model,
        errorCode: 'API_KEY_MISSING',
        success: false,
        error: 'Sarvam speech recognition is unavailable because SARVAM_API_KEY is not configured on the backend.',
      };
    }

    const sarvamLang = this.resolveLanguageCode(input.languageCode);
    const mode = input.mode ?? 'transcribe';
    const cleanMime = input.mimeType?.split(';')[0]?.trim() || 'audio/webm';
    const ext = cleanMime.includes('wav')
      ? 'wav'
      : cleanMime.includes('ogg')
        ? 'ogg'
        : cleanMime.includes('mp4')
          ? 'm4a'
          : 'webm';

    const formData = new FormData();
    formData.append('file', new Blob([new Uint8Array(input.audioBuffer)], { type: cleanMime }), `speech.${ext}`);
    formData.append('model', this.model);
    formData.append('mode', mode);
    formData.append('language_code', sarvamLang);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 25000);

    try {
      const response = await this.fetchFn(this.endpoint, {
        method: 'POST',
        headers: {
          'api-subscription-key': this.apiKey,
        },
        body: formData,
        signal: controller.signal,
      });

      const body = (await response.json().catch(() => ({}))) as SarvamSttApiResponse;
      if (!response.ok) {
        const apiMessage =
          typeof body.error === 'string'
            ? body.error
            : body.error?.message ?? body.message ?? `HTTP ${response.status}`;
        const isAuth = response.status === 401 || response.status === 403;
        const isDuration = /exceeds.*30\s*second|maximum limit of 30|batch api/i.test(apiMessage);
        return {
          transcript: '',
          languageCode: sarvamLang,
          detectedLanguage: 'unknown',
          provider: 'sarvam_saaras',
          routeUsed: 'rest',
          model: this.model,
          mode,
          errorCode: isAuth
            ? 'AUTH_FAILED'
            : isDuration
              ? 'DURATION_EXCEEDS_REST_LIMIT'
              : `HTTP_${response.status}`,
          retryableWithBatch: isDuration,
          success: false,
          error: isAuth
            ? `Sarvam authentication failed (HTTP ${response.status}): verify SARVAM_API_KEY in server .env.`
            : `Sarvam speech API error: ${apiMessage}`,
        };
      }

      const transcript = (body.transcript ?? '').trim();
      const detected = body.language_code
        ? normalizeLanguageCode(body.language_code)
        : sarvamLang === 'unknown'
          ? 'unknown'
          : normalizeLanguageCode(sarvamLang);

      if (!transcript) {
        return {
          transcript: '',
          languageCode: body.language_code ?? sarvamLang,
          detectedLanguage: detected,
          languageProbability: body.language_probability,
          provider: 'sarvam_saaras',
          routeUsed: 'rest',
          model: this.model,
          mode,
          success: false,
          incomplete: true,
          error: 'No intelligible speech transcript was returned by Sarvam Saaras v4. Please retry or edit manually.',
        };
      }

      return {
        transcript,
        languageCode: body.language_code ?? sarvamLang,
        detectedLanguage: detected,
        languageProbability: body.language_probability,
        provider: 'sarvam_saaras',
        routeUsed: 'rest',
        model: this.model,
        mode,
        success: true,
      };
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const rawMsg = isAbort
        ? 'Sarvam speech request timed out.'
        : err instanceof Error
          ? err.message
          : 'Network failure';
      const safeMsg = this.apiKey ? rawMsg.replace(this.apiKey, '[REDACTED]') : rawMsg;
      return {
        transcript: '',
        languageCode: sarvamLang,
        detectedLanguage: 'unknown',
        provider: 'sarvam_saaras',
        routeUsed: 'rest',
        model: this.model,
        mode,
        errorCode: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
        success: false,
        error: `Sarvam speech connection error: ${safeMsg}`,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
