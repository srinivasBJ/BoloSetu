import type {
  CivicComplaint,
  CivicSpeechLanguageMode,
  PreservedEntity,
  RecordingDurableState,
  TranslationProviderId,
  TurnLanguageVariant,
  TurnStatus,
  VoiceProfileId,
} from '@shared/types.js';

export type StoredTurnLanguageVariant = TurnLanguageVariant & {
  ttsAudioBlob?: Blob;
  ttsAudioMimeType?: string;
};

export type ConversationType = 'voice_bridge' | 'civic_complaint';

export type ProcessingStatus =
  | 'verified_local'
  | 'cloud_translated'
  | 'untranslated'
  | 'manual_edited'
  | 'pending_sync'
  | 'synced_simulated';

export type SpeechProviderId =
  | 'sarvam_realtime'
  | 'sarvam_saaras'
  | 'browser_speech'
  | 'manual_audio';

export type TtsProviderId = 'sarvam_bulbul' | 'browser_tts' | 'none';

export interface ConversationRecord {
  id: string;
  timestamp: string;
  speaker?: 'participant_a' | 'participant_b' | 'citizen';
  sourceLanguage: string;
  targetLanguage: string;
  detectedLanguage?: string;
  originalTranscript: string;
  translatedTranscript: string;
  provider: TranslationProviderId;
  speechProvider?: SpeechProviderId | string;
  ttsProvider?: TtsProviderId | string;
  turnStatus?: TurnStatus;
  conversationType: ConversationType;
  processingStatus: ProcessingStatus;
  preservedEntities: PreservedEntity[];
  missingEntities: PreservedEntity[];
  requiresConfirmation: boolean;
  audioBlob?: Blob;
  audioMimeType?: string;
  audioByteSize?: number;
  audioDurationSec?: number;
  ttsAudioBlob?: Blob;
  ttsAudioMimeType?: string;
  ttsSpeaker?: string;
  ttsModel?: string;
  languageProbability?: number;
  isCodeMixed?: boolean;
  variants?: Record<string, StoredTurnLanguageVariant>;
  orchestratorRoute?: 'interpreter' | 'civic_help';
  civicDraftId?: string;
  notes?: string;
}

export type SyncItemKind = 'complaint_submission' | 'conversation_backup';

export interface SyncQueueItem {
  id: string;
  kind: SyncItemKind;
  createdAt: string;
  status: 'pending' | 'synced_simulated' | 'failed';
  attempts: number;
  lastError?: string;
  reference?: string;
  payload: Record<string, unknown>;
}

export interface UserPreferences {
  preferredLanguage: string;
  bridgeLangA: string;
  bridgeLangB: string;
  allowCloudTranslation: boolean;
  allowCloudSpeech: boolean;
  allowCloudTts: boolean;
  allowCloudReasoning: boolean;
  bridgeOrchestratorMode: 'interpreter' | 'auto';
  simulateOffline: boolean;
  autoPlayTts: boolean;
  autoSwitchSpeaker: boolean;
  autoDetectDirection?: boolean;
  saveAudioLocally: boolean;
  sttMode: 'transcribe' | 'codemix';
  speechProvider: SpeechProviderId;
  speechLanguageMode?: CivicSpeechLanguageMode;
  preferredInputDeviceId?: string;
  ttsProvider: TtsProviderId;
  voiceProfile?: VoiceProfileId;
  voiceSpeaker?: string;
  voicePace?: number;
}

export interface CivicAudioSessionRecord {
  sessionId: string;
  draftId?: string;
  clientRequestId: string;
  createdAt: string;
  updatedAt: string;
  durableState: RecordingDurableState;
  languageMode: CivicSpeechLanguageMode;
  partialTranscript: string;
  rawTranscript: string;
  finalTranscript: string;
  detectedLanguage?: string;
  speechProviderUsed: string;
  audioBlob?: Blob;
  audioMimeType?: string;
  audioDurationSec?: number;
  audioByteSize?: number;
  batchJobId?: string;
  transcriptionError?: string;
}

export interface BoloSetuBackupPayload {
  schemaVersion: 1;
  exportedAt: string;
  conversations: Array<
    Omit<ConversationRecord, 'audioBlob' | 'ttsAudioBlob' | 'variants'> & {
      audioBase64?: string;
      ttsAudioBase64?: string;
      variants?: Record<
        string,
        Omit<StoredTurnLanguageVariant, 'ttsAudioBlob'> & {
          ttsAudioBase64?: string;
        }
      >;
    }
  >;
  complaints: CivicComplaint[];
  syncQueue: SyncQueueItem[];
}

export type BolSetuBackupPayload = BoloSetuBackupPayload;
