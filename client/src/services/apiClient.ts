import { resolveCivicAuthority } from '@shared/authorityResolver.js';
import { LocalDemoTranslationProvider } from '@shared/localTranslation.js';
import { extractFactualEntities } from '@shared/entities.js';
import { detectLanguageByScript, normalizeLanguageCode } from '@shared/languages.js';
import {
  isDurationEligibleForSyncRest,
  MAX_SYNC_REST_DURATION_SEC,
  selectPostCaptureSpeechRoute,
} from '@shared/speechPolicy.js';
import type {
  AuthorityResolution,
  CivicComplaint,
  ComplaintAnalysisResult,
  ComplaintCategory,
  GpsCoordinates,
  OrchestrationResult,
  ProviderDiagnosticProbeResult,
  ProviderProbeId,
  PublicAppConfig,
  RoadOwnership,
  SpeechBatchResult,
  SpeechTranscriptionResult,
  TranslationResult,
  TtsSynthesisResult,
  VoiceAgentEnvelope,
  VoiceAgentResponse,
  VoiceProfileId,
} from '@shared/types.js';
import type { SyncQueueItem } from '../types/storage.ts';

export interface HealthResponse {
  status: string;
  app: string;
  tagline?: string;
  version: string;
  timestamp: string;
  providers: {
    local_demo_translation: {
      configured: boolean;
      detail: string;
    };
    sarvam_translation: {
      configured: boolean;
      detail: string;
    };
    sarvam_speech?: {
      configured: boolean;
      model?: string;
      detail: string;
    };
    sarvam_tts?: {
      configured: boolean;
      model?: string;
      detail: string;
    };
    sarvam_chat?: {
      configured: boolean;
      model?: string;
      detail: string;
    };
    civic_complaint_agent: {
      configured: boolean;
      simulated: boolean;
    };
  };
  availability: {
    api: boolean;
    localTranslation: boolean;
    cloudTranslation: boolean;
    cloudSpeech?: boolean;
    realtimeSpeech?: boolean;
    cloudTts?: boolean;
    cloudReasoning?: boolean;
    civicAgent: boolean;
  };
}

export interface SyncBatchResponse {
  processed: number;
  simulated: boolean;
  results: Array<{
    id: string;
    ok: boolean;
    simulated?: boolean;
    reference?: string;
    syncedAt?: string;
    note?: string;
    error?: string;
  }>;
}

const localDemoProvider = new LocalDemoTranslationProvider();

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch('/api/health', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Health check failed with HTTP ${res.status}`);
  }
  return (await res.json()) as HealthResponse;
}

export async function fetchPublicConfig(): Promise<PublicAppConfig> {
  const res = await fetch('/api/config', { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Config fetch failed with HTTP ${res.status}`);
  }
  return (await res.json()) as PublicAppConfig;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export async function transcribeAudioWithSarvam(params: {
  blob: Blob;
  mimeType: string;
  languageCode: string;
  allowCloud: boolean;
  isOffline: boolean;
  mode?: 'transcribe' | 'codemix';
  durationSec?: number;
}): Promise<SpeechTranscriptionResult> {
  if (params.isOffline) {
    return {
      transcript: '',
      languageCode: params.languageCode,
      detectedLanguage: 'unknown',
      provider: 'sarvam_saaras',
      routeUsed: 'rest',
      errorCode: 'OFFLINE',
      success: false,
      error: 'Cannot reach Sarvam speech recognition while offline. Audio is saved locally.',
    };
  }
  if (!params.allowCloud) {
    return {
      transcript: '',
      languageCode: params.languageCode,
      detectedLanguage: 'unknown',
      provider: 'sarvam_saaras',
      routeUsed: 'rest',
      errorCode: 'CLOUD_CONSENT_REQUIRED',
      success: false,
      error: 'Cloud speech recognition permission is off in Settings.',
    };
  }
  if (params.blob.size === 0) {
    return {
      transcript: '',
      languageCode: params.languageCode,
      detectedLanguage: 'unknown',
      provider: 'sarvam_saaras',
      routeUsed: 'rest',
      errorCode: 'EMPTY_AUDIO',
      success: false,
      error: 'Cannot transcribe an empty 0-byte audio recording.',
    };
  }
  // Client-side duration firewall: NEVER send >30s recordings to synchronous REST
  if (!isDurationEligibleForSyncRest(params.durationSec)) {
    return {
      transcript: '',
      languageCode: params.languageCode,
      detectedLanguage: 'unknown',
      provider: 'sarvam_saaras',
      routeUsed: 'rest',
      errorCode: 'DURATION_EXCEEDS_REST_LIMIT',
      retryableWithBatch: true,
      success: false,
      error: `Recording duration (${Math.round(params.durationSec ?? 0)}s) exceeds the ${MAX_SYNC_REST_DURATION_SEC}s REST limit. Routing to Sarvam Batch STT.`,
    };
  }

  try {
    const audioBase64 = await blobToBase64(params.blob);
    const res = await fetch('/api/speech/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audioBase64,
        mimeType: params.mimeType,
        languageCode: params.languageCode,
        mode: params.mode ?? 'transcribe',
        durationSec: params.durationSec,
        allowCloud: true,
      }),
    });

    const data = (await res.json().catch(() => ({}))) as Partial<SpeechTranscriptionResult>;
    if (!res.ok) {
      return {
        transcript: '',
        languageCode: params.languageCode,
        detectedLanguage: 'unknown',
        provider: 'sarvam_saaras',
        routeUsed: 'rest',
        errorCode: data.errorCode,
        retryableWithBatch: data.retryableWithBatch,
        success: false,
        error: data.error ?? `Speech transcription request failed (HTTP ${res.status})`,
      };
    }

    return data as SpeechTranscriptionResult;
  } catch (err) {
    return {
      transcript: '',
      languageCode: params.languageCode,
      detectedLanguage: 'unknown',
      provider: 'sarvam_saaras',
      routeUsed: 'rest',
      errorCode: 'NETWORK_ERROR',
      success: false,
      error: err instanceof Error ? err.message : 'Network error during speech transcription.',
    };
  }
}

export async function submitSpeechBatchWithSarvam(params: {
  blob: Blob;
  mimeType: string;
  languageCode: string;
  allowCloud: boolean;
  isOffline: boolean;
  mode?: 'transcribe' | 'codemix';
  clientRequestId?: string;
  waitMs?: number;
}): Promise<SpeechBatchResult> {
  if (params.isOffline) {
    return {
      jobId: '',
      jobState: 'Failed',
      model: 'saaras:v4',
      mode: params.mode === 'codemix' ? 'codemix' : 'transcribe',
      languageCode: params.languageCode,
      transcript: '',
      detectedLanguage: 'unknown',
      errorCode: 'OFFLINE',
      error: 'Network offline: recording is safely saved locally in IndexedDB for retry when online.',
      success: false,
    };
  }
  if (!params.allowCloud) {
    return {
      jobId: '',
      jobState: 'Failed',
      model: 'saaras:v4',
      mode: params.mode === 'codemix' ? 'codemix' : 'transcribe',
      languageCode: params.languageCode,
      transcript: '',
      detectedLanguage: 'unknown',
      errorCode: 'CLOUD_CONSENT_REQUIRED',
      error: 'Cloud speech recognition permission is off in Settings.',
      success: false,
    };
  }
  if (params.blob.size === 0) {
    return {
      jobId: '',
      jobState: 'Failed',
      model: 'saaras:v4',
      mode: params.mode === 'codemix' ? 'codemix' : 'transcribe',
      languageCode: params.languageCode,
      transcript: '',
      detectedLanguage: 'unknown',
      errorCode: 'EMPTY_AUDIO',
      error: 'Cannot transcribe an empty 0-byte audio recording.',
      success: false,
    };
  }

  try {
    const audioBase64 = await blobToBase64(params.blob);
    const res = await fetch('/api/speech/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audioBase64,
        mimeType: params.mimeType,
        languageCode: params.languageCode,
        mode: params.mode ?? 'codemix',
        clientRequestId: params.clientRequestId,
        waitMs: params.waitMs ?? 9000,
        allowCloud: true,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as Partial<SpeechBatchResult>;
    if (!res.ok) {
      return {
        jobId: '',
        jobState: 'Failed',
        model: 'saaras:v4',
        mode: params.mode === 'codemix' ? 'codemix' : 'transcribe',
        languageCode: params.languageCode,
        transcript: '',
        detectedLanguage: 'unknown',
        errorCode: data.errorCode ?? `HTTP_${res.status}`,
        error: data.error ?? `Sarvam Batch STT request failed (HTTP ${res.status}).`,
        success: false,
      };
    }
    return data as SpeechBatchResult;
  } catch (err) {
    return {
      jobId: '',
      jobState: 'Failed',
      model: 'saaras:v4',
      mode: params.mode === 'codemix' ? 'codemix' : 'transcribe',
      languageCode: params.languageCode,
      transcript: '',
      detectedLanguage: 'unknown',
      errorCode: 'NETWORK_ERROR',
      error: err instanceof Error ? err.message : 'Network error submitting Batch STT job.',
      success: false,
    };
  }
}

export async function pollSpeechBatchStatus(params: {
  jobId: string;
  allowCloud: boolean;
  isOffline: boolean;
}): Promise<SpeechBatchResult> {
  if (params.isOffline) {
    return {
      jobId: params.jobId,
      jobState: 'Pending',
      model: 'saaras:v4',
      mode: 'codemix',
      languageCode: 'unknown',
      transcript: '',
      detectedLanguage: 'unknown',
      errorCode: 'OFFLINE',
      error: 'Offline while waiting for Batch job status. Saved jobId will resume when online.',
      success: false,
    };
  }
  if (!params.allowCloud) {
    return {
      jobId: params.jobId,
      jobState: 'Failed',
      model: 'saaras:v4',
      mode: 'codemix',
      languageCode: 'unknown',
      transcript: '',
      detectedLanguage: 'unknown',
      errorCode: 'CLOUD_CONSENT_REQUIRED',
      error: 'Cloud speech consent is disabled.',
      success: false,
    };
  }
  try {
    const res = await fetch(
      `/api/speech/batch/${encodeURIComponent(params.jobId)}?allowCloud=true`,
      { cache: 'no-store' }
    );
    const data = (await res.json().catch(() => ({}))) as Partial<SpeechBatchResult>;
    if (!res.ok) {
      return {
        jobId: params.jobId,
        jobState: 'Failed',
        model: 'saaras:v4',
        mode: 'codemix',
        languageCode: 'unknown',
        transcript: '',
        detectedLanguage: 'unknown',
        errorCode: `HTTP_${res.status}`,
        error: data.error ?? `Batch job status request failed (HTTP ${res.status}).`,
        success: false,
      };
    }
    return data as SpeechBatchResult;
  } catch (err) {
    return {
      jobId: params.jobId,
      jobState: 'Pending',
      model: 'saaras:v4',
      mode: 'codemix',
      languageCode: 'unknown',
      transcript: '',
      detectedLanguage: 'unknown',
      errorCode: 'NETWORK_ERROR',
      error: err instanceof Error ? err.message : 'Network error polling Batch STT job.',
      success: false,
    };
  }
}

/**
 * Duration-aware transcription router for post-recording / saved audio:
 * - <= 30s -> synchronous REST (/api/speech/transcribe) unless preferBatch=true
 * - > 30s -> asynchronous Batch (/api/speech/batch + status polling), never REST.
 */
export async function transcribeSavedAudioDurationAware(params: {
  blob: Blob;
  mimeType: string;
  durationSec?: number;
  languageCode: string;
  mode?: 'transcribe' | 'codemix';
  allowCloud: boolean;
  isOffline: boolean;
  preferBatch?: boolean;
  clientRequestId?: string;
  onBatchJobCreated?: (jobId: string, state: string) => void;
}): Promise<SpeechTranscriptionResult> {
  const route = selectPostCaptureSpeechRoute({
    durationSec: params.durationSec,
    preferBatch: params.preferBatch,
  });

  if (route === 'rest') {
    const restRes = await transcribeAudioWithSarvam({
      blob: params.blob,
      mimeType: params.mimeType,
      languageCode: params.languageCode,
      mode: params.mode,
      allowCloud: params.allowCloud,
      isOffline: params.isOffline,
      durationSec: params.durationSec,
    });
    if (!restRes.retryableWithBatch) {
      return restRes;
    }
    // Automatic upgrade to Batch if REST reported >30s duration limit (e.g., unknown duration header)
  }

  let batchRes = await submitSpeechBatchWithSarvam({
    blob: params.blob,
    mimeType: params.mimeType,
    languageCode: params.languageCode,
    mode: params.mode ?? 'codemix',
    allowCloud: params.allowCloud,
    isOffline: params.isOffline,
    clientRequestId: params.clientRequestId,
    waitMs: 9000,
  });

  if (batchRes.jobId) {
    params.onBatchJobCreated?.(batchRes.jobId, batchRes.jobState);
  }

  const pollDeadline = Date.now() + 75000;
  while (
    batchRes.success &&
    batchRes.jobId &&
    batchRes.jobState !== 'Completed' &&
    batchRes.jobState !== 'Failed' &&
    Date.now() < pollDeadline
  ) {
    await new Promise((r) => setTimeout(r, 2000));
    batchRes = await pollSpeechBatchStatus({
      jobId: batchRes.jobId,
      allowCloud: params.allowCloud,
      isOffline: params.isOffline,
    });
    params.onBatchJobCreated?.(batchRes.jobId, batchRes.jobState);
  }

  if (batchRes.success && batchRes.jobState === 'Completed' && batchRes.transcript) {
    return {
      transcript: batchRes.transcript,
      languageCode: batchRes.languageCode,
      detectedLanguage: batchRes.detectedLanguage,
      languageProbability: batchRes.languageProbability,
      provider: 'sarvam_saaras_batch',
      routeUsed: 'batch',
      model: batchRes.model,
      mode: batchRes.mode,
      jobId: batchRes.jobId,
      success: true,
    };
  }

  if (batchRes.success && batchRes.jobState !== 'Completed' && batchRes.jobState !== 'Failed') {
    return {
      transcript: '',
      languageCode: batchRes.languageCode,
      detectedLanguage: 'unknown',
      provider: 'sarvam_saaras_batch',
      routeUsed: 'batch',
      model: batchRes.model,
      mode: batchRes.mode,
      jobId: batchRes.jobId,
      incomplete: true,
      errorCode: 'BATCH_STILL_PROCESSING',
      success: false,
      error: `Batch transcription job ${batchRes.jobId} is still ${batchRes.jobState}. Saved draft will resume checking automatically.`,
    };
  }

  return {
    transcript: '',
    languageCode: batchRes.languageCode,
    detectedLanguage: 'unknown',
    provider: 'sarvam_saaras_batch',
    routeUsed: 'batch',
    model: batchRes.model,
    mode: batchRes.mode,
    jobId: batchRes.jobId || undefined,
    errorCode: batchRes.errorCode,
    success: false,
    error: batchRes.error ?? 'Batch transcription failed. Your audio remains safely saved locally.',
  };
}

export async function runBackendDiagnosticProbe(params: {
  provider: ProviderProbeId;
  allowCloud?: boolean;
  runSample?: boolean;
  languageCode?: string;
  voiceProfile?: VoiceProfileId;
  speaker?: string;
  pace?: number;
  isOffline?: boolean;
}): Promise<ProviderDiagnosticProbeResult & { audioBase64?: string; mimeType?: string }> {
  const now = new Date().toISOString();
  if (params.isOffline) {
    return {
      providerId: params.provider,
      state: 'offline',
      statusLabel: 'Offline',
      stateless: params.provider !== 'speech_realtime',
      lastTestedAt: now,
      message: 'Browser/app is currently offline (or Simulated Offline Mode is enabled).',
      remediation: 'Reconnect to the internet or turn off Offline Test mode, then click Retry.',
    };
  }
  try {
    const res = await fetch('/api/diagnostics/probe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: params.provider,
        allowCloud: params.allowCloud,
        runSample: params.runSample,
        languageCode: params.languageCode,
        voiceProfile: params.voiceProfile,
        speaker: params.speaker,
        pace: params.pace,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as Partial<
      ProviderDiagnosticProbeResult & { error?: string }
    >;
    if (!res.ok) {
      return {
        providerId: params.provider,
        state: 'upstream_unavailable',
        statusLabel: `HTTP ${res.status}`,
        stateless: params.provider !== 'speech_realtime',
        lastTestedAt: now,
        message: data.error ?? `Diagnostic probe endpoint returned HTTP ${res.status}.`,
        remediation: 'Verify backend server is running and retry.',
      };
    }
    return data as ProviderDiagnosticProbeResult & { audioBase64?: string; mimeType?: string };
  } catch (err) {
    return {
      providerId: params.provider,
      state: 'network_failed',
      statusLabel: 'Network failure',
      stateless: params.provider !== 'speech_realtime',
      lastTestedAt: now,
      message: err instanceof Error ? err.message : 'Unable to reach backend /api/diagnostics/probe.',
      remediation: 'Confirm the BoloSetu backend server is running on port 3000 and retry.',
    };
  }
}

export async function synthesizeSpeechWithSarvam(params: {
  text: string;
  targetLanguage: string;
  allowCloud: boolean;
  isOffline: boolean;
  voiceProfile?: VoiceProfileId;
  model?: 'bulbul:v3' | 'bulbul:v4-flash';
  speaker?: string;
  pace?: number;
}): Promise<TtsSynthesisResult> {
  if (params.isOffline) {
    return {
      provider: 'sarvam_bulbul',
      languageCode: params.targetLanguage,
      success: false,
      error: 'Cannot reach Sarvam Bulbul TTS while offline.',
    };
  }
  if (!params.allowCloud) {
    return {
      provider: 'sarvam_bulbul',
      languageCode: params.targetLanguage,
      success: false,
      error: 'Cloud text-to-speech permission is off in Settings.',
    };
  }
  if (!params.text.trim()) {
    return {
      provider: 'sarvam_bulbul',
      languageCode: params.targetLanguage,
      success: false,
      error: 'Cannot synthesize empty text.',
    };
  }

  try {
    const res = await fetch('/api/tts/speak', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: params.text,
        targetLanguage: params.targetLanguage,
        voiceProfile: params.voiceProfile,
        model: params.model,
        speaker: params.speaker,
        pace: params.pace,
        allowCloud: true,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as Partial<TtsSynthesisResult>;
    if (!res.ok) {
      return {
        provider: 'sarvam_bulbul',
        languageCode: params.targetLanguage,
        success: false,
        error: data.error ?? `Sarvam TTS request failed (HTTP ${res.status})`,
      };
    }
    return data as TtsSynthesisResult;
  } catch (err) {
    return {
      provider: 'sarvam_bulbul',
      languageCode: params.targetLanguage,
      success: false,
      error: err instanceof Error ? err.message : 'Network error during TTS request.',
    };
  }
}

export async function translateText(params: {
  text: string;
  sourceLanguage: string;
  targetLanguage: string;
  allowCloud: boolean;
  isOffline: boolean;
}): Promise<TranslationResult> {
  if (params.isOffline) {
    const result = await localDemoProvider.translate(
      params.text,
      params.sourceLanguage,
      params.targetLanguage
    );
    return {
      ...result,
      note: result.translated
        ? `${result.note ?? ''} (Executed locally offline)`
        : 'Offline mode active: only verified local phrasebook translations are available.',
    };
  }

  try {
    const res = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: params.text,
        sourceLanguage: params.sourceLanguage,
        targetLanguage: params.targetLanguage,
        allowCloud: params.allowCloud,
      }),
    });

    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error ?? `HTTP ${res.status}`);
    }

    return (await res.json()) as TranslationResult;
  } catch (err) {
    // If network call fails unexpectedly, gracefully try local verified phrasebook
    const fallback = await localDemoProvider.translate(
      params.text,
      params.sourceLanguage,
      params.targetLanguage
    );
    const reason = err instanceof Error ? err.message : 'Server unreachable';
    if (fallback.translated) {
      return {
        ...fallback,
        fallbackUsed: true,
        note: `${fallback.note ?? ''} (Used browser-local phrasebook after server error: ${reason})`,
      };
    }
    return {
      ...fallback,
      fallbackUsed: true,
      error: `Translation request failed (${reason}). Original text preserved.`,
    };
  }
}

function classifyOfflineComplaint(text: string): ComplaintCategory {
  const lower = text.toLowerCase();
  if (/water|pipe|leak|నీటి|పైపు|లీక్|पानी|पाइप|लीक|પાણી|પાઇપ|લીક/.test(lower)) {
    return 'water_leakage';
  }
  if (/streetlight|light|lamp|దీపం|లైట్|स्ट्रीट|बत्ती|લાઇટ|દીવો/.test(lower)) {
    return 'broken_streetlight';
  }
  if (/pothole|road|గుంత|రోడ్డు|गड्ढा|सड़क|ખાડો|રસ્તા/.test(lower)) {
    return 'road_pothole';
  }
  if (/garbage|waste|trash|చెత్త|कचरा|કચરો/.test(lower)) {
    return 'garbage_collection';
  }
  if (/drain|sewer|gutter|కాలువ|नाली|ગટર/.test(lower)) {
    return 'drainage_blockage';
  }
  return 'other';
}

export async function analyzeComplaintOfflineAware(params: {
  transcript: string;
  language: string;
  location?: string;
  landmark?: string;
  street?: string;
  area?: string;
  ward?: string;
  city?: string;
  taluka?: string;
  pincode?: string;
  gps?: GpsCoordinates;
  roadOwnership?: RoadOwnership;
  isOffline: boolean;
}): Promise<ComplaintAnalysisResult> {
  if (!params.isOffline) {
    try {
      const res = await fetch('/api/agent/complaint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript: params.transcript,
          language: params.language,
          location: params.location,
          landmark: params.landmark,
          street: params.street,
          area: params.area,
          ward: params.ward,
          city: params.city,
          taluka: params.taluka,
          pincode: params.pincode,
          gps: params.gps,
          roadOwnership: params.roadOwnership,
        }),
      });
      if (res.ok) {
        return (await res.json()) as ComplaintAnalysisResult;
      }
    } catch {
      // fall through to local offline analyzer
    }
  }

  const raw = params.transcript.trim();
  const detected = detectLanguageByScript(raw);
  const srcLang =
    params.language && params.language !== 'auto'
      ? normalizeLanguageCode(params.language)
      : detected === 'unknown'
        ? 'en'
        : detected;
  const localEn = await localDemoProvider.translate(raw, srcLang, 'en');
  const translatedDesc = localEn.translated ? localEn.translatedText : srcLang === 'en' ? raw : '';
  const corpus = `${raw} ${translatedDesc}`;
  const location = params.location?.trim() ?? '';
  const landmark = params.landmark?.trim() ?? '';
  const pinMatch = (params.pincode ?? raw).match(/\b([1-9]\d{5})\b/);
  const resolvedPin = params.pincode?.trim() || pinMatch?.[1] || undefined;
  const resolvedCategory = classifyOfflineComplaint(corpus);
  const authorityResolution = resolveCivicAuthority({
    description: corpus,
    street: params.street ?? location,
    landmark,
    area: params.area ?? location,
    ward: params.ward,
    city: params.city,
    taluka: params.taluka,
    pincode: resolvedPin,
    gps: params.gps,
    roadOwnership: params.roadOwnership,
    category: resolvedCategory,
  });

  const missing: string[] = [];
  const questions: string[] = [];
  if (!location) {
    missing.push('location');
    questions.push('Which ward, street, or locality is this issue located in?');
  }
  if (!landmark) {
    missing.push('landmark');
    questions.push('Please share a nearby landmark.');
  }

  return {
    complaint: {
      complaint_id: `BS-OFF-${Date.now().toString().slice(-5)}`,
      category: resolvedCategory,
      description: raw,
      source_language: srcLang,
      translated_description: translatedDesc,
      location,
      landmark,
      street: params.street,
      area: params.area,
      ward: params.ward,
      city: params.city,
      taluka: params.taluka,
      pincode: resolvedPin,
      gps: params.gps,
      road_ownership: params.roadOwnership,
      authority_resolution: authorityResolution,
      priority: /burst|flood|overflow|emergency|పొంగి|बह रहा/.test(corpus.toLowerCase())
        ? 'high'
        : 'normal',
      status: 'draft',
      lifecycle_status: 'draft',
      confirmed_by_user: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    missing_fields: missing,
    follow_up_questions: questions,
    extracted_entities: extractFactualEntities(corpus),
    simulated: true,
    notice:
      'Generated locally in offline mode using deterministic browser rules. Will remain saved locally until you approve sync.',
  };
}

export async function resolveAuthorityOfflineAware(params: {
  description?: string;
  street?: string;
  landmark?: string;
  area?: string;
  ward?: string;
  city?: string;
  taluka?: string;
  pincode?: string;
  gps?: GpsCoordinates | null;
  roadOwnership?: RoadOwnership;
  category?: ComplaintCategory;
  manualSelectedAuthorityId?: string;
  isOffline?: boolean;
}): Promise<AuthorityResolution> {
  if (!params.isOffline) {
    try {
      const res = await fetch('/api/civic/resolve-authority', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      if (res.ok) {
        const data = (await res.json()) as { resolution?: AuthorityResolution };
        if (data.resolution) return data.resolution;
      }
    } catch {
      // fall through to local shared resolver
    }
  }
  return resolveCivicAuthority(params);
}

export async function sendAgentEnvelope(
  envelope: VoiceAgentEnvelope,
  isOffline: boolean
): Promise<VoiceAgentResponse> {
  if (isOffline) {
    return {
      request_id: envelope.request_id,
      sender: 'civic_service_agent',
      recipient: 'human_voice_interface',
      intent: envelope.intent,
      language: envelope.language,
      status: 'ok',
      message:
        'Offline mode: agent envelope recorded locally. Connect to the server to query simulated civic status records.',
      localized_message:
        'Offline mode: request captured locally. Reconnect and confirm to query simulated civic status.',
      data: { offline_queued: true },
      requires_confirmation: envelope.requires_confirmation,
      simulated: true,
      simulation_notice:
        'OFFLINE LOCAL SIMULATION: Remote agent unavailable while offline.',
    };
  }

  const res = await fetch('/api/agent/envelope', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(envelope),
  });
  if (!res.ok) {
    throw new Error(`Agent envelope request failed (HTTP ${res.status})`);
  }
  return (await res.json()) as VoiceAgentResponse;
}

export async function syncQueueBatch(items: SyncQueueItem[]): Promise<SyncBatchResponse> {
  const res = await fetch('/api/sync/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items }),
  });
  if (!res.ok) {
    throw new Error(`Sync failed with HTTP ${res.status}`);
  }
  return (await res.json()) as SyncBatchResponse;
}

const OFFLINE_CIVIC_TRIGGER =
  /\b(water|pipe|leak|leakage|streetlight|street light|lamp|pothole|road|garbage|trash|waste|drain|drainage|sewer|gutter|complaint|status|ticket|ward|municipal|corporation)\b|(నీటి|నీరు|పైపు|లీక్|దీపం|గుంత|చెత్త|కాలువ|ఫిర్యాదు|पानी|पाइप|लीक|बत्ती|गड्ढा|कचरा|नाली|शिकायत|પાણી|પાઇપ|લીક|લાઇટ|ખાડો|કચરો|ગટર|ફરિયાદ)/i;

export async function orchestrateConversation(params: {
  text: string;
  sourceLanguage: string;
  targetLanguage: string;
  mode?: 'auto' | 'interpreter' | 'civic_help';
  allowCloudTranslation: boolean;
  allowCloudReasoning: boolean;
  isOffline: boolean;
  localComplaints?: CivicComplaint[];
}): Promise<OrchestrationResult> {
  const mode = params.mode ?? 'auto';

  if (!params.isOffline) {
    try {
      const res = await fetch('/api/orchestrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: params.text,
          sourceLanguage: params.sourceLanguage,
          targetLanguage: params.targetLanguage,
          mode,
          allowCloudTranslation: params.allowCloudTranslation,
          allowCloudReasoning: params.allowCloudReasoning,
          localComplaints: params.localComplaints,
        }),
      });
      if (res.ok) {
        return (await res.json()) as OrchestrationResult;
      }
    } catch {
      // Fall through cleanly to offline/local orchestration
    }
  }

  const translation = await translateText({
    text: params.text,
    sourceLanguage: params.sourceLanguage,
    targetLanguage: params.targetLanguage,
    allowCloud: false,
    isOffline: true,
  });

  const isCivic =
    mode === 'civic_help' ||
    (mode === 'auto' &&
      (OFFLINE_CIVIC_TRIGGER.test(params.text) ||
        OFFLINE_CIVIC_TRIGGER.test(translation.translatedText)));

  if (!isCivic) {
    return {
      capability: 'interpreter',
      reasoningProvider: 'deterministic_router',
      intent: 'human_interpretation',
      translation,
      simulated: false,
    };
  }

  const complaintAnalysis = await analyzeComplaintOfflineAware({
    transcript: params.text,
    language:
      params.sourceLanguage === 'auto'
        ? translation.detectedLanguage ?? translation.sourceLanguage
        : params.sourceLanguage,
    isOffline: true,
  });

  const replyEn = `Civic Help prepared a local ${complaintAnalysis.complaint.category.replace(/_/g, ' ')} complaint draft (${complaintAnalysis.complaint.complaint_id}).`;
  const replyLang =
    translation.detectedLanguage && translation.detectedLanguage !== 'unknown'
      ? normalizeLanguageCode(translation.detectedLanguage)
      : params.sourceLanguage === 'auto'
        ? 'en'
        : normalizeLanguageCode(params.sourceLanguage);

  const replyTr =
    replyLang !== 'en'
      ? await translateText({
          text: replyEn,
          sourceLanguage: 'en',
          targetLanguage: replyLang,
          allowCloud: false,
          isOffline: true,
        })
      : null;

  return {
    capability: 'civic_help',
    reasoningProvider: 'deterministic_router',
    intent: 'create_complaint',
    translation,
    civicAnalysis: complaintAnalysis,
    assistantReplyOriginal: replyEn,
    assistantReplyTranslated: replyTr?.translated ? replyTr.translatedText : replyEn,
    assistantTargetLanguage: replyLang,
    simulated: true,
    notice: complaintAnalysis.notice,
  };
}
