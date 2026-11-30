import { toBcp47LanguageCode } from '@shared/languages.js';
import type { DiagnosticStatus } from '@shared/types.js';
import type { MicDeviceState, MicPermissionState, RecordingLifecycleState } from '../hooks/useAudioRecorder.ts';
import type { UserPreferences } from '../types/storage.ts';

export interface FullDiagnosticsSnapshot {
  speech: {
    provider: string;
    model: string;
    connectionStatus: DiagnosticStatus;
    authStatus: DiagnosticStatus;
    consentStatus: 'Granted' | 'Consent disabled';
    statusBadge: DiagnosticStatus;
    detail: string;
  };
  translation: {
    provider: string;
    model: string;
    authStatus: DiagnosticStatus;
    consentStatus: 'Granted' | 'Consent disabled';
    statusBadge: DiagnosticStatus;
    detail: string;
  };
  tts: {
    provider: string;
    model: string;
    selectedSpeaker: string;
    targetLanguage: string;
    authStatus: DiagnosticStatus;
    consentStatus: 'Granted' | 'Consent disabled';
    statusBadge: DiagnosticStatus;
    detail: string;
  };
  microphone: {
    permissionStatus: string;
    inputDevice: string;
    recordingState: string;
  };
  chat: {
    provider: string;
    model: string;
    authStatus: DiagnosticStatus;
    consentStatus: 'Granted' | 'Consent disabled';
    statusBadge: DiagnosticStatus;
    detail: string;
  };
}

export function evaluateProviderDiagnostics(params: {
  prefs: UserPreferences;
  isOffline: boolean;
  sarvamConfigured: boolean;
  sarvamSpeechConfigured: boolean;
  sarvamTtsConfigured: boolean;
  sarvamChatConfigured?: boolean;
  sttModel?: string;
  translateModel?: string;
  ttsModel?: string;
  chatModel?: string;
  ttsSpeakers?: Record<string, string>;
  targetLanguage?: string;
  wsConnected?: boolean;
  sttError?: string | null;
  micPermission: MicPermissionState;
  micDeviceState: MicDeviceState;
  activeDeviceLabel: string;
  recordingState: RecordingLifecycleState;
}): FullDiagnosticsSnapshot {
  const { prefs, isOffline } = params;
  const targetBcp47 = toBcp47LanguageCode(params.targetLanguage ?? prefs.bridgeLangB);

  // 1. Speech Recognition Diagnostics
  const isCloudStt =
    prefs.speechProvider === 'sarvam_realtime' || prefs.speechProvider === 'sarvam_saaras';
  const sttConsent: 'Granted' | 'Consent disabled' = prefs.allowCloudSpeech
    ? 'Granted'
    : 'Consent disabled';

  let sttAuth: DiagnosticStatus = 'Missing API key';
  if (params.sarvamSpeechConfigured) {
    sttAuth = 'Configured but disconnected';
  }

  let sttStatusBadge: DiagnosticStatus;
  let sttConnStatus: DiagnosticStatus;

  if (isOffline && prefs.speechProvider !== 'manual_audio') {
    sttStatusBadge = 'Offline';
    sttConnStatus = 'Offline';
  } else if (params.sttError) {
    sttStatusBadge = 'Failed';
    sttConnStatus = 'Failed';
  } else if (isCloudStt) {
    if (!params.sarvamSpeechConfigured) {
      sttStatusBadge = 'Missing API key';
      sttConnStatus = 'Missing API key';
    } else if (!prefs.allowCloudSpeech) {
      sttStatusBadge = 'Consent disabled';
      sttConnStatus = 'Consent disabled';
    } else if (prefs.speechProvider === 'sarvam_realtime') {
      sttConnStatus = params.wsConnected ? 'Connected' : 'Configured but disconnected';
      sttStatusBadge = params.wsConnected ? 'Connected' : 'Configured but disconnected';
      sttAuth = 'Connected';
    } else {
      sttConnStatus = 'Configured but disconnected';
      sttStatusBadge = 'Configured but disconnected';
      sttAuth = 'Connected';
    }
  } else if (prefs.speechProvider === 'browser_speech') {
    sttConnStatus = 'Configured but disconnected';
    sttStatusBadge = 'Configured but disconnected';
    sttAuth = 'Connected';
  } else {
    sttConnStatus = 'Connected';
    sttStatusBadge = 'Connected';
    sttAuth = 'Connected';
  }

  // 2. Translation Diagnostics
  const trAuth: DiagnosticStatus = params.sarvamConfigured ? 'Connected' : 'Missing API key';
  const trConsent: 'Granted' | 'Consent disabled' = prefs.allowCloudTranslation
    ? 'Granted'
    : 'Consent disabled';
  let trBadge: DiagnosticStatus;
  if (isOffline) {
    trBadge = 'Offline';
  } else if (!params.sarvamConfigured) {
    trBadge = 'Missing API key';
  } else if (!prefs.allowCloudTranslation) {
    trBadge = 'Consent disabled';
  } else {
    trBadge = 'Connected';
  }

  // 3. Text-to-Speech Diagnostics
  const ttsAuth: DiagnosticStatus = params.sarvamTtsConfigured ? 'Connected' : 'Missing API key';
  const ttsConsent: 'Granted' | 'Consent disabled' = prefs.allowCloudTts
    ? 'Granted'
    : 'Consent disabled';
  const selectedSpeaker =
    prefs.ttsProvider === 'sarvam_bulbul'
      ? (params.ttsSpeakers?.[targetBcp47] ?? 'pooja_te_conversation')
      : prefs.ttsProvider === 'browser_tts'
        ? `Device OS Voice (${targetBcp47})`
        : 'Muted (none)';

  let ttsBadge: DiagnosticStatus;
  if (prefs.ttsProvider === 'none') {
    ttsBadge = 'Consent disabled';
  } else if (prefs.ttsProvider === 'sarvam_bulbul') {
    if (isOffline) {
      ttsBadge = 'Offline';
    } else if (!params.sarvamTtsConfigured) {
      ttsBadge = 'Missing API key';
    } else if (!prefs.allowCloudTts) {
      ttsBadge = 'Consent disabled';
    } else {
      ttsBadge = 'Connected';
    }
  } else {
    ttsBadge = 'Configured but disconnected';
  }

  // 4. Microphone Diagnostics
  const permMap: Record<MicPermissionState, string> = {
    prompt: 'Permission not requested',
    granted: 'Permission granted',
    denied: 'Permission denied',
    unsupported: 'Unsupported browser',
    unknown: 'Permission not requested',
  };
  const recMap: Record<RecordingLifecycleState, string> = {
    idle: 'Idle',
    requesting: 'Requesting permission',
    recording: 'Recording live audio',
    stopped: 'Stopped (audio ready)',
    error: 'Failed',
  };

  // 5. Conversational Reasoning / Agent Orchestration (Sarvam-105B Conversations)
  const chatConfigured = params.sarvamChatConfigured ?? params.sarvamConfigured;
  const chatAuth: DiagnosticStatus = chatConfigured ? 'Connected' : 'Missing API key';
  const chatConsent: 'Granted' | 'Consent disabled' = prefs.allowCloudReasoning
    ? 'Granted'
    : 'Consent disabled';
  let chatBadge: DiagnosticStatus;
  if (isOffline) {
    chatBadge = 'Offline';
  } else if (!chatConfigured) {
    chatBadge = 'Missing API key';
  } else if (!prefs.allowCloudReasoning) {
    chatBadge = 'Consent disabled';
  } else {
    chatBadge = 'Connected';
  }

  return {
    speech: {
      provider:
        prefs.speechProvider === 'sarvam_realtime'
          ? 'Sarvam Saaras Realtime (/ws/speech)'
          : prefs.speechProvider === 'sarvam_saaras'
            ? 'Sarvam Saaras REST Fallback (<=30s)'
            : prefs.speechProvider === 'browser_speech'
              ? 'Browser SpeechRecognition'
              : 'Local Audio + Manual Entry',
      model: isCloudStt ? (params.sttModel ?? 'saaras:v4') : 'local/browser',
      connectionStatus: sttConnStatus,
      authStatus: isCloudStt ? sttAuth : 'Connected',
      consentStatus: sttConsent,
      statusBadge: sttStatusBadge,
      detail:
        sttStatusBadge === 'Missing API key'
          ? 'Set SARVAM_API_KEY in backend environment (.env) to enable live Saaras v4.'
          : sttStatusBadge === 'Consent disabled'
            ? 'Enable cloud speech consent to stream audio to Sarvam Saaras v4.'
            : sttStatusBadge === 'Offline'
              ? 'Offline: cloud speech disabled; local audio + manual editing active.'
              : sttStatusBadge === 'Failed'
                ? params.sttError || 'Speech connection failed.'
                : sttConnStatus,
    },
    translation: {
      provider:
        !isOffline && params.sarvamConfigured && prefs.allowCloudTranslation
          ? 'Sarvam AI Cloud + Local Phrasebook'
          : 'Local Verified Phrasebook (Fallback)',
      model: params.translateModel ?? 'mayura:v1',
      authStatus: trAuth,
      consentStatus: trConsent,
      statusBadge: trBadge,
      detail:
        trBadge === 'Missing API key'
          ? 'SARVAM_API_KEY missing: only curated offline phrases & civic templates translate.'
          : trBadge === 'Consent disabled'
            ? 'Cloud translation consent disabled: general prose will not leave device.'
            : trBadge === 'Offline'
              ? 'Offline: curated local phrasebook active.'
              : 'Cloud translation active via backend /api/translate.',
    },
    tts: {
      provider:
        prefs.ttsProvider === 'sarvam_bulbul'
          ? 'Sarvam Bulbul Cloud TTS'
          : prefs.ttsProvider === 'browser_tts'
            ? 'Browser speechSynthesis (Strict Locale)'
            : 'Text Only (Muted)',
      model: prefs.ttsProvider === 'sarvam_bulbul' ? (params.ttsModel ?? 'bulbul:v4-flash') : 'device-os',
      selectedSpeaker,
      targetLanguage: targetBcp47,
      authStatus: prefs.ttsProvider === 'sarvam_bulbul' ? ttsAuth : 'Connected',
      consentStatus: ttsConsent,
      statusBadge: ttsBadge,
      detail:
        ttsBadge === 'Missing API key'
          ? 'SARVAM_API_KEY missing: falls back strictly to installed matching device voices.'
          : ttsBadge === 'Consent disabled'
            ? 'Cloud TTS consent disabled (or muted).'
            : ttsBadge === 'Offline'
              ? 'Offline: device browser voices used only when exact locale matches.'
              : `Configured for ${targetBcp47} using speaker ${selectedSpeaker}.`,
    },
    microphone: {
      permissionStatus: permMap[params.micPermission],
      inputDevice:
        params.micDeviceState === 'no_microphone'
          ? 'No microphone detected'
          : params.micDeviceState === 'unsupported'
            ? 'Unsupported environment'
            : params.activeDeviceLabel || 'Default audio input device',
      recordingState: recMap[params.recordingState],
    },
    chat: {
      provider:
        !isOffline && chatConfigured && prefs.allowCloudReasoning
          ? 'Sarvam-105B + Deterministic Rules'
          : 'Deterministic Local Rules',
      model: params.chatModel ?? 'sarvam-105b-conversations',
      authStatus: chatAuth,
      consentStatus: chatConsent,
      statusBadge: chatBadge,
      detail:
        chatBadge === 'Missing API key'
          ? 'SARVAM_API_KEY missing: deterministic keyword rules handle optional Civic Help routing.'
          : chatBadge === 'Consent disabled'
            ? 'Optional cloud routing disabled; deterministic local rules active.'
            : chatBadge === 'Offline'
              ? 'Offline: deterministic local routing active.'
              : 'Sarvam-105B function calling active when Auto-route Civic Help is enabled.',
    },
  };
}
