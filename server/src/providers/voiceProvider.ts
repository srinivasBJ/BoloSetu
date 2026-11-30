import type {
  TtsProviderBackendStatus,
  TtsSynthesisResult,
  VoiceProfileId,
} from '../../../shared/types.js';
import {
  CENTRAL_VOICE_REGISTRY,
  resolveVoiceSpecForLanguage,
  type LanguageVoiceSpec,
} from '../../../shared/voiceRegistry.js';
import { SarvamTtsProvider } from './sarvamTtsProvider.js';

export interface VoiceSynthesisRequest {
  text: string;
  targetLanguage: string;
  voiceProfile?: VoiceProfileId;
  model?: 'bulbul:v3' | 'bulbul:v4-flash';
  speaker?: string;
  pace?: number;
  timeoutMs?: number;
}

export interface VoiceProvider {
  readonly id: string;
  getStatus(): TtsProviderBackendStatus;
  resolveVoice(targetLanguage: string, options?: Partial<VoiceSynthesisRequest>): LanguageVoiceSpec;
  synthesize(request: VoiceSynthesisRequest): Promise<TtsSynthesisResult>;
}

/**
 * Unified server-side voice provider interface shared across Voice Bridge,
 * Civic Issue Reporting, and Settings voice previews.
 */
export class UnifiedVoiceProvider implements VoiceProvider {
  readonly id = 'unified_voice_provider' as const;
  private readonly sarvamTts: SarvamTtsProvider;

  constructor(sarvamTts: SarvamTtsProvider) {
    this.sarvamTts = sarvamTts;
  }

  getStatus(): TtsProviderBackendStatus {
    return this.sarvamTts.getStatus();
  }

  resolveVoice(
    targetLanguage: string,
    options?: Partial<VoiceSynthesisRequest>
  ): LanguageVoiceSpec {
    return resolveVoiceSpecForLanguage(targetLanguage, {
      voiceProfile: options?.voiceProfile,
      modelOverride: options?.model,
      requestedSpeaker: options?.speaker,
      pace: options?.pace,
    });
  }

  getProfiles() {
    return CENTRAL_VOICE_REGISTRY;
  }

  synthesize(request: VoiceSynthesisRequest): Promise<TtsSynthesisResult> {
    return this.sarvamTts.synthesize(request);
  }
}
