export type SupportedLanguageCode = 'te' | 'hi' | 'gu' | 'en';

export interface LanguageConfig {
  code: string;
  bcp47: string;
  sarvamCode: string;
  name: string;
  nativeName: string;
  ttsLang: string;
  sampleGreeting: string;
}

export interface PreservedEntity {
  type: 'number' | 'phone' | 'date_time' | 'ward_or_code' | 'proper_noun';
  value: string;
}

export type TranslationProviderId = 'local_demo' | 'sarvam' | 'none';

export interface TranslationResult {
  originalText: string;
  translatedText: string;
  sourceLanguage: string;
  targetLanguage: string;
  detectedLanguage?: string;
  provider: TranslationProviderId;
  translated: boolean;
  exactMatch?: boolean;
  preservedEntities: PreservedEntity[];
  missingEntities: PreservedEntity[];
  requiresConfirmation: boolean;
  confirmationReason?: string;
  error?: string;
  fallbackUsed?: boolean;
  note?: string;
}

export interface TranslationProviderStatus {
  id: TranslationProviderId;
  name: string;
  configured: boolean;
  availableOffline: boolean;
  mode: 'local_phrasebook' | 'cloud_api';
  model?: string;
  detail: string;
}

export type DiagnosticStatus =
  | 'Connected'
  | 'Configured but disconnected'
  | 'Missing API key'
  | 'Consent disabled'
  | 'Offline'
  | 'Failed';

export interface SpeechProviderBackendStatus {
  id: 'sarvam_saaras' | 'browser_speech' | 'manual_audio';
  name: string;
  configured: boolean;
  availableOffline: boolean;
  model?: string;
  detail: string;
}

export interface SpeechTranscriptionResult {
  transcript: string;
  languageCode: string;
  detectedLanguage: string;
  languageProbability?: number;
  provider: 'sarvam_saaras' | 'sarvam_saaras_batch' | 'sarvam_saaras_realtime' | 'browser_speech' | 'manual_audio';
  routeUsed?: 'realtime' | 'rest' | 'batch' | 'browser' | 'manual';
  model?: string;
  mode?: string;
  errorCode?: string;
  retryableWithBatch?: boolean;
  jobId?: string;
  success: boolean;
  incomplete?: boolean;
  error?: string;
}

export type CivicSpeechLanguageMode =
  | 'auto_codemix'
  | 'auto_transcribe'
  | 'te'
  | 'hi'
  | 'gu'
  | 'en';

export type RecordingDurableState =
  | 'IDLE'
  | 'REQUESTING_MICROPHONE'
  | 'RECORDING'
  | 'AUDIO_CAPTURED'
  | 'SAVED_LOCALLY'
  | 'TRANSCRIBING'
  | 'TRANSCRIPTION_FINALIZING'
  | 'TRANSCRIPT_READY'
  | 'NEEDS_REVIEW'
  | 'FAILED_RETRYABLE'
  | 'COMPLETED';

export type BatchSttJobState = 'Accepted' | 'Pending' | 'Running' | 'Completed' | 'Failed';

export interface SpeechBatchResult {
  jobId: string;
  jobState: BatchSttJobState;
  model: string;
  mode: 'transcribe' | 'codemix';
  languageCode: string;
  transcript: string;
  detectedLanguage: string;
  languageProbability?: number;
  errorCode?: string;
  error?: string;
  success: boolean;
  deduplicated?: boolean;
}

export type ProviderProbeId =
  | 'speech_realtime'
  | 'speech_rest_batch'
  | 'translation'
  | 'tts'
  | 'orchestrator';

export type ProviderProbeState =
  | 'missing_credentials'
  | 'configured_untested'
  | 'auth_failed'
  | 'network_failed'
  | 'upstream_unavailable'
  | 'consent_disabled'
  | 'offline'
  | 'last_test_passed'
  | 'last_test_failed'
  | 'ready';

export interface ProviderDiagnosticProbeResult {
  providerId: ProviderProbeId;
  state: ProviderProbeState;
  statusLabel: string;
  stateless: boolean;
  lastTestedAt: string;
  latencyMs?: number;
  model?: string;
  sampleExecuted?: boolean;
  paidApiCallDisclosed?: boolean;
  sampleOutput?: string;
  message: string;
  remediation: string;
}

export type ComplaintCategory =
  | 'water_leakage'
  | 'broken_streetlight'
  | 'road_pothole'
  | 'garbage_collection'
  | 'drainage_blockage'
  | 'other';

export type ComplaintPriority = 'low' | 'normal' | 'high' | 'urgent';

export type ComplaintStatus =
  | 'draft'
  | 'pending_sync'
  | 'confirmed_local'
  | 'synced_simulated'
  | 'sync_failed';

export type ComplaintLifecycleStatus =
  | 'draft'
  | 'ready_to_submit'
  | 'portal_opened'
  | 'submitted_user_confirmed'
  | 'acknowledgement_recorded'
  | 'under_review'
  | 'resolved'
  | 'reopened';

export type RoadOwnership =
  | 'unknown'
  | 'municipal_street'
  | 'municipality_town_road'
  | 'rural_panchayat_road'
  | 'state_highway_rnb'
  | 'national_highway_nhai';

export type AuthorityType =
  | 'municipal_corporation'
  | 'municipality'
  | 'gram_panchayat'
  | 'district_panchayat'
  | 'state_rnb'
  | 'nhai'
  | 'escalation_swagat';

export interface CivicAuthorityInfo {
  id: string;
  name: string;
  shortName: string;
  type: AuthorityType;
  typeLabel: string;
  jurisdictionScope: string;
  officialPortalUrl?: string;
  officialDirectoryUrl?: string;
  statusTrackingUrl?: string;
  officialEmail?: string;
  whatsappNumber?: string;
  helplineNumber?: string;
  mobileAppUrl?: string;
  mobileAppName?: string;
  portalRequiredFields: string[];
  maxPhotos?: number;
  portalAssignmentNote?: string;
  officialSourceNote: string;
  isEscalationOnly?: boolean;
  verifiedSource: boolean;
}

export interface AuthorityResolution {
  primaryAuthority: CivicAuthorityInfo | null;
  candidateAuthorities: CivicAuthorityInfo[];
  escalationOption: CivicAuthorityInfo;
  confidence: 'high' | 'medium' | 'ambiguous' | 'unresolved';
  needsConfirmation: boolean;
  reasons: string[];
  ambiguityQuestion?: string;
  warnings: string[];
  confirmedByUser?: boolean;
  selectedAuthorityId?: string;
}

export interface GpsCoordinates {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  capturedAt: string;
}

export interface CivicPhoto {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  base64Data: string;
  caption?: string;
  width?: number;
  height?: number;
  addedAt: string;
}

export interface ReporterContact {
  name?: string;
  phone?: string;
  email?: string;
}

export interface TrackingEvent {
  status: ComplaintLifecycleStatus;
  timestamp: string;
  note?: string;
}

export interface CivicComplaint {
  complaint_id: string;
  category: ComplaintCategory;
  description: string;
  source_language: string;
  translated_description: string;
  official_language_description?: string;
  official_language_code?: string;
  location: string;
  landmark: string;
  street?: string;
  area?: string;
  ward?: string;
  city?: string;
  taluka?: string;
  district?: string;
  state?: string;
  pincode?: string;
  gps?: GpsCoordinates;
  map_url?: string;
  incident_datetime?: string;
  road_ownership?: RoadOwnership;
  safety_implications?: string;
  safety_confirmed_by_user?: boolean;
  evidence_notes?: string;
  photos?: CivicPhoto[];
  recording_session_id?: string;
  durable_state?: RecordingDurableState;
  partial_transcript?: string;
  raw_transcript?: string;
  speech_language_mode?: CivicSpeechLanguageMode;
  speech_provider_used?: string;
  audio_duration_sec?: number;
  audio_mime_type?: string;
  audio_byte_size?: number;
  batch_job_id?: string;
  transcription_error?: string;
  contact?: ReporterContact;
  authority_resolution?: AuthorityResolution;
  priority: ComplaintPriority;
  status: ComplaintStatus;
  lifecycle_status?: ComplaintLifecycleStatus;
  official_acknowledgement_number?: string;
  official_acknowledgement_date?: string;
  portal_opened_at?: string;
  user_confirmed_submitted_at?: string;
  tracking_history?: TrackingEvent[];
  confirmed_by_user: boolean;
  created_at?: string;
  updated_at?: string;
  simulated_reference?: string;
}

export interface ComplaintAnalysisResult {
  complaint: CivicComplaint;
  missing_fields: string[];
  follow_up_questions: string[];
  extracted_entities: PreservedEntity[];
  simulated: boolean;
  notice: string;
}

export type AgentIntent =
  | 'create_complaint'
  | 'check_complaint_status'
  | 'list_complaints'
  | 'update_complaint'
  | 'general_help';

export interface VoiceAgentEnvelope {
  request_id: string;
  sender: 'human_voice_interface';
  recipient: 'civic_service_agent';
  intent: AgentIntent;
  language: string;
  payload: Record<string, unknown>;
  requires_confirmation: boolean;
}

export interface VoiceAgentResponse {
  request_id: string;
  sender: 'civic_service_agent';
  recipient: 'human_voice_interface';
  intent: AgentIntent;
  language: string;
  status: 'ok' | 'needs_info' | 'not_found' | 'error';
  message: string;
  localized_message: string;
  data: Record<string, unknown>;
  requires_confirmation: boolean;
  simulated: true;
  simulation_notice: string;
}

export interface PublicAppConfig {
  appName: string;
  tagline: string;
  subtitle: string;
  version: string;
  languages: LanguageConfig[];
  realtimeSpeechEndpoint?: string;
  providers: {
    localDemo: TranslationProviderStatus;
    sarvam: TranslationProviderStatus;
    sarvamSpeech: SpeechProviderBackendStatus;
    sarvamTts?: TtsProviderBackendStatus;
    sarvamChat?: SarvamChatBackendStatus;
  };
  privacy: {
    audioStoredLocallyByDefault: boolean;
    cloudTranslationRequiresConsent: boolean;
    cloudSpeechRequiresConsent: boolean;
  };
}

export type VoiceProfileId = 'reference_v3' | 'sarvam_v4_flash';

export interface TtsProviderBackendStatus {
  id: 'sarvam_bulbul';
  name: string;
  configured: boolean;
  availableOffline: boolean;
  model: string;
  speakers: Record<string, string>;
  referenceSpeakers?: Record<string, string>;
  defaultPace?: number;
  detail: string;
}

export interface TtsSynthesisResult {
  provider: 'sarvam_bulbul' | 'browser_tts' | 'unavailable';
  model?: string;
  voiceProfile?: VoiceProfileId;
  speaker?: string;
  pace?: number;
  languageCode: string;
  audioBase64?: string;
  mimeType?: string;
  requestId?: string;
  success: boolean;
  error?: string;
}

export type RealtimeSttClientMessage =
  | {
      type: 'start';
      languageCode: string;
      mode?: 'transcribe' | 'codemix';
      streamType?: 'fast' | 'balanced';
      sampleRate?: 16000;
      encoding?: 'linear16';
      endpointing?: 'vad' | 'manual';
      allowCloud: boolean;
    }
  | {
      type: 'audio';
      audioBase64: string;
      seq?: number;
    }
  | { type: 'flush' }
  | { type: 'speech_start' }
  | { type: 'speech_end' }
  | { type: 'stop' };

export type RealtimeSttServerMessage =
  | {
      type: 'session.ready';
      provider: 'sarvam_saaras_realtime';
      model: string;
      mode: 'transcribe' | 'codemix';
      languageCode: string;
      streamType: 'fast' | 'balanced';
    }
  | { type: 'vad.speech_start' }
  | { type: 'vad.speech_end' }
  | {
      type: 'transcript.partial';
      transcript: string;
      detectedLanguage?: string;
    }
  | {
      type: 'transcript.final';
      transcript: string;
      detectedLanguage?: string;
      languageProbability?: number;
    }
  | {
      type: 'error';
      code: string;
      message: string;
      recoverable: boolean;
    }
  | {
      type: 'session.closed';
      reason?: string;
    };

export type TurnStatus =
  | 'listening'
  | 'transcribing'
  | 'translating'
  | 'speaking'
  | 'finalized'
  | 'failed';

export interface TurnLanguageVariant {
  language: string;
  translatedText: string;
  provider: TranslationProviderId;
  isOriginalLanguage?: boolean;
  preservedEntities: PreservedEntity[];
  missingEntities: PreservedEntity[];
  requiresConfirmation: boolean;
  ttsSpeaker?: string;
  ttsModel?: string;
  ttsProvider?: string;
  generatedAt: string;
  note?: string;
}

export interface VoiceBridgeTurn {
  id: string;
  speaker: 'A' | 'B';
  sourceLanguage: string;
  targetLanguage: string;
  originalText: string;
  translatedText: string;
  detectedLanguage?: string;
  languageProbability?: number;
  isCodeMixed?: boolean;
  transcriptionProvider: string;
  translationProvider: string;
  ttsProvider: string;
  ttsSpeaker?: string;
  ttsModel?: string;
  timestamp: number;
  status: TurnStatus;
  error?: string;
  orchestratorRoute?: 'interpreter' | 'civic_help';
  civicSummary?: string;
}

export interface SarvamChatBackendStatus {
  id: 'sarvam_chat';
  name: string;
  configured: boolean;
  availableOffline: boolean;
  model: string;
  detail: string;
}

export type OrchestratorCapability = 'interpreter' | 'civic_help';

export interface OrchestrationRequest {
  text: string;
  sourceLanguage: string;
  targetLanguage: string;
  speaker?: 'A' | 'B';
  mode?: 'auto' | 'interpreter' | 'civic_help';
  allowCloudTranslation?: boolean;
  allowCloudReasoning?: boolean;
  localComplaints?: CivicComplaint[];
}

export interface OrchestrationResult {
  capability: OrchestratorCapability;
  reasoningProvider: 'sarvam-105b-conversations' | 'deterministic_router';
  intent: AgentIntent | 'human_interpretation';
  translation: TranslationResult;
  civicAnalysis?: ComplaintAnalysisResult;
  assistantReplyOriginal?: string;
  assistantReplyTranslated?: string;
  assistantTargetLanguage?: string;
  simulated: boolean;
  notice?: string;
}
