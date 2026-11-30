import { verifyPreservedEntities } from '../../../shared/entities.js';
import {
  SUPPORTED_LANGUAGES,
  detectLanguageByScript,
  getLanguageConfig,
  normalizeLanguageCode,
} from '../../../shared/languages.js';
import type { TranslationProvider } from '../../../shared/localTranslation.js';
import type {
  LanguageConfig,
  TranslationProviderStatus,
  TranslationResult,
} from '../../../shared/types.js';

export interface SarvamTranslateOptions {
  apiKey: string | null;
  model?: 'mayura:v1' | 'sarvam-translate:v1';
  fetchFn?: typeof fetch;
  endpoint?: string;
}

interface SarvamApiResponse {
  request_id?: string;
  translated_text?: string;
  source_language_code?: string;
  error?: { message?: string } | string;
  message?: string;
}

const DEFAULT_SARVAM_ENDPOINT = 'https://api.sarvam.ai/translate';

/**
 * Optional Sarvam AI Text Translation API provider.
 * Uses official POST https://api.sarvam.ai/translate with api-subscription-key header.
 */
export class SarvamTranslationProvider implements TranslationProvider {
  readonly id = 'sarvam' as const;
  private readonly apiKey: string | null;
  private readonly model: 'mayura:v1' | 'sarvam-translate:v1';
  private readonly fetchFn: typeof fetch;
  private readonly endpoint: string;

  constructor(options: SarvamTranslateOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model ?? 'mayura:v1';
    this.fetchFn = options.fetchFn ?? fetch;
    this.endpoint = options.endpoint ?? DEFAULT_SARVAM_ENDPOINT;
  }

  getSupportedLanguages(): LanguageConfig[] {
    return SUPPORTED_LANGUAGES;
  }

  getProviderStatus(): TranslationProviderStatus {
    return {
      id: 'sarvam',
      name: 'Sarvam AI Cloud Translation',
      configured: Boolean(this.apiKey),
      availableOffline: false,
      mode: 'cloud_api',
      detail: this.apiKey
        ? `Sarvam API ready (${this.model}).`
        : 'Sarvam API key is not configured on backend.',
    };
  }

  async detectLanguage(text: string): Promise<string> {
    return detectLanguageByScript(text);
  }

  private toSarvamCode(code: string): string | null {
    if (code === 'auto') return 'auto';
    const config = getLanguageConfig(code);
    return config?.sarvamCode ?? null;
  }

  async translate(
    text: string,
    sourceLanguage: string,
    targetLanguage: string,
    timeoutMs: number = 15_000
  ): Promise<TranslationResult> {
    const trimmed = text.trim();
    const srcNorm =
      sourceLanguage === 'auto' ? 'auto' : normalizeLanguageCode(sourceLanguage);
    const tgtNorm = normalizeLanguageCode(targetLanguage);
    const detected = await this.detectLanguage(trimmed);

    if (!trimmed) {
      return {
        originalText: text,
        translatedText: '',
        sourceLanguage: srcNorm,
        targetLanguage: tgtNorm,
        detectedLanguage: detected,
        provider: 'sarvam',
        translated: false,
        preservedEntities: [],
        missingEntities: [],
        requiresConfirmation: false,
        error: 'Cannot translate empty text.',
      };
    }

    if (!this.apiKey) {
      return {
        originalText: trimmed,
        translatedText: trimmed,
        sourceLanguage: srcNorm,
        targetLanguage: tgtNorm,
        detectedLanguage: detected,
        provider: 'sarvam',
        translated: false,
        preservedEntities: [],
        missingEntities: [],
        requiresConfirmation: true,
        confirmationReason: 'Cloud translation is not configured on this server.',
        error: 'SARVAM_API_KEY is not configured.',
      };
    }

    const sarvamSource = this.toSarvamCode(srcNorm);
    const sarvamTarget = this.toSarvamCode(tgtNorm);
    if (!sarvamSource || !sarvamTarget || sarvamTarget === 'auto') {
      return {
        originalText: trimmed,
        translatedText: trimmed,
        sourceLanguage: srcNorm,
        targetLanguage: tgtNorm,
        detectedLanguage: detected,
        provider: 'sarvam',
        translated: false,
        preservedEntities: [],
        missingEntities: [],
        requiresConfirmation: true,
        error: `Unsupported Sarvam language pair: ${sourceLanguage} -> ${targetLanguage}`,
      };
    }

    if (srcNorm !== 'auto' && srcNorm === tgtNorm) {
      return {
        originalText: trimmed,
        translatedText: trimmed,
        sourceLanguage: srcNorm,
        targetLanguage: tgtNorm,
        detectedLanguage: detected,
        provider: 'sarvam',
        translated: false,
        preservedEntities: [],
        missingEntities: [],
        requiresConfirmation: true,
        error: 'Source and target languages cannot be identical.',
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await this.fetchFn(this.endpoint, {
        method: 'POST',
        headers: {
          'api-subscription-key': this.apiKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          input: trimmed,
          source_language_code: sarvamSource,
          target_language_code: sarvamTarget,
          model: this.model,
        }),
        signal: controller.signal,
      });

      const body = (await response.json().catch(() => ({}))) as SarvamApiResponse;
      if (!response.ok || !body.translated_text) {
        const apiMessage =
          typeof body.error === 'string'
            ? body.error
            : body.error?.message ?? body.message ?? `HTTP ${response.status}`;
        const safeApiMessage = this.apiKey ? apiMessage.replaceAll(this.apiKey, '[REDACTED]') : apiMessage;
        return {
          originalText: trimmed,
          translatedText: trimmed,
          sourceLanguage: srcNorm,
          targetLanguage: tgtNorm,
          detectedLanguage: detected,
          provider: 'sarvam',
          translated: false,
          preservedEntities: [],
          missingEntities: [],
          requiresConfirmation: true,
          confirmationReason: `Sarvam translation failed (${safeApiMessage}). Original text preserved.`,
          error: `Sarvam API error: ${safeApiMessage}`,
        };
      }

      const resolvedSource = body.source_language_code
        ? normalizeLanguageCode(body.source_language_code)
        : srcNorm === 'auto'
          ? detected
          : srcNorm;

      const entityCheck = verifyPreservedEntities(trimmed, body.translated_text);
      return {
        originalText: trimmed,
        translatedText: body.translated_text,
        sourceLanguage: resolvedSource,
        targetLanguage: tgtNorm,
        detectedLanguage: resolvedSource,
        provider: 'sarvam',
        translated: true,
        exactMatch: false,
        preservedEntities: entityCheck.preserved,
        missingEntities: entityCheck.missing,
        requiresConfirmation: entityCheck.requiresConfirmation,
        confirmationReason: entityCheck.confirmationReason,
        note: `Translated via Sarvam (${this.model}). Request ID: ${body.request_id ?? 'n/a'}`,
      };
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const rawMsg = isAbort
        ? 'Sarvam translation request timed out.'
        : err instanceof Error
          ? err.message
          : 'Network error';
      const message = this.apiKey ? rawMsg.replaceAll(this.apiKey, '[REDACTED]') : rawMsg;
      return {
        originalText: trimmed,
        translatedText: trimmed,
        sourceLanguage: srcNorm,
        targetLanguage: tgtNorm,
        detectedLanguage: detected,
        provider: 'sarvam',
        translated: false,
        preservedEntities: [],
        missingEntities: [],
        requiresConfirmation: true,
        confirmationReason: `Cloud translation unreachable (${message}). Original text preserved.`,
        error: `Sarvam network failure: ${message}`,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
