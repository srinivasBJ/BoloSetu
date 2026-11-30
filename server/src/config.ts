import { SUPPORTED_LANGUAGES } from '../../shared/languages.js';
import { LocalDemoTranslationProvider } from '../../shared/localTranslation.js';
import {
  DEFAULT_BULBUL_V3_SPEAKERS,
  DEFAULT_BULBUL_V4_FLASH_SPEAKERS,
} from './providers/sarvamTtsProvider.js';
import type {
  PublicAppConfig,
  SarvamChatBackendStatus,
  SpeechProviderBackendStatus,
  TranslationProviderStatus,
  TtsProviderBackendStatus,
} from '../../shared/types.js';

export interface ServerConfig {
  port: number;
  version: string;
  sarvamApiKey: string | null;
  sarvamTranslateModel: 'mayura:v1' | 'sarvam-translate:v1';
  sarvamSttModel: 'saaras:v4' | 'saaras:v3';
  sarvamTtsModel: 'bulbul:v4-flash' | 'bulbul:v3';
  sarvamChatModel?: 'sarvam-105b-conversations' | 'sarvam-105b';
}

export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const parsedPort = Number.parseInt(env.PORT ?? '3000', 10);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3000;
  const rawKey = env.SARVAM_API_KEY?.trim() ?? '';
  const sarvamApiKey = rawKey.length > 0 ? rawKey : null;
  const rawModel = env.SARVAM_TRANSLATE_MODEL?.trim();
  const sarvamTranslateModel =
    rawModel === 'sarvam-translate:v1' ? 'sarvam-translate:v1' : 'mayura:v1';
  const rawSttModel = env.SARVAM_STT_MODEL?.trim();
  const sarvamSttModel = rawSttModel === 'saaras:v3' ? 'saaras:v3' : 'saaras:v4';
  const rawTtsModel = env.SARVAM_TTS_MODEL?.trim();
  const sarvamTtsModel = rawTtsModel === 'bulbul:v3' ? 'bulbul:v3' : 'bulbul:v4-flash';
  const rawChatModel = env.SARVAM_CHAT_MODEL?.trim();
  const sarvamChatModel =
    rawChatModel === 'sarvam-105b' ? 'sarvam-105b' : 'sarvam-105b-conversations';

  return {
    port,
    version: '0.2.0',
    sarvamApiKey,
    sarvamTranslateModel,
    sarvamSttModel,
    sarvamTtsModel,
    sarvamChatModel,
  };
}

export function getSarvamStatus(config: ServerConfig): TranslationProviderStatus {
  return {
    id: 'sarvam',
    name: 'Sarvam AI Cloud Translation',
    configured: Boolean(config.sarvamApiKey),
    availableOffline: false,
    mode: 'cloud_api',
    model: config.sarvamTranslateModel,
    detail: config.sarvamApiKey
      ? `Configured on backend (${config.sarvamTranslateModel}). Requires internet and user permission.`
      : 'Not configured (SARVAM_API_KEY is unset). Using local verified phrasebook and civic templates.',
  };
}

export function getSarvamSpeechStatus(config: ServerConfig): SpeechProviderBackendStatus {
  return {
    id: 'sarvam_saaras',
    name: 'Sarvam Saaras v4 Speech-to-Text',
    configured: Boolean(config.sarvamApiKey),
    availableOffline: false,
    model: config.sarvamSttModel,
    detail: config.sarvamApiKey
      ? `Configured on backend (${config.sarvamSttModel}). Supports realtime WebSocket (/ws/speech), short REST (<=30s), and Batch STT (>30s) in transcribe/codemix modes.`
      : 'Not configured (SARVAM_API_KEY is unset). Using browser speech recognition or local audio + manual entry.',
  };
}

export function getSarvamTtsStatus(config: ServerConfig): TtsProviderBackendStatus {
  const speakers =
    config.sarvamTtsModel === 'bulbul:v3'
      ? { ...DEFAULT_BULBUL_V3_SPEAKERS }
      : { ...DEFAULT_BULBUL_V4_FLASH_SPEAKERS };
  return {
    id: 'sarvam_bulbul',
    name: 'Sarvam Bulbul Text-to-Speech',
    configured: Boolean(config.sarvamApiKey),
    availableOffline: false,
    model: config.sarvamTtsModel,
    speakers,
    referenceSpeakers: { ...DEFAULT_BULBUL_V3_SPEAKERS },
    defaultPace: 0.92,
    detail: config.sarvamApiKey
      ? `Configured on backend (${config.sarvamTtsModel}). Speaks translated te-IN, hi-IN, gu-IN, and en-IN via POST /api/tts/speak.`
      : `Not configured (SARVAM_API_KEY is unset). Target model ${config.sarvamTtsModel}; falling back strictly to installed browser voices.`,
  };
}

export function getSarvamChatStatus(config: ServerConfig): SarvamChatBackendStatus {
  const model = config.sarvamChatModel ?? 'sarvam-105b-conversations';
  return {
    id: 'sarvam_chat',
    name: 'Sarvam-105B Conversations (Orchestrator)',
    configured: Boolean(config.sarvamApiKey),
    availableOffline: false,
    model,
    detail: config.sarvamApiKey
      ? `Configured on backend (${model}). Enables optional voice-agent routing to Civic Help.`
      : `Not configured (SARVAM_API_KEY is unset). Using deterministic ConversationOrchestrator routing.`,
  };
}

export function buildPublicConfig(config: ServerConfig): PublicAppConfig {
  const localDemo = new LocalDemoTranslationProvider().getProviderStatus();
  return {
    appName: 'BoloSetu',
    tagline: 'Speak in your language. Hear it in theirs.',
    subtitle: 'Multilingual Voice Interpreter for Indian Languages',
    version: config.version,
    languages: SUPPORTED_LANGUAGES,
    realtimeSpeechEndpoint: '/ws/speech',
    providers: {
      localDemo,
      sarvam: getSarvamStatus(config),
      sarvamSpeech: getSarvamSpeechStatus(config),
      sarvamTts: getSarvamTtsStatus(config),
      sarvamChat: getSarvamChatStatus(config),
    },
    privacy: {
      audioStoredLocallyByDefault: true,
      cloudTranslationRequiresConsent: true,
      cloudSpeechRequiresConsent: true,
    },
  };
}
