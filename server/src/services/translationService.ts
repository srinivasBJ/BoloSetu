import { LocalDemoTranslationProvider } from '../../../shared/localTranslation.js';
import type { TranslationResult } from '../../../shared/types.js';
import type { ServerConfig } from '../config.js';
import { SarvamTranslationProvider } from '../providers/sarvamTranslationProvider.js';

export interface TranslateRequestOptions {
  text: string;
  sourceLanguage: string;
  targetLanguage: string;
  allowCloud?: boolean;
  preferredProvider?: 'auto' | 'local_demo' | 'sarvam';
}

export class TranslationService {
  private readonly localProvider: LocalDemoTranslationProvider;
  private readonly sarvamProvider: SarvamTranslationProvider;
  private readonly config: ServerConfig;

  constructor(
    config: ServerConfig,
    options?: {
      localProvider?: LocalDemoTranslationProvider;
      sarvamProvider?: SarvamTranslationProvider;
    }
  ) {
    this.config = config;
    this.localProvider = options?.localProvider ?? new LocalDemoTranslationProvider();
    this.sarvamProvider =
      options?.sarvamProvider ??
      new SarvamTranslationProvider({
        apiKey: config.sarvamApiKey,
        model: config.sarvamTranslateModel,
      });
  }

  async translate(req: TranslateRequestOptions): Promise<TranslationResult> {
    const allowCloud = req.allowCloud === true;
    const prefer = req.preferredProvider ?? 'auto';
    const canUseSarvam =
      Boolean(this.config.sarvamApiKey) && allowCloud && prefer !== 'local_demo';

    // Always prefer exact verified phrasebook match when in 'auto' or 'local_demo'.
    // For non-exact sentences, use Sarvam AI when configured & permitted; otherwise keep local template/fallback.
    const localResult = await this.localProvider.translate(
      req.text,
      req.sourceLanguage,
      req.targetLanguage
    );

    if (prefer === 'local_demo') {
      return localResult;
    }

    if (prefer === 'auto' && ((localResult.translated && localResult.exactMatch) || !canUseSarvam)) {
      return localResult;
    }

    if (prefer === 'sarvam' && !this.config.sarvamApiKey) {
      return {
        ...localResult,
        error: localResult.translated
          ? undefined
          : 'Sarvam API key is not configured. Using local demo mode.',
      };
    }

    if (canUseSarvam) {
      const sarvamResult = await this.sarvamProvider.translate(
        req.text,
        req.sourceLanguage,
        req.targetLanguage
      );
      if (sarvamResult.translated) {
        return sarvamResult;
      }

      // Cloud failed -> fallback to local template/phrasebook if matched, else preserve original with error
      if (localResult.translated) {
        return {
          ...localResult,
          fallbackUsed: true,
          note: `${localResult.note ?? ''} (Used local fallback after cloud error: ${sarvamResult.error})`,
        };
      }

      return {
        ...sarvamResult,
        fallbackUsed: true,
      };
    }

    return localResult;
  }
}
