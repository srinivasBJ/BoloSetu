import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert02Icon,
  CheckmarkCircle02Icon,
  ClipboardIcon,
  Delete02Icon,
  Download01Icon,
  Edit02Icon,
  InformationCircleIcon,
  RefreshIcon,
  SentIcon,
  Upload01Icon,
  VolumeHighIcon,
} from '@hugeicons/core-free-icons';
import { VERIFIED_AUTHORITY_DIRECTORY } from '@shared/authorityResolver.js';
import type {
  AuthorityResolution,
  CivicComplaint,
  CivicPhoto,
  CivicSpeechLanguageMode,
  ComplaintAnalysisResult,
  ComplaintCategory,
  ComplaintLifecycleStatus,
  ComplaintPriority,
  GpsCoordinates,
  RecordingDurableState,
  RoadOwnership,
  TrackingEvent,
} from '@shared/types.js';
import { CivicFollowUpCard } from '../components/CivicFollowUpCard.tsx';
import {
  CivicGuidedDetailsAssistant,
  CivicStageTracker,
} from '../components/CivicGuidedDetailsAssistant.tsx';
import { VoiceInputPanel } from '../components/VoiceInputPanel.tsx';
import { SplitText } from '../components/react-bits/SplitText.tsx';
import { Icon } from '../components/ui/Icon.tsx';
import type { RecordedAudio } from '../hooks/useAudioRecorder.ts';
import {
  analyzeComplaintOfflineAware,
  pollSpeechBatchStatus,
  resolveAuthorityOfflineAware,
  translateText,
} from '../services/apiClient.ts';
import {
  getEvidenceChecklistForCategory,
  isValidIndianPincode,
} from '../services/civicDraftStateMachine.ts';
import {
  deleteCivicAudioSession,
  deleteComplaint,
  enqueueSyncItem,
  listCivicAudioSessions,
  listComplaints,
  saveCivicAudioSession,
  saveComplaint,
  saveConversation,
} from '../services/indexedDb.ts';
import {
  buildComplaintPdfBlob,
  buildComplaintSummaryContent,
  buildEvidenceZipBlob,
  buildMailtoHref,
  buildRfc822EmlDraft,
  buildWhatsAppHref,
  triggerBlobDownload,
} from '../services/submissionPackage.ts';
import { speakText } from '../services/tts.ts';
import type { CivicAudioSessionRecord, UserPreferences } from '../types/storage.ts';

interface CivicHelpPageProps {
  prefs: UserPreferences;
  onUpdatePrefs?: (patch: Partial<UserPreferences>) => void;
  isOffline: boolean;
  sarvamSpeechConfigured: boolean;
  sarvamTtsConfigured?: boolean;
  onQueueChanged: () => void;
}

const CATEGORIES: Array<{ value: ComplaintCategory; label: string }> = [
  { value: 'road_pothole', label: 'Road Damage / Pothole' },
  { value: 'garbage_collection', label: 'Garbage / Solid Waste Problem' },
  { value: 'broken_streetlight', label: 'Broken Streetlight' },
  { value: 'water_leakage', label: 'Water Pipeline Leakage' },
  { value: 'drainage_blockage', label: 'Drainage / Sewer Blockage' },
  { value: 'other', label: 'Other Civic Issue' },
];

const ROAD_OWNERSHIPS: Array<{ value: RoadOwnership; label: string }> = [
  { value: 'unknown', label: 'Unknown / Resolve from location details' },
  { value: 'municipal_street', label: 'Municipal Corporation Street (e.g., VMC urban ward)' },
  { value: 'municipality_town_road', label: 'Municipality (Nagarpalika) Town Road' },
  { value: 'rural_panchayat_road', label: 'Rural Village / Gram or District Panchayat Road' },
  { value: 'state_highway_rnb', label: 'State Highway / MDR (Gujarat R&B / GujMarg)' },
  { value: 'national_highway_nhai', label: 'National Highway / Expressway (NHAI)' },
];

const LIFECYCLE_STEPS: Array<{ status: ComplaintLifecycleStatus; label: string }> = [
  { status: 'draft', label: 'Draft' },
  { status: 'ready_to_submit', label: 'Ready to Submit' },
  { status: 'portal_opened', label: 'Portal Opened' },
  { status: 'submitted_user_confirmed', label: 'Submitted (User Confirmed)' },
  { status: 'acknowledgement_recorded', label: 'Acknowledgement Recorded' },
  { status: 'under_review', label: 'Under Review' },
  { status: 'resolved', label: 'Resolved' },
  { status: 'reopened', label: 'Reopened' },
];

function toDatetimeLocalValue(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function readFileAsPhoto(file: File): Promise<CivicPhoto> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64Data = result.includes(',') ? result.split(',').pop() ?? '' : result;
      resolve({
        id: `PH-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name || 'photo.jpg',
        mimeType: file.type || 'image/jpeg',
        sizeBytes: file.size,
        base64Data,
        addedAt: new Date().toISOString(),
      });
    };
    reader.onerror = () => reject(new Error(`Unable to read image "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

function appendTrackingEvent(
  existing: TrackingEvent[] | undefined,
  status: ComplaintLifecycleStatus,
  note: string
): TrackingEvent[] {
  const list = Array.isArray(existing) ? [...existing] : [];
  list.push({
    status,
    timestamp: new Date().toISOString(),
    note,
  });
  return list;
}

export const CivicHelpPage: React.FC<CivicHelpPageProps> = ({
  prefs,
  onUpdatePrefs,
  isOffline,
  sarvamSpeechConfigured,
  sarvamTtsConfigured = false,
  onQueueChanged,
}) => {
  const [language, setLanguage] = useState<string>(prefs.speechLanguageMode || 'auto_codemix');
  const [transcript, setTranscript] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [packageBusy, setPackageBusy] = useState<boolean>(false);

  const [analysis, setAnalysis] = useState<ComplaintAnalysisResult | null>(null);
  const [draft, setDraft] = useState<CivicComplaint | null>(null);
  const draftRef = useRef<CivicComplaint | null>(null);
  draftRef.current = draft;

  const patchDraft = useCallback((patch: Partial<CivicComplaint>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      draftRef.current = next;
      return next;
    });
  }, []);

  const [lastAudio, setLastAudio] = useState<RecordedAudio | null>(null);
  const [audioSession, setAudioSession] = useState<CivicAudioSessionRecord | null>(null);
  const audioSessionRef = useRef<CivicAudioSessionRecord | null>(null);
  audioSessionRef.current = audioSession;
  const restoredAudioUrlRef = useRef<string | null>(null);
  const [pinTouched, setPinTouched] = useState<boolean>(false);
  const pincodeInputRef = useRef<HTMLInputElement | null>(null);

  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [gpsLoading, setGpsLoading] = useState<boolean>(false);
  const [showAuthorityChooser, setShowAuthorityChooser] = useState<boolean>(false);
  const [showSwagatEscalation, setShowSwagatEscalation] = useState<boolean>(false);
  const [ackInput, setAckInput] = useState<string>('');
  const [ackError, setAckError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [savedComplaints, setSavedComplaints] = useState<CivicComplaint[]>([]);

  const refreshSavedComplaints = useCallback(async () => {
    const items = await listComplaints().catch(() => []);
    setSavedComplaints(items);
    return items;
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const items = await refreshSavedComplaints();
      const sessions = await listCivicAudioSessions().catch(() => []);
      if (!active) return;

      const unfinishedSession =
        sessions.find(
          (s) =>
            s.durableState !== 'COMPLETED' &&
            Boolean(s.audioBlob || s.partialTranscript || s.finalTranscript || s.batchJobId)
        ) ?? null;

      if (unfinishedSession) {
        setAudioSession(unfinishedSession);
        setLanguage(unfinishedSession.languageMode || 'auto_codemix');
        const recoveredText =
          unfinishedSession.finalTranscript ||
          unfinishedSession.rawTranscript ||
          unfinishedSession.partialTranscript ||
          '';
        if (recoveredText) {
          setTranscript(recoveredText);
        }
        if (unfinishedSession.audioBlob) {
          if (restoredAudioUrlRef.current) {
            URL.revokeObjectURL(restoredAudioUrlRef.current);
          }
          const url = URL.createObjectURL(unfinishedSession.audioBlob);
          restoredAudioUrlRef.current = url;
          setLastAudio({
            blob: unfinishedSession.audioBlob,
            mimeType: unfinishedSession.audioMimeType || unfinishedSession.audioBlob.type || 'audio/webm',
            durationSec: unfinishedSession.audioDurationSec ?? 0,
            byteSize: unfinishedSession.audioByteSize ?? unfinishedSession.audioBlob.size,
            url,
          });
        }
        if (unfinishedSession.draftId) {
          const matchingDraft = items.find((c) => c.complaint_id === unfinishedSession.draftId);
          if (matchingDraft) {
            setDraft(matchingDraft);
            setAckInput(matchingDraft.official_acknowledgement_number ?? '');
          }
        }
        setStatusMessage(
          unfinishedSession.batchJobId && unfinishedSession.durableState === 'TRANSCRIBING'
            ? `Restored saved audio & pending Batch STT job ${unfinishedSession.batchJobId}. Resuming status check...`
            : 'Restored saved local recording & unfinished transcript after reload.'
        );

        if (unfinishedSession.batchJobId && unfinishedSession.durableState === 'TRANSCRIBING') {
          try {
            const batchRes = await pollSpeechBatchStatus({
              jobId: unfinishedSession.batchJobId,
              allowCloud: prefs.allowCloudSpeech,
              isOffline,
            });
            if (!active) return;
            if (batchRes.jobState === 'Completed' && batchRes.transcript?.trim()) {
              const updatedSession: CivicAudioSessionRecord = {
                ...unfinishedSession,
                durableState: 'TRANSCRIPT_READY',
                rawTranscript: batchRes.transcript.trim(),
                finalTranscript: batchRes.transcript.trim(),
                detectedLanguage: batchRes.languageCode,
                transcriptionError: undefined,
                updatedAt: new Date().toISOString(),
              };
              await saveCivicAudioSession(updatedSession).catch(() => undefined);
              setAudioSession(updatedSession);
              setTranscript(batchRes.transcript.trim());
              setStatusMessage('Resumed Batch STT job finished successfully — transcript ready.');
            } else if (batchRes.jobState === 'Failed') {
              const failedSession: CivicAudioSessionRecord = {
                ...unfinishedSession,
                durableState: 'FAILED_RETRYABLE',
                transcriptionError: batchRes.error || 'Batch job failed — retry available.',
                updatedAt: new Date().toISOString(),
              };
              await saveCivicAudioSession(failedSession).catch(() => undefined);
              setAudioSession(failedSession);
            }
          } catch {
            // Leave durable saved audio intact for manual retry
          }
        }
      } else {
        const latestDraft = items.find((c) => c.status === 'draft' && !c.confirmed_by_user);
        if (latestDraft) {
          setDraft(latestDraft);
          if (!transcript && latestDraft.description) {
            setTranscript(latestDraft.description);
          }
          setStatusMessage(`Restored unfinished local draft ${latestDraft.complaint_id}.`);
        }
      }
    })();

    return () => {
      active = false;
      if (restoredAudioUrlRef.current) {
        URL.revokeObjectURL(restoredAudioUrlRef.current);
        restoredAudioUrlRef.current = null;
      }
    };
  }, [refreshSavedComplaints]);

  const recomputeAuthority = useCallback(
    async (
      targetDraft: CivicComplaint,
      manualSelectedAuthorityId?: string
    ): Promise<AuthorityResolution> => {
      return resolveAuthorityOfflineAware({
        description: `${targetDraft.description} ${targetDraft.translated_description}`.trim(),
        street: targetDraft.street,
        landmark: targetDraft.landmark !== 'Not specified' ? targetDraft.landmark : undefined,
        area: targetDraft.area || targetDraft.location,
        ward: targetDraft.ward,
        city: targetDraft.city,
        taluka: targetDraft.taluka,
        pincode: targetDraft.pincode,
        gps: targetDraft.gps,
        roadOwnership: targetDraft.road_ownership,
        category: targetDraft.category,
        manualSelectedAuthorityId,
        isOffline,
      });
    },
    [isOffline]
  );

  const translateDescriptions = useCallback(
    async (rawText: string, sourceLang: string) => {
      let englishDesc = sourceLang === 'en' ? rawText : '';
      if (!englishDesc && rawText.trim()) {
        const enRes = await translateText({
          text: rawText,
          sourceLanguage: sourceLang,
          targetLanguage: 'en',
          allowCloud: prefs.allowCloudTranslation,
          isOffline,
        });
        if (enRes.translated) englishDesc = enRes.translatedText;
      }

      let gujaratiDesc = sourceLang === 'gu' ? rawText : '';
      if (!gujaratiDesc && (englishDesc || rawText)) {
        const guRes = await translateText({
          text: sourceLang === 'en' || !englishDesc ? rawText : rawText,
          sourceLanguage: sourceLang,
          targetLanguage: 'gu',
          allowCloud: prefs.allowCloudTranslation,
          isOffline,
        });
        if (guRes.translated) gujaratiDesc = guRes.translatedText;
      }
      return { englishDesc, gujaratiDesc };
    },
    [isOffline, prefs.allowCloudTranslation]
  );

  const handlePrepareComplaint = async (payload: {
    audio: RecordedAudio | null;
    speechProviderUsed: string;
  }) => {
    if (!transcript.trim()) return;
    setBusy(true);
    setStatusMessage(null);
    setValidationError(null);
    const activeAudio = payload.audio ?? lastAudio;
    setLastAudio(activeAudio);

    try {
      const normalizedLang =
        language === 'auto_codemix' || language === 'auto_transcribe' ? 'auto' : language;
      const res = await analyzeComplaintOfflineAware({
        transcript,
        language: normalizedLang,
        isOffline,
      });
      const { englishDesc, gujaratiDesc } = await translateDescriptions(
        res.complaint.description,
        res.complaint.source_language
      );
      if (englishDesc && !res.complaint.translated_description) {
        res.complaint.translated_description = englishDesc;
      }
      if (gujaratiDesc) {
        res.complaint.official_language_description = gujaratiDesc;
        res.complaint.official_language_code = 'gu';
      }
      const existingDraft = draftRef.current;
      res.complaint.complaint_id = existingDraft?.complaint_id ?? res.complaint.complaint_id;
      res.complaint.photos = existingDraft?.photos ?? res.complaint.photos ?? [];
      res.complaint.gps = existingDraft?.gps ?? res.complaint.gps;
      res.complaint.map_url = existingDraft?.map_url ?? res.complaint.map_url;
      res.complaint.evidence_notes = existingDraft?.evidence_notes;
      res.complaint.safety_confirmed_by_user = existingDraft?.safety_confirmed_by_user ?? false;
      res.complaint.safety_implications = existingDraft?.safety_implications;
      res.complaint.raw_transcript =
        audioSessionRef.current?.rawTranscript || transcript.trim();
      res.complaint.speech_language_mode =
        (language as CivicSpeechLanguageMode) || 'auto_codemix';
      res.complaint.speech_provider_used = payload.speechProviderUsed;
      if (activeAudio) {
        res.complaint.audio_duration_sec = activeAudio.durationSec;
        res.complaint.audio_mime_type = activeAudio.mimeType;
        res.complaint.audio_byte_size = activeAudio.byteSize;
      }
      res.complaint.incident_datetime = res.complaint.incident_datetime || new Date().toISOString();
      res.complaint.lifecycle_status = 'draft';
      res.complaint.tracking_history = appendTrackingEvent(
        existingDraft?.tracking_history ?? [],
        'draft',
        `Issue analyzed via ${payload.speechProviderUsed}`
      );

      await saveComplaint(res.complaint).catch(() => undefined);
      setAnalysis(res);
      setDraft(res.complaint);
      draftRef.current = res.complaint;
      setAckInput(res.complaint.official_acknowledgement_number ?? '');
      setShowAuthorityChooser(Boolean(res.complaint.authority_resolution?.needsConfirmation));
      await refreshSavedComplaints();

      if (audioSessionRef.current) {
        const doneSession: CivicAudioSessionRecord = {
          ...audioSessionRef.current,
          draftId: res.complaint.complaint_id,
          durableState: 'COMPLETED',
          finalTranscript: transcript.trim(),
          updatedAt: new Date().toISOString(),
        };
        setAudioSession(doneSession);
        await saveCivicAudioSession(doneSession).catch(() => undefined);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAudioCapturedForDurableSave = useCallback(
    async (audio: RecordedAudio, partialTranscript: string) => {
      setLastAudio(audio);
      const now = new Date().toISOString();
      const sessionId =
        audioSessionRef.current?.sessionId || `AUD-${Date.now().toString(36)}`;
      const clientReqId =
        audioSessionRef.current?.clientRequestId || `REQ-${Date.now().toString(36)}`;
      let workingDraft: CivicComplaint;

      if (!draftRef.current) {
        workingDraft = {
          complaint_id: `BS-${Date.now().toString().slice(-6)}`,
          category: 'other',
          description: partialTranscript.trim(),
          source_language:
            language === 'auto_codemix' || language === 'auto_transcribe'
              ? 'auto'
              : language,
          translated_description: partialTranscript.trim(),
          location: '',
          landmark: '',
          street: '',
          area: '',
          ward: '',
          city: 'Vadodara',
          taluka: '',
          pincode: '',
          road_ownership: 'unknown',
          photos: [],
          contact: {},
          incident_datetime: now,
          priority: 'normal',
          safety_confirmed_by_user: false,
          raw_transcript: partialTranscript.trim(),
          speech_language_mode: (language as CivicSpeechLanguageMode) || 'auto_codemix',
          speech_provider_used: prefs.speechProvider,
          audio_duration_sec: audio.durationSec,
          audio_mime_type: audio.mimeType,
          audio_byte_size: audio.byteSize,
          status: 'draft',
          lifecycle_status: 'draft',
          tracking_history: appendTrackingEvent(
            [],
            'draft',
            `Saved audio locally (${audio.durationSec.toFixed(1)}s)`
          ),
          confirmed_by_user: false,
          created_at: now,
          updated_at: now,
        };
      } else {
        workingDraft = {
          ...draftRef.current,
          audio_duration_sec: audio.durationSec,
          audio_mime_type: audio.mimeType,
          audio_byte_size: audio.byteSize,
          speech_language_mode: (language as CivicSpeechLanguageMode) || 'auto_codemix',
          updated_at: now,
        };
      }
      setDraft(workingDraft);
      draftRef.current = workingDraft;

      const sessionRec: CivicAudioSessionRecord = {
        sessionId,
        draftId: workingDraft.complaint_id,
        clientRequestId: clientReqId,
        createdAt: audioSessionRef.current?.createdAt || now,
        updatedAt: now,
        durableState: 'SAVED_LOCALLY',
        languageMode: (language as CivicSpeechLanguageMode) || 'auto_codemix',
        partialTranscript,
        rawTranscript: partialTranscript,
        finalTranscript: '',
        speechProviderUsed: prefs.speechProvider,
        audioBlob: audio.blob,
        audioMimeType: audio.mimeType,
        audioDurationSec: audio.durationSec,
        audioByteSize: audio.byteSize,
        batchJobId: audioSessionRef.current?.batchJobId,
        transcriptionError: undefined,
      };
      setAudioSession(sessionRec);
      await saveCivicAudioSession(sessionRec).catch(() => undefined);
      await saveComplaint(workingDraft).catch(() => undefined);
      await refreshSavedComplaints();
    },
    [language, prefs.speechProvider, refreshSavedComplaints]
  );

  const handlePartialTranscriptUpdate = useCallback(
    async (partial: string, detectedLanguage?: string) => {
      if (!audioSessionRef.current) return;
      const updated: CivicAudioSessionRecord = {
        ...audioSessionRef.current,
        partialTranscript: partial,
        rawTranscript: partial || audioSessionRef.current.rawTranscript,
        detectedLanguage: detectedLanguage ?? audioSessionRef.current.detectedLanguage,
        updatedAt: new Date().toISOString(),
      };
      setAudioSession(updated);
      await saveCivicAudioSession(updated).catch(() => undefined);
    },
    []
  );

  const handleDurableStateChange = useCallback(
    async (nextState: RecordingDurableState, note?: string) => {
      const current = audioSessionRef.current;
      if (!current) return;
      const updated: CivicAudioSessionRecord = {
        ...current,
        durableState: nextState,
        transcriptionError: nextState === 'FAILED_RETRYABLE' ? note : undefined,
        updatedAt: new Date().toISOString(),
      };
      setAudioSession(updated);
      await saveCivicAudioSession(updated).catch(() => undefined);
    },
    []
  );

  const handleBatchJobUpdate = useCallback(
    async (jobId: string, state: string) => {
      const current = audioSessionRef.current;
      if (!current) return;
      const mappedDurable: RecordingDurableState =
        state === 'Completed'
          ? 'TRANSCRIPT_READY'
          : state === 'Failed'
            ? 'FAILED_RETRYABLE'
            : 'TRANSCRIBING';
      const updated: CivicAudioSessionRecord = {
        ...current,
        batchJobId: jobId || current.batchJobId,
        durableState: mappedDurable,
        updatedAt: new Date().toISOString(),
      };
      setAudioSession(updated);
      await saveCivicAudioSession(updated).catch(() => undefined);
    },
    []
  );

  const handleClearSavedAudio = useCallback(async () => {
    const id = audioSessionRef.current?.sessionId;
    setAudioSession(null);
    setLastAudio(null);
    if (id) {
      await deleteCivicAudioSession(id).catch(() => undefined);
    }
  }, []);

  const handleCreateBlankDraft = () => {
    const now = new Date().toISOString();
    const emptyRes = VERIFIED_AUTHORITY_DIRECTORY;
    void emptyRes;
    const blank: CivicComplaint = {
      complaint_id: `BS-${Date.now().toString().slice(-6)}`,
      category: 'road_pothole',
      description: transcript.trim(),
      source_language: language === 'auto' ? 'en' : language,
      translated_description: transcript.trim(),
      location: '',
      landmark: '',
      street: '',
      area: '',
      ward: '',
      city: 'Vadodara',
      taluka: '',
      pincode: '',
      road_ownership: 'unknown',
      photos: [],
      contact: {},
      incident_datetime: now,
      priority: 'normal',
      status: 'draft',
      lifecycle_status: 'draft',
      tracking_history: appendTrackingEvent([], 'draft', 'Created structured issue draft'),
      confirmed_by_user: false,
      created_at: now,
      updated_at: now,
    };
    setDraft(blank);
    setAnalysis(null);
    setAckInput('');
    setStatusMessage(null);
    setValidationError(null);
  };

  const handleRefreshAuthority = async (manualAuthorityId?: string) => {
    const current = draftRef.current;
    if (!current) return;
    const res = await recomputeAuthority(current, manualAuthorityId);
    setDraft((prev) => {
      if (!prev) return prev;
      const next: CivicComplaint = {
        ...prev,
        authority_resolution: res,
        updated_at: new Date().toISOString(),
      };
      draftRef.current = next;
      return next;
    });
    if (manualAuthorityId) {
      setShowAuthorityChooser(false);
    }
  };

  const handleRequestGps = () => {
    if (!draftRef.current) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('Browser geolocation API is unavailable on this device.');
      return;
    }
    setGpsLoading(true);
    setGpsStatus('Requesting explicit location permission...');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        setGpsLoading(false);
        const current = draftRef.current;
        if (!current) return;
        const gps: GpsCoordinates = {
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
          accuracyMeters: Math.round(pos.coords.accuracy),
          capturedAt: new Date().toISOString(),
        };
        const mapUrl = `https://www.openstreetmap.org/?mlat=${gps.latitude}&mlon=${gps.longitude}#map=18/${gps.latitude}/${gps.longitude}`;
        const latestSnapshot: CivicComplaint = {
          ...current,
          gps,
          map_url: mapUrl,
        };
        const res = await recomputeAuthority(latestSnapshot);
        setDraft((prev) => {
          if (!prev) return prev;
          const next: CivicComplaint = {
            ...prev,
            gps,
            map_url: mapUrl,
            authority_resolution: res,
            updated_at: new Date().toISOString(),
          };
          draftRef.current = next;
          return next;
        });
        setGpsStatus(
          `Captured GPS (${gps.latitude}, ${gps.longitude} ±${gps.accuracyMeters}m). Re-evaluated authority.`
        );
      },
      (err) => {
        setGpsLoading(false);
        setGpsStatus(`Location permission unavailable: ${err.message}. Enter street & ward manually.`);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  const handlePhotoFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!draft || !e.target.files?.length) return;
    const files = Array.from(e.target.files).slice(0, 8);
    const loaded: CivicPhoto[] = [];
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue;
      loaded.push(await readFileAsPhoto(file));
    }
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            photos: [...(prev.photos ?? []), ...loaded],
            updated_at: new Date().toISOString(),
          }
        : prev
    );
    e.target.value = '';
  };

  const handleRemovePhoto = (photoId: string) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            photos: (prev.photos ?? []).filter((p) => p.id !== photoId),
            updated_at: new Date().toISOString(),
          }
        : prev
    );
  };

  const handleGenerateGujarati = async () => {
    const current = draftRef.current;
    if (!current) return;
    const sourceText = current.description.trim() || current.translated_description.trim();
    if (!sourceText) return;
    const sourceCode = current.description.trim() ? current.source_language : 'en';
    const res = await translateText({
      text: sourceText,
      sourceLanguage: sourceCode,
      targetLanguage: 'gu',
      allowCloud: prefs.allowCloudTranslation,
      isOffline,
    });
    if (res.translated) {
      patchDraft({
        official_language_description: res.translatedText,
        official_language_code: 'gu',
      });
      setStatusMessage('Updated Gujarati official-language complaint description.');
    } else {
      setStatusMessage(
        res.note ?? 'Gujarati cloud/local translation unavailable; English & original text preserved.'
      );
    }
  };

  const persistComplaintUpdate = async (
    nextComplaint: CivicComplaint,
    options?: { queueSync?: boolean; logVoiceRecord?: boolean }
  ) => {
    await saveComplaint(nextComplaint);
    setDraft(nextComplaint);

    if (options?.logVoiceRecord) {
      await saveConversation({
        id: `CIV-${nextComplaint.complaint_id}`,
        timestamp: new Date().toISOString(),
        speaker: 'citizen',
        sourceLanguage: nextComplaint.source_language,
        targetLanguage: 'en',
        originalTranscript: nextComplaint.description,
        translatedTranscript: nextComplaint.translated_description || nextComplaint.description,
        provider: 'local_demo',
        conversationType: 'civic_complaint',
        processingStatus: options.queueSync ? 'pending_sync' : 'verified_local',
        preservedEntities: analysis?.extracted_entities ?? [],
        missingEntities: [],
        requiresConfirmation: !nextComplaint.confirmed_by_user,
        audioBlob: lastAudio?.blob,
        audioMimeType: lastAudio?.mimeType,
        audioByteSize: lastAudio?.byteSize,
        audioDurationSec: lastAudio?.durationSec,
        notes: `Civic Issue ${nextComplaint.complaint_id} (${nextComplaint.category})`,
      });
    }

    if (options?.queueSync) {
      await enqueueSyncItem({
        id: `SYNC-${nextComplaint.complaint_id}`,
        kind: 'complaint_submission',
        createdAt: new Date().toISOString(),
        status: 'pending',
        attempts: 0,
        payload: nextComplaint as unknown as Record<string, unknown>,
      });
      onQueueChanged();
    }

    await refreshSavedComplaints();
  };

  const handleSaveDraftOnly = async (queueForSync: boolean) => {
    if (!draft) return;
    const resolution = await recomputeAuthority(
      draft,
      draft.authority_resolution?.selectedAuthorityId
    );
    const updated: CivicComplaint = {
      ...draft,
      authority_resolution: resolution,
      location:
        draft.location ||
        [draft.street, draft.area, draft.city].filter(Boolean).join(', ') ||
        'Not specified',
      status: queueForSync ? 'pending_sync' : 'draft',
      lifecycle_status: draft.lifecycle_status ?? 'draft',
      updated_at: new Date().toISOString(),
    };
    await persistComplaintUpdate(updated, { queueSync: queueForSync, logVoiceRecord: true });
    setStatusMessage(
      queueForSync
        ? `Issue ${updated.complaint_id} saved locally & added to sync queue.`
        : `Draft ${updated.complaint_id} saved in local IndexedDB (not confirmed for submission yet).`
    );
  };

  const handleConfirmAndPreparePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setValidationError(null);

    if (!draft.description.trim() && !draft.translated_description.trim()) {
      setValidationError('Please provide an issue description before confirming.');
      return;
    }

    if (draft.pincode?.trim() && !isValidIndianPincode(draft.pincode)) {
      setPinTouched(true);
      setValidationError('Please enter a valid 6-digit Indian PIN code (e.g., 390019).');
      pincodeInputRef.current?.focus();
      return;
    }

    const combinedLoc = [draft.street, draft.area, draft.ward, draft.city]
      .filter(Boolean)
      .join(', ');
    if (!combinedLoc && !draft.location.trim()) {
      setValidationError('Please enter at least the street, area, or ward location.');
      return;
    }

    const latestRes = await recomputeAuthority(
      draft,
      draft.authority_resolution?.selectedAuthorityId
    );

    if (!latestRes.primaryAuthority) {
      setShowAuthorityChooser(true);
      setValidationError(
        'Responsible authority is unresolved or ambiguous. Please select one of the listed authorities before preparing the submission package.'
      );
      return;
    }

    if (latestRes.needsConfirmation && !latestRes.confirmedByUser) {
      setShowAuthorityChooser(true);
      setValidationError(
        latestRes.ambiguityQuestion ??
          'Please explicitly select/confirm the responsible authority candidate below before continuing.'
      );
      return;
    }

    // Generate Gujarati text if still missing and possible
    let guText = draft.official_language_description;
    if (!guText) {
      const tr = await translateText({
        text: draft.description || draft.translated_description,
        sourceLanguage: draft.source_language,
        targetLanguage: 'gu',
        allowCloud: prefs.allowCloudTranslation,
        isOffline,
      });
      if (tr.translated) guText = tr.translatedText;
    }

    const nextHistory = appendTrackingEvent(
      draft.tracking_history,
      'ready_to_submit',
      `User confirmed details for ${latestRes.primaryAuthority.name}`
    );

    const confirmed: CivicComplaint = {
      ...draft,
      location: combinedLoc || draft.location,
      official_language_description: guText,
      official_language_code: guText ? 'gu' : undefined,
      authority_resolution: latestRes,
      status: 'confirmed_local',
      lifecycle_status: 'ready_to_submit',
      confirmed_by_user: true,
      tracking_history: nextHistory,
      updated_at: new Date().toISOString(),
    };

    await persistComplaintUpdate(confirmed, { logVoiceRecord: true });
    setStatusMessage(
      `Submission package prepared for ${latestRes.primaryAuthority.name}. Review, download PDF/ZIP/.eml, or open the official portal below.`
    );
  };

  const transitionLifecycle = async (
    nextLifecycle: ComplaintLifecycleStatus,
    note: string,
    extra?: Partial<CivicComplaint>
  ) => {
    if (!draft) return;
    const updated: CivicComplaint = {
      ...draft,
      ...extra,
      lifecycle_status: nextLifecycle,
      tracking_history: appendTrackingEvent(draft.tracking_history, nextLifecycle, note),
      updated_at: new Date().toISOString(),
    };
    await persistComplaintUpdate(updated);
    setStatusMessage(note);
  };

  const handleDownloadPdf = async () => {
    if (!draft) return;
    setPackageBusy(true);
    try {
      const pdf = await buildComplaintPdfBlob(draft);
      triggerBlobDownload(pdf.blob, pdf.filename);
      setCopyMessage(`Downloaded ${pdf.filename}.`);
    } finally {
      setPackageBusy(false);
    }
  };

  const handleDownloadZip = async () => {
    if (!draft) return;
    setPackageBusy(true);
    try {
      const zip = await buildEvidenceZipBlob(draft);
      triggerBlobDownload(zip.blob, zip.filename);
      setCopyMessage(
        `Downloaded ${zip.filename} (${zip.entryNames.length} files including PDF, .eml, JSON & photos).`
      );
    } finally {
      setPackageBusy(false);
    }
  };

  const handleDownloadEml = () => {
    if (!draft) return;
    const eml = buildRfc822EmlDraft(draft);
    triggerBlobDownload(eml.blob, eml.filename);
    setCopyMessage(
      `Downloaded RFC822 ${eml.filename} with ${eml.attachmentCount} embedded photo attachment(s).`
    );
  };

  const handleCopyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyMessage(`Copied ${label} to clipboard.`);
    } catch {
      setCopyMessage(`Could not access clipboard automatically. Select and copy ${label} manually.`);
    }
  };

  const summaryPkg = draft ? buildComplaintSummaryContent(draft) : null;
  const mailtoPkg = draft ? buildMailtoHref(draft) : null;
  const waPkg = draft ? buildWhatsAppHref(draft) : null;
  const authRes = draft?.authority_resolution;
  const primaryAuth = authRes?.primaryAuthority ?? null;
  const photos = draft?.photos ?? [];
  const pinInvalid = Boolean(draft?.pincode?.trim() && !isValidIndianPincode(draft.pincode));

  return (
    <div className="space-y-6">
      {/* Page Header & 4-Stage Guided Progress Bar */}
      <section className="csss-frame p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <SplitText
              text="Civic Issue Reporting"
              as="h1"
              className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink"
            />
            <p className="font-mono text-xs text-ink-muted mt-1">
              Report potholes, garbage, broken streetlights, or water leaks using speech, GPS &amp;
              photos — with verified Vadodara &amp; Gujarat authority routing.
            </p>
          </div>
          {!draft && (
            <button
              type="button"
              onClick={handleCreateBlankDraft}
              className="csss-pill bg-surface px-4 py-2 text-xs font-semibold text-ink hover:bg-lavender"
            >
              Start Guided Issue Form
            </button>
          )}
        </div>

        <CivicStageTracker
          draft={draft}
          transcript={transcript}
          hasAudioSession={Boolean(lastAudio || audioSession)}
        />
      </section>

      {/* Step 1 + 2 Grid: Voice Input + Structured Report Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div id="civic-stage-1" className="lg:col-span-5 min-w-0 w-full space-y-3">
          {!prefs.allowCloudSpeech && onUpdatePrefs && (
            <div className="rounded-2xl border-[1.5px] border-ink bg-lavender p-3.5 text-xs space-y-2 shadow-crisp-sm">
              <div className="font-bold text-ink">
                Enable Sarvam Realtime &amp; Long-Audio Batch Speech?
              </div>
              <p className="text-[11px] text-ink-muted">
                Cloud Speech consent is currently off. Turn it on to transcribe Hindi, Telugu,
                Gujarati, English, and natural mixed speech (including recordings over 30s).
              </p>
              <button
                type="button"
                onClick={() =>
                  onUpdatePrefs({
                    allowCloudSpeech: true,
                    allowCloudTranslation: true,
                    speechLanguageMode: (language as CivicSpeechLanguageMode) || 'auto_codemix',
                  })
                }
                className="csss-pill bg-accent-teal px-3.5 py-1.5 font-semibold text-white hover:bg-accent-tealHover"
              >
                Enable Cloud Speech &amp; Translation
              </button>
            </div>
          )}

          <VoiceInputPanel
            speakerLabel="1. Speak or Describe the Issue"
            language={language}
            allowAutoDetect
            enableCivicLanguageModes
            onLanguageChange={(nextLang) => {
              setLanguage(nextLang);
              onUpdatePrefs?.({
                speechLanguageMode: nextLang as CivicSpeechLanguageMode,
              });
            }}
            transcript={transcript}
            onTranscriptChange={setTranscript}
            isOffline={isOffline}
            speechProviderId={prefs.speechProvider}
            sarvamSpeechConfigured={sarvamSpeechConfigured}
            allowCloudSpeech={prefs.allowCloudSpeech}
            preferredDeviceId={prefs.preferredInputDeviceId}
            actionLabel="Analyze Speech & Create Draft"
            actionBusy={busy}
            onSubmit={handlePrepareComplaint}
            phraseFilter={['civic_complaint']}
            restoredAudio={lastAudio}
            restoredDurableState={audioSession?.durableState}
            restoredPartialTranscript={audioSession?.partialTranscript}
            restoredBatchJobId={audioSession?.batchJobId}
            restoredError={audioSession?.transcriptionError}
            clientRequestId={audioSession?.clientRequestId}
            onAudioCapturedForDurableSave={handleAudioCapturedForDurableSave}
            onDurableStateChange={handleDurableStateChange}
            onPartialTranscriptUpdate={handlePartialTranscriptUpdate}
            onBatchJobUpdate={handleBatchJobUpdate}
            onClearSavedAudio={handleClearSavedAudio}
          />
        </div>

        <section id="civic-stage-2" className="lg:col-span-7 min-w-0 w-full csss-frame p-5 sm:p-6 shadow-crisp-sm space-y-5 overflow-x-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/15 pb-3">
            <div>
              <h2 className="text-base font-bold text-ink">
                2. Structured Issue Details, Location &amp; Photos
              </h2>
              <p className="font-mono text-[11px] text-ink-muted">
                Review transcript, verify location &amp; authority — nothing is submitted without
                your confirmation.
              </p>
            </div>
            {draft && (
              <span className="rounded-full border border-ink bg-lavender px-3 py-0.5 font-mono text-xs font-semibold text-ink">
                {draft.complaint_id} · {(draft.lifecycle_status ?? 'draft').replace(/_/g, ' ')}
              </span>
            )}
          </div>

          <CivicGuidedDetailsAssistant
            draft={draft}
            transcript={transcript}
            durableState={audioSession?.durableState ?? 'IDLE'}
            savedComplaints={savedComplaints}
            prefs={prefs}
            isOffline={isOffline}
            sarvamTtsConfigured={sarvamTtsConfigured}
            onPatchDraft={patchDraft}
            onOpenExistingDraft={(existing) => {
              setDraft(existing);
              draftRef.current = existing;
              setTranscript(existing.description || existing.translated_description || '');
              setAckInput(existing.official_acknowledgement_number ?? '');
              setStatusMessage(`Switched to existing saved draft ${existing.complaint_id}.`);
            }}
            onRequestGps={handleRequestGps}
          />

          {!draft ? (
            <div className="rounded-xl border border-dashed border-ink/40 bg-paper p-8 text-center text-xs text-ink-muted space-y-3">
              <p>
                Speak or type an issue (e.g.{' '}
                <em>
                  &ldquo;There is a dangerous pothole near Street 3, Waghodia, Vadodara.&rdquo;
                </em>
                ) and click <strong>Analyze Speech &amp; Create Draft</strong>.
              </p>
              <button
                type="button"
                onClick={handleCreateBlankDraft}
                className="csss-pill bg-surface px-4 py-2 font-semibold text-ink hover:bg-lavender"
              >
                Or open blank form directly
              </button>
            </div>
          ) : (
            <form onSubmit={handleConfirmAndPreparePackage} noValidate className="space-y-5">
              {/* Transcript & Descriptions */}
              <fieldset className="min-w-0 space-y-3 rounded-xl border border-ink/25 bg-paper p-4">
                <legend className="px-1.5 font-mono text-xs font-bold uppercase tracking-wider text-ink">
                  Descriptions (Original, English &amp; Official Language)
                </legend>

                <div>
                  <label htmlFor="civic-orig-desc" className="block text-xs font-semibold text-ink mb-1">
                    Corrected Spoken Transcript ({draft.source_language})
                  </label>
                  <textarea
                    id="civic-orig-desc"
                    name="description"
                    rows={2}
                    required
                    value={draft.description}
                    onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                    className="w-full rounded-xl border border-ink/60 bg-surface px-3 py-2 text-sm text-ink focus:border-accent-royal focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="civic-en-desc" className="block text-xs font-semibold text-ink mb-1">
                    English Version
                  </label>
                  <textarea
                    id="civic-en-desc"
                    name="translated_description"
                    rows={2}
                    value={draft.translated_description}
                    onChange={(e) =>
                      setDraft({ ...draft, translated_description: e.target.value })
                    }
                    className="w-full rounded-xl border border-ink/60 bg-surface px-3 py-2 text-sm text-ink focus:border-accent-royal focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <label htmlFor="civic-gu-desc" className="text-xs font-semibold text-ink">
                      Official Language Version (Gujarati)
                    </label>
                    <button
                      type="button"
                      onClick={handleGenerateGujarati}
                      className="inline-flex items-center gap-1 rounded-full border border-ink/50 bg-surface px-2.5 py-0.5 font-mono text-[11px] font-medium text-ink hover:bg-lavender"
                    >
                      <Icon icon={RefreshIcon} className="h-3 w-3" />
                      Translate to Gujarati
                    </button>
                  </div>
                  <textarea
                    id="civic-gu-desc"
                    name="official_language_description"
                    rows={2}
                    value={draft.official_language_description ?? ''}
                    onChange={(e) =>
                      patchDraft({
                        official_language_description: e.target.value,
                        official_language_code: e.target.value ? 'gu' : undefined,
                      })
                    }
                    placeholder="Official Gujarati summary for VMC / Gujarat portal submission..."
                    className="w-full rounded-xl border border-ink/60 bg-surface px-3 py-2 text-sm text-ink focus:border-accent-royal focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label htmlFor="civic-category" className="block font-semibold text-ink mb-1">
                      Issue Category
                    </label>
                    <select
                      id="civic-category"
                      name="category"
                      value={draft.category}
                      onChange={(e) =>
                        patchDraft({ category: e.target.value as ComplaintCategory })
                      }
                      className="w-full rounded-xl border border-ink/60 bg-surface px-3 py-2 text-ink focus:border-accent-royal focus:outline-none"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="civic-priority" className="block font-semibold text-ink mb-1">
                      Severity / Priority
                    </label>
                    <select
                      id="civic-priority"
                      name="priority"
                      value={draft.priority}
                      onChange={(e) =>
                        patchDraft({
                          priority: e.target.value as ComplaintPriority,
                          safety_confirmed_by_user: true,
                        })
                      }
                      className="w-full rounded-xl border border-ink/60 bg-surface px-3 py-2 text-ink focus:border-accent-royal focus:outline-none"
                    >
                      <option value="low">Low</option>
                      <option value="normal">Normal</option>
                      <option value="high">High (Safety Hazard)</option>
                      <option value="urgent">Urgent (Immediate Risk)</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="civic-datetime" className="block font-semibold text-ink mb-1">
                      Observed Date &amp; Time
                    </label>
                    <input
                      id="civic-datetime"
                      name="incident_datetime"
                      type="datetime-local"
                      value={toDatetimeLocalValue(draft.incident_datetime)}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          incident_datetime: e.target.value
                            ? new Date(e.target.value).toISOString()
                            : undefined,
                        })
                      }
                      className="w-full rounded-xl border border-ink/60 bg-surface px-2.5 py-2 text-xs text-ink focus:border-accent-royal focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs items-center">
                  <label className="flex items-center gap-2 rounded-xl border border-ink/25 bg-surface px-3 py-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.safety_confirmed_by_user)}
                      onChange={(e) =>
                        patchDraft({ safety_confirmed_by_user: e.target.checked })
                      }
                      className="h-4 w-4 accent-accent-teal"
                    />
                    <span className="font-medium text-ink">
                      Safety risk level explicitly confirmed by citizen
                    </span>
                  </label>
                  <input
                    id="civic-safety-note"
                    type="text"
                    value={draft.safety_implications ?? ''}
                    onChange={(e) => patchDraft({ safety_implications: e.target.value })}
                    placeholder="Safety note (e.g., school zone / night traffic hazard)..."
                    aria-label="Safety implications note"
                    className="w-full rounded-xl border border-ink/40 bg-surface px-3 py-2 text-xs text-ink focus:border-accent-royal focus:outline-none"
                  />
                </div>
              </fieldset>

              {/* Location, Ward, PIN & Explicit GPS */}
              <fieldset className="min-w-0 space-y-3 rounded-xl border border-ink/25 bg-paper p-4">
                <legend className="px-1.5 font-mono text-xs font-bold uppercase tracking-wider text-ink">
                  Exact Location, Jurisdiction &amp; GPS
                </legend>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label htmlFor="civic-street" className="block font-semibold text-ink mb-1">
                      Street / Road Name
                    </label>
                    <input
                      id="civic-street"
                      name="street"
                      type="text"
                      autoComplete="address-line1"
                      value={draft.street ?? ''}
                      onChange={(e) => patchDraft({ street: e.target.value })}
                      placeholder="e.g., Street 3 or Waghodia Road"
                      className="w-full rounded-xl border border-ink/60 bg-surface px-3 py-2 text-ink focus:border-accent-royal focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="civic-landmark" className="block font-semibold text-ink mb-1">
                      Nearby Landmark
                    </label>
                    <input
                      id="civic-landmark"
                      name="landmark"
                      type="text"
                      value={draft.landmark}
                      onChange={(e) => patchDraft({ landmark: e.target.value })}
                      placeholder="e.g., Opposite Parul Sevashram"
                      className="w-full rounded-xl border border-ink/60 bg-surface px-3 py-2 text-ink focus:border-accent-royal focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="civic-area" className="block font-semibold text-ink mb-1">
                      Area / Locality / Village
                    </label>
                    <input
                      id="civic-area"
                      name="area"
                      type="text"
                      autoComplete="address-line2"
                      value={draft.area ?? ''}
                      onChange={(e) => patchDraft({ area: e.target.value })}
                      placeholder="e.g., Alkapuri / Waghodia Road / Waghodia"
                      className="w-full rounded-xl border border-ink/60 bg-surface px-3 py-2 text-ink focus:border-accent-royal focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="civic-ward" className="block font-semibold text-ink mb-1">
                      Ward / Faliya (if known)
                    </label>
                    <input
                      id="civic-ward"
                      name="ward"
                      type="text"
                      value={draft.ward ?? ''}
                      onChange={(e) => patchDraft({ ward: e.target.value })}
                      placeholder="e.g., Ward 12"
                      className="w-full rounded-xl border border-ink/60 bg-surface px-3 py-2 text-ink focus:border-accent-royal focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="civic-city" className="block font-semibold text-ink mb-1">
                      City / Town / Village
                    </label>
                    <input
                      id="civic-city"
                      name="city"
                      type="text"
                      autoComplete="address-level2"
                      value={draft.city ?? ''}
                      onChange={(e) => patchDraft({ city: e.target.value })}
                      placeholder="e.g., Vadodara"
                      className="w-full rounded-xl border border-ink/60 bg-surface px-3 py-2 text-ink focus:border-accent-royal focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="civic-taluka" className="block font-semibold text-ink mb-1">
                      Taluka (if outside city limits)
                    </label>
                    <input
                      id="civic-taluka"
                      name="taluka"
                      type="text"
                      value={draft.taluka ?? ''}
                      onChange={(e) => patchDraft({ taluka: e.target.value })}
                      placeholder="e.g., Waghodia"
                      className="w-full rounded-xl border border-ink/60 bg-surface px-3 py-2 text-ink focus:border-accent-royal focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="civic-district" className="block font-semibold text-ink mb-1">
                      District
                    </label>
                    <input
                      id="civic-district"
                      name="district"
                      type="text"
                      value={draft.district ?? ''}
                      onChange={(e) => patchDraft({ district: e.target.value })}
                      placeholder="e.g., Vadodara"
                      className="w-full rounded-xl border border-ink/60 bg-surface px-3 py-2 text-ink focus:border-accent-royal focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="civic-state" className="block font-semibold text-ink mb-1">
                      State
                    </label>
                    <input
                      id="civic-state"
                      name="state"
                      type="text"
                      value={draft.state ?? 'Gujarat'}
                      onChange={(e) => patchDraft({ state: e.target.value })}
                      placeholder="e.g., Gujarat"
                      className="w-full rounded-xl border border-ink/60 bg-surface px-3 py-2 text-ink focus:border-accent-royal focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="civic-pincode" className="block font-semibold text-ink mb-1">
                      PIN Code
                    </label>
                    <span id="civic-pin-hint" className="block text-[11px] text-ink-muted mb-1">
                      6-digit supporting metadata only (never routes by PIN alone).
                    </span>
                    <input
                      ref={pincodeInputRef}
                      id="civic-pincode"
                      name="pincode"
                      type="text"
                      inputMode="numeric"
                      pattern="\d{6}"
                      autoComplete="postal-code"
                      aria-invalid={pinInvalid && pinTouched ? 'true' : 'false'}
                      aria-describedby={
                        pinInvalid && pinTouched ? 'civic-pin-hint civic-pin-error' : 'civic-pin-hint'
                      }
                      value={draft.pincode ?? ''}
                      onChange={(e) => patchDraft({ pincode: e.target.value })}
                      onBlur={() => setPinTouched(true)}
                      placeholder="e.g., 390019"
                      className={`w-full rounded-xl border px-3 py-2 text-ink focus:outline-none ${
                        pinInvalid && pinTouched
                          ? 'border-accent-saffron bg-[#FDECEC]'
                          : 'border-ink/60 bg-surface focus:border-accent-royal'
                      }`}
                    />
                    {pinInvalid && pinTouched && (
                      <div id="civic-pin-error" className="mt-1 text-[11px] font-medium text-[#991B1B]">
                        Error: Enter a 6-digit Indian PIN code (e.g., 390019).
                      </div>
                    )}
                  </div>

                  <div>
                    <label htmlFor="civic-ownership" className="block font-semibold text-ink mb-1">
                      Road Ownership
                    </label>
                    <select
                      id="civic-ownership"
                      name="road_ownership"
                      value={draft.road_ownership ?? 'unknown'}
                      onChange={(e) =>
                        patchDraft({ road_ownership: e.target.value as RoadOwnership })
                      }
                      className="w-full rounded-xl border border-ink/60 bg-surface px-3 py-2 text-ink focus:border-accent-royal focus:outline-none"
                    >
                      {ROAD_OWNERSHIPS.map((ro) => (
                        <option key={ro.value} value={ro.value}>
                          {ro.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Explicit-permission GPS capture, manual coordinate adjustment & OpenStreetMap Preview */}
                <div className="space-y-2.5 rounded-xl border border-ink/25 bg-surface px-3.5 py-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={gpsLoading}
                        onClick={handleRequestGps}
                        className="csss-pill bg-lavender px-3.5 py-1.5 font-semibold text-ink hover:bg-accent-royal hover:text-white transition"
                      >
                        {gpsLoading ? 'Requesting GPS...' : 'Capture GPS Coordinates (With Permission)'}
                      </button>
                      {draft.gps && (
                        <>
                          <span className="font-mono text-[11px] text-[#0B534B]">
                            {draft.gps.latitude.toFixed(5)}, {draft.gps.longitude.toFixed(5)}
                          </span>
                          {summaryPkg?.mapLink && (
                            <a
                              href={summaryPkg.mapLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="underline font-semibold text-accent-royal"
                            >
                              Map Location
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setDraft({ ...draft, gps: undefined, map_url: undefined })
                            }
                            className="text-ink-subtle underline"
                          >
                            Clear GPS
                          </button>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRefreshAuthority()}
                      className="csss-pill bg-paper px-3.5 py-1.5 font-mono text-[11px] font-semibold text-ink hover:bg-lavender"
                    >
                      Resolve Responsible Authority
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <div>
                      <label htmlFor="civic-manual-lat" className="block text-[11px] font-medium text-ink-muted mb-0.5">
                        Adjust Map Pin Latitude (Optional)
                      </label>
                      <input
                        id="civic-manual-lat"
                        type="text"
                        inputMode="decimal"
                        value={draft.gps?.latitude !== undefined ? String(draft.gps.latitude) : ''}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (!raw.trim()) {
                            patchDraft({ gps: undefined, map_url: undefined });
                            return;
                          }
                          const val = Number(raw);
                          if (Number.isFinite(val)) {
                            const lon = draft.gps?.longitude ?? 73.2081;
                            const nextGps: GpsCoordinates = {
                              latitude: Number(val.toFixed(6)),
                              longitude: lon,
                              capturedAt: draft.gps?.capturedAt || new Date().toISOString(),
                            };
                            patchDraft({
                              gps: nextGps,
                              map_url: `https://www.openstreetmap.org/?mlat=${nextGps.latitude}&mlon=${nextGps.longitude}#map=18/${nextGps.latitude}/${nextGps.longitude}`,
                            });
                          }
                        }}
                        placeholder="e.g., 22.3072"
                        className="w-full rounded-lg border border-ink/40 bg-paper px-2.5 py-1.5 font-mono text-[11px] text-ink"
                      />
                    </div>
                    <div>
                      <label htmlFor="civic-manual-lon" className="block text-[11px] font-medium text-ink-muted mb-0.5">
                        Adjust Map Pin Longitude (Optional)
                      </label>
                      <input
                        id="civic-manual-lon"
                        type="text"
                        inputMode="decimal"
                        value={draft.gps?.longitude !== undefined ? String(draft.gps.longitude) : ''}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (!raw.trim()) {
                            patchDraft({ gps: undefined, map_url: undefined });
                            return;
                          }
                          const val = Number(raw);
                          if (Number.isFinite(val)) {
                            const lat = draft.gps?.latitude ?? 22.3072;
                            const nextGps: GpsCoordinates = {
                              latitude: lat,
                              longitude: Number(val.toFixed(6)),
                              capturedAt: draft.gps?.capturedAt || new Date().toISOString(),
                            };
                            patchDraft({
                              gps: nextGps,
                              map_url: `https://www.openstreetmap.org/?mlat=${nextGps.latitude}&mlon=${nextGps.longitude}#map=18/${nextGps.latitude}/${nextGps.longitude}`,
                            });
                          }
                        }}
                        placeholder="e.g., 73.1812"
                        className="w-full rounded-lg border border-ink/40 bg-paper px-2.5 py-1.5 font-mono text-[11px] text-ink"
                      />
                    </div>
                  </div>
                </div>

                {gpsStatus && (
                  <p role="status" aria-live="polite" className="text-[11px] text-ink-muted">
                    {gpsStatus}
                  </p>
                )}
              </fieldset>

              {/* Stage 3: Evidence Photos, Camera Capture, Checklist & Notes */}
              <fieldset id="civic-stage-3" className="min-w-0 space-y-3 rounded-xl border border-ink/25 bg-paper p-4">
                <legend className="px-1.5 font-mono text-xs font-bold uppercase tracking-wider text-ink">
                  3. Evidence Photographs, Camera &amp; Notes ({photos.length} attached)
                </legend>

                <div className="rounded-lg border border-ink/20 bg-lavender/45 p-2.5 text-[11px] space-y-1">
                  <div className="font-mono text-[10px] font-bold uppercase text-ink">
                    Recommended Evidence Checklist ({draft.category.replace(/_/g, ' ')})
                  </div>
                  <ul className="list-disc pl-4 text-ink-muted space-y-0.5">
                    {getEvidenceChecklistForCategory(draft.category).map((tip) => (
                      <li key={tip}>{tip}</li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      htmlFor="civic-photos-input"
                      className="inline-flex cursor-pointer items-center gap-2 rounded-full border-[1.5px] border-ink bg-surface px-4 py-2 font-semibold text-ink hover:bg-lavender shadow-crisp-sm transition"
                    >
                      <Icon icon={Upload01Icon} className="h-4 w-4 text-accent-royal" />
                      Add Photographs (Multiple Supported)
                    </label>
                    <input
                      id="civic-photos-input"
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handlePhotoFilesSelected}
                      className="visually-hidden"
                    />

                    <label
                      htmlFor="civic-camera-input"
                      className="inline-flex cursor-pointer items-center gap-2 rounded-full border-[1.5px] border-ink bg-paper px-4 py-2 font-semibold text-ink hover:bg-lavender transition"
                    >
                      Take Photo (Camera)
                    </label>
                    <input
                      id="civic-camera-input"
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handlePhotoFilesSelected}
                      className="visually-hidden"
                    />
                  </div>
                  <p className="text-[11px] text-ink-muted">
                    VMC official portal accepts up to 5 photographs per complaint. Stored locally in
                    your Evidence ZIP, PDF &amp; .eml email draft.
                  </p>
                  {photos.length > 5 && (
                    <div
                      role="alert"
                      className="rounded-lg border border-amber-700/50 bg-amber-100/80 px-3 py-1.5 text-[11px] text-amber-950"
                    >
                      You attached {photos.length} photos. VMC portal limits online upload to 5
                      photos per ticket; extra photos remain included in your Evidence ZIP &amp; PDF.
                    </div>
                  )}
                </div>

                {photos.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {photos.map((photo, idx) => (
                      <div
                        key={photo.id}
                        className="rounded-xl border border-ink/40 bg-surface p-2.5 space-y-2 text-[11px]"
                      >
                        <img
                          src={
                            photo.base64Data.startsWith('data:')
                              ? photo.base64Data
                              : `data:${photo.mimeType};base64,${photo.base64Data}`
                          }
                          alt={`Evidence photograph ${idx + 1}: ${photo.caption || photo.name}`}
                          className="h-28 w-full object-cover rounded-lg border border-ink/20"
                        />
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate font-mono text-ink-muted" title={photo.name}>
                            {photo.name}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemovePhoto(photo.id)}
                            className="shrink-0 font-semibold text-[#991B1B] hover:underline"
                          >
                            Remove
                          </button>
                        </div>
                        <input
                          type="text"
                          value={photo.caption ?? ''}
                          onChange={(e) => {
                            const nextCap = e.target.value;
                            patchDraft({
                              photos: (draft.photos ?? []).map((p) =>
                                p.id === photo.id ? { ...p, caption: nextCap } : p
                              ),
                            });
                          }}
                          placeholder="Add photo caption (optional)..."
                          aria-label={`Caption for photograph ${idx + 1}`}
                          className="w-full rounded-lg border border-ink/30 bg-paper px-2 py-1 text-[11px] text-ink"
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div>
                  <label htmlFor="civic-evidence-notes" className="block text-xs font-semibold text-ink mb-1">
                    Additional Evidence Notes (Landmark / Hazard Measurements)
                  </label>
                  <textarea
                    id="civic-evidence-notes"
                    rows={2}
                    value={draft.evidence_notes ?? ''}
                    onChange={(e) => patchDraft({ evidence_notes: e.target.value })}
                    placeholder="e.g., ~2 feet wide pothole near school gate; water stagnates every morning..."
                    className="w-full rounded-xl border border-ink/40 bg-surface px-3 py-2 text-xs text-ink focus:border-accent-royal focus:outline-none"
                  />
                </div>

                {lastAudio && (
                  <div className="rounded-lg border border-ink/25 bg-surface px-3 py-2 text-[11px] text-ink-muted flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Local voice evidence preserved: <strong className="text-ink">{lastAudio.durationSec.toFixed(1)}s</strong> ({lastAudio.mimeType}) — kept safely in IndexedDB; portal receives text &amp; images.
                    </span>
                    <audio controls src={lastAudio.url} className="h-8 w-full max-w-full sm:w-64" preload="metadata" />
                  </div>
                )}
              </fieldset>

              {/* Optional Reporter Contact */}
              <fieldset className="min-w-0 space-y-3 rounded-xl border border-ink/25 bg-paper p-4">
                <legend className="px-1.5 font-mono text-xs font-bold uppercase tracking-wider text-ink">
                  Contact Details (Optional)
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label htmlFor="civic-contact-name" className="block font-medium text-ink mb-1">
                      Full Name
                    </label>
                    <input
                      id="civic-contact-name"
                      type="text"
                      autoComplete="name"
                      value={draft.contact?.name ?? ''}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                contact: { ...(prev.contact ?? {}), name: e.target.value },
                              }
                            : prev
                        )
                      }
                      className="w-full rounded-xl border border-ink/60 bg-surface px-3 py-2 text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="civic-contact-phone" className="block font-medium text-ink mb-1">
                      Phone Number
                    </label>
                    <input
                      id="civic-contact-phone"
                      type="tel"
                      autoComplete="tel"
                      value={draft.contact?.phone ?? ''}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                contact: { ...(prev.contact ?? {}), phone: e.target.value },
                              }
                            : prev
                        )
                      }
                      className="w-full rounded-xl border border-ink/60 bg-surface px-3 py-2 text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="civic-contact-email" className="block font-medium text-ink mb-1">
                      Email (Optional)
                    </label>
                    <input
                      id="civic-contact-email"
                      type="email"
                      autoComplete="email"
                      value={draft.contact?.email ?? ''}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                contact: { ...(prev.contact ?? {}), email: e.target.value },
                              }
                            : prev
                        )
                      }
                      className="w-full rounded-xl border border-ink/60 bg-surface px-3 py-2 text-ink"
                    />
                  </div>
                </div>
              </fieldset>

              {/* Step 3: Authority Resolution & Disambiguation */}
              <div className="rounded-2xl border-[1.5px] border-ink bg-lavender/75 p-4 sm:p-5 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                      3. Responsible Authority Resolution
                    </div>
                    <h3 data-testid="primary-authority-heading" className="text-sm font-bold text-ink mt-0.5">
                      {primaryAuth
                        ? `${primaryAuth.name} (${primaryAuth.typeLabel})`
                        : 'Authority Needs Confirmation — Select Responsible Body'}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2">
                    {authRes && (
                      <span
                        className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                          authRes.confidence === 'high'
                            ? 'border-accent-teal bg-[#E6F4F0] text-[#0B534B]'
                            : 'border-amber-700 bg-amber-100 text-amber-950'
                        }`}
                      >
                        {authRes.confidence} confidence
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowAuthorityChooser((v) => !v)}
                      className="csss-pill bg-surface px-3 py-1 font-medium text-ink hover:bg-paper"
                    >
                      {showAuthorityChooser ? 'Hide Options' : 'Change / Confirm Authority'}
                    </button>
                  </div>
                </div>

                {authRes?.reasons.map((r, i) => (
                  <p key={i} className="text-ink-muted">
                    • {r}
                  </p>
                ))}

                {authRes?.warnings.map((w, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-2 rounded-xl border border-amber-700/60 bg-amber-50 px-3 py-2 text-amber-950"
                  >
                    <Icon icon={Alert02Icon} className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                    <span>{w}</span>
                  </div>
                ))}

                {primaryAuth && (
                  <div className="rounded-xl border border-ink/30 bg-paper p-3 space-y-1 text-[11px]">
                    <div>
                      <strong>Verified Source:</strong> {primaryAuth.officialSourceNote}
                    </div>
                    {primaryAuth.portalAssignmentNote && (
                      <div className="text-ink-muted">{primaryAuth.portalAssignmentNote}</div>
                    )}
                    <div className="flex flex-wrap gap-3 pt-1 font-mono text-ink">
                      {primaryAuth.whatsappNumber && <span>WhatsApp: {primaryAuth.whatsappNumber}</span>}
                      {primaryAuth.helplineNumber && <span>Helpline: {primaryAuth.helplineNumber}</span>}
                      {primaryAuth.officialEmail && <span>Email: {primaryAuth.officialEmail}</span>}
                    </div>
                  </div>
                )}

                {/* Candidate Chooser when Ambiguous / Medium / Unresolved or user requested */}
                {(showAuthorityChooser || authRes?.needsConfirmation) && authRes && (
                  <fieldset className="min-w-0 rounded-xl border-[1.5px] border-ink bg-paper p-3.5 space-y-2">
                    <legend className="px-1 font-mono text-[11px] font-bold text-ink">
                      {authRes.ambiguityQuestion ?? 'Confirm Responsible Local Body / Authority'}
                    </legend>
                    <div className="space-y-2">
                      {authRes.candidateAuthorities.map((cand) => {
                        const checked =
                          (authRes.selectedAuthorityId ?? authRes.primaryAuthority?.id) === cand.id &&
                          Boolean(authRes.confirmedByUser || !authRes.needsConfirmation);
                        return (
                          <label
                            key={cand.id}
                            className={`flex items-start gap-2.5 rounded-xl border p-2.5 cursor-pointer transition ${
                              checked
                                ? 'border-accent-teal bg-[#E6F4F0]'
                                : 'border-ink/30 bg-surface hover:bg-lavender/50'
                            }`}
                          >
                            <input
                              type="radio"
                              name="authority-candidate"
                              checked={checked}
                              onChange={() => handleRefreshAuthority(cand.id)}
                              className="mt-1"
                            />
                            <div className="space-y-0.5">
                              <div className="font-semibold text-ink">
                                {cand.name}{' '}
                                <span className="font-mono text-[10px] text-ink-muted">
                                  ({cand.typeLabel})
                                </span>
                              </div>
                              <div className="text-[11px] text-ink-muted">{cand.jurisdictionScope}</div>
                              <div className="font-mono text-[10px] text-ink-subtle">
                                {cand.officialSourceNote}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                )}

                {/* Separate Escalation Option (Gujarat SWAGAT) */}
                <div className="pt-1">
                  <button
                    type="button"
                    aria-expanded={showSwagatEscalation}
                    aria-controls="swagat-escalation-box"
                    onClick={() => setShowSwagatEscalation((v) => !v)}
                    className="font-mono text-[11px] underline text-ink-muted hover:text-ink"
                  >
                    {showSwagatEscalation
                      ? 'Hide State Escalation Option (Gujarat SWAGAT)'
                      : 'Need escalation later? View Gujarat SWAGAT escalation option'}
                  </button>

                  {showSwagatEscalation && authRes && (
                    <div
                      id="swagat-escalation-box"
                      className="mt-2 rounded-xl border border-ink/40 bg-paper p-3 space-y-1 text-[11px]"
                    >
                      <div className="font-bold text-ink">
                        {authRes.escalationOption.name} (Escalation Only — Not First-Line Default)
                      </div>
                      <p className="text-ink-muted">{authRes.escalationOption.officialSourceNote}</p>
                      <a
                        href={authRes.escalationOption.officialPortalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-block underline font-semibold text-accent-royal"
                      >
                        Open Gujarat SWAGAT Portal ({authRes.escalationOption.officialPortalUrl})
                      </a>
                    </div>
                  )}
                </div>
              </div>

              {validationError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border-[1.5px] border-accent-saffron bg-[#FDECEC] p-3 text-xs text-[#991B1B]"
                >
                  <Icon icon={Alert02Icon} className="h-4 w-4 shrink-0 mt-0.5 text-accent-saffron" />
                  <span>{validationError}</span>
                </div>
              )}

              {/* Explicit Confirmation Gate */}
              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-accent-teal px-5 py-2.5 text-xs font-bold text-white hover:bg-accent-tealHover shadow-crisp transition"
                >
                  <Icon icon={CheckmarkCircle02Icon} className="h-4 w-4" />
                  Confirm Details &amp; Prepare Submission Package
                </button>

                <button
                  type="button"
                  onClick={() => handleSaveDraftOnly(false)}
                  className="csss-pill inline-flex items-center gap-1.5 bg-surface px-4 py-2 text-xs font-medium text-ink hover:bg-lavender"
                >
                  <Icon icon={ClipboardIcon} className="h-3.5 w-3.5" />
                  Save Draft Locally
                </button>

                <button
                  type="button"
                  onClick={() => handleSaveDraftOnly(true)}
                  className="csss-pill inline-flex items-center gap-1.5 bg-surface px-4 py-2 text-xs font-medium text-ink hover:bg-lavender"
                >
                  <Icon icon={SentIcon} className="h-3.5 w-3.5 text-accent-royal" />
                  Queue Local Backup
                </button>
              </div>

              {statusMessage && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-start gap-2 rounded-xl border border-accent-teal/60 bg-[#E6F4F0] p-3 text-xs text-[#0B534B]"
                >
                  <Icon
                    icon={CheckmarkCircle02Icon}
                    className="h-4 w-4 shrink-0 mt-0.5 text-accent-teal"
                  />
                  <span>{statusMessage}</span>
                </div>
              )}
            </form>
          )}
        </section>
      </div>

      {/* Step 4: Confirmed Submission Package, Official Portal Handoff & Lifecycle Tracking */}
      {draft && draft.confirmed_by_user && summaryPkg && mailtoPkg && waPkg && (
        <section
          id="civic-stage-4"
          aria-label="Submission Package and Official Portal Handoff"
          className="csss-lavender-zone min-w-0 w-full overflow-x-hidden p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                4. Verified Submission Package &amp; Guided Handoff
              </span>
              <h2 className="text-lg font-extrabold text-ink">
                Ready for {summaryPkg.authorityName}
              </h2>
            </div>
            <span className="rounded-full border border-ink bg-paper px-3 py-1 font-mono text-xs font-semibold text-ink">
              Lifecycle: {(draft.lifecycle_status ?? 'ready_to_submit').replace(/_/g, ' ')}
            </span>
          </div>

          <CivicFollowUpCard
            draft={draft}
            summaryPkg={summaryPkg}
            prefs={prefs}
            isOffline={isOffline}
            sarvamTtsConfigured={sarvamTtsConfigured}
            onStatusNote={(msg) => setCopyMessage(msg)}
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Portal Guided Handoff Card */}
            <div className="csss-frame p-4 sm:p-5 space-y-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-ink">Official Portal Guided Handoff</h3>
                {summaryPkg.officialPortalUrl && (
                  <a
                    href={summaryPkg.officialPortalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      transitionLifecycle(
                        'portal_opened',
                        `Opened ${summaryPkg.officialPortalUrl} in new tab (manual portal submit still required)`,
                        { portal_opened_at: new Date().toISOString() }
                      )
                    }
                    className="csss-pill inline-flex items-center gap-1.5 bg-accent-royal px-4 py-2 font-semibold text-white hover:bg-accent-royalHover shadow-crisp-sm"
                  >
                    Open Official Complaint Portal
                  </a>
                )}
              </div>

              {!summaryPkg.officialPortalUrl && summaryPkg.mobileAppUrl && (
                <div className="rounded-xl border border-ink/30 bg-lavender/50 p-3 space-y-1.5">
                  <div className="font-semibold text-ink">
                    Official Mobile App: {summaryPkg.mobileAppName}
                  </div>
                  <a
                    href={summaryPkg.mobileAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      transitionLifecycle(
                        'portal_opened',
                        `Opened ${summaryPkg.mobileAppUrl} for manual mobile app submission`,
                        { portal_opened_at: new Date().toISOString() }
                      )
                    }
                    className="inline-block underline font-semibold text-accent-royal"
                  >
                    {summaryPkg.mobileAppUrl}
                  </a>
                </div>
              )}

              <div className="rounded-xl border border-ink/25 bg-paper p-3 space-y-1">
                <div>
                  <strong>Why Selected:</strong> {summaryPkg.authorityReason}
                </div>
                <div>
                  <strong>Official Source:</strong> {summaryPkg.officialSourceNote}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] font-bold uppercase text-ink">
                    Required Portal Fields &amp; Prepared Values
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyText('Prepared Email Subject & Body', `${summaryPkg.subject}\n\n${summaryPkg.emailBody}`)}
                    className="underline font-semibold text-accent-royal"
                  >
                    Copy Subject &amp; Body
                  </button>
                </div>
                <div className="rounded-xl border border-ink/30 bg-surface divide-y divide-ink/15">
                  {summaryPkg.portalChecklist.map((row) => (
                    <div key={row.field} className="px-3 py-2 flex flex-col sm:flex-row sm:justify-between gap-1">
                      <span className="font-semibold text-ink">{row.field}</span>
                      <span className="text-ink-muted sm:text-right">{row.value}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-start gap-2 rounded-xl border border-amber-700/50 bg-amber-50 p-2.5 text-[11px] text-amber-950">
                <Icon icon={InformationCircleIcon} className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                <span>
                  Opening an official website does <strong>not</strong> mark your complaint as
                  Submitted. Complete the submission on the official portal and record your
                  acknowledgement number in the tracker on the right.
                </span>
              </div>
            </div>

            {/* Downloads, Email (.eml + mailto honesty), WhatsApp & 3-Language Summary */}
            <div className="csss-frame p-4 sm:p-5 space-y-4 text-xs">
              <h3 className="text-sm font-bold text-ink">
                Submission Package Downloads &amp; Messaging Handoff
              </h3>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={packageBusy}
                  onClick={handleDownloadPdf}
                  className="csss-pill inline-flex items-center gap-1.5 bg-ink px-4 py-2 font-semibold text-cream hover:opacity-90 disabled:opacity-50"
                >
                  <Icon icon={Download01Icon} className="h-4 w-4" />
                  Download Complaint PDF
                </button>

                <button
                  type="button"
                  disabled={packageBusy}
                  onClick={handleDownloadZip}
                  className="csss-pill inline-flex items-center gap-1.5 bg-surface px-4 py-2 font-semibold text-ink hover:bg-lavender disabled:opacity-50"
                >
                  <Icon icon={Download01Icon} className="h-4 w-4 text-accent-teal" />
                  Download Evidence Package (.zip)
                </button>

                <button
                  type="button"
                  onClick={handleDownloadEml}
                  className="csss-pill inline-flex items-center gap-1.5 bg-surface px-4 py-2 font-semibold text-ink hover:bg-lavender"
                >
                  <Icon icon={Download01Icon} className="h-4 w-4 text-accent-royal" />
                  Download .eml Draft ({photos.length} Photo Attachment{photos.length === 1 ? '' : 's'})
                </button>
              </div>

              <div className="rounded-xl border border-ink/25 bg-paper p-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={mailtoPkg.href}
                    className="csss-pill inline-flex items-center gap-1.5 bg-surface px-3.5 py-1.5 font-medium text-ink hover:bg-lavender"
                  >
                    Open Email App (mailto:)
                  </a>
                  <a
                    href={waPkg.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="csss-pill inline-flex items-center gap-1.5 bg-[#E6F4F0] border-accent-teal px-3.5 py-1.5 font-semibold text-[#0B534B] hover:opacity-90"
                  >
                    WhatsApp Handoff {waPkg.numberLabel ? `(${waPkg.numberLabel})` : ''}
                  </a>
                  <button
                    type="button"
                    onClick={() => handleCopyText('WhatsApp Message', waPkg.text)}
                    className="csss-pill bg-surface px-3 py-1.5 font-medium text-ink-muted hover:text-ink"
                  >
                    Copy WhatsApp Text
                  </button>
                </div>
                <p className="text-[11px] text-ink-muted">{mailtoPkg.attachmentLimitationNote}</p>
              </div>

              {copyMessage && (
                <div role="status" aria-live="polite" className="font-mono text-[11px] text-[#0B534B]">
                  {copyMessage}
                </div>
              )}

              {/* Preview Prepared Texts */}
              <div className="space-y-2">
                <div className="rounded-xl border border-ink/20 bg-surface p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-mono text-[10px] font-bold uppercase text-ink-subtle">
                      Official Gujarati Version
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        speakText(
                          draft.official_language_description || summaryPkg.officialGujaratiText,
                          'gu-IN',
                          {
                            allowCloudTts: prefs.allowCloudTts,
                            sarvamTtsConfigured,
                            isOffline,
                            preferredProvider: prefs.ttsProvider,
                            voiceProfile: prefs.voiceProfile ?? 'reference_v3',
                            speaker: prefs.voiceSpeaker,
                            pace: prefs.voicePace ?? 0.92,
                          }
                        ).then((r) => setCopyMessage(r.message))
                      }
                      className="inline-flex items-center gap-1 rounded-full border border-ink/40 bg-paper px-2.5 py-0.5 font-mono text-[10px] font-semibold text-ink hover:bg-lavender"
                    >
                      <Icon icon={VolumeHighIcon} className="h-3 w-3 text-accent-teal" />
                      Listen (Gujarati)
                    </button>
                  </div>
                  <pre className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-sans text-xs text-ink">
                    {summaryPkg.officialGujaratiText}
                  </pre>
                </div>
                <div className="rounded-xl border border-ink/20 bg-surface p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-mono text-[10px] font-bold uppercase text-ink-subtle">
                      English Version
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        speakText(
                          draft.translated_description || summaryPkg.englishText,
                          'en-IN',
                          {
                            allowCloudTts: prefs.allowCloudTts,
                            sarvamTtsConfigured,
                            isOffline,
                            preferredProvider: prefs.ttsProvider,
                            voiceProfile: prefs.voiceProfile ?? 'reference_v3',
                            speaker: prefs.voiceSpeaker,
                            pace: prefs.voicePace ?? 0.92,
                          }
                        ).then((r) => setCopyMessage(r.message))
                      }
                      className="inline-flex items-center gap-1 rounded-full border border-ink/40 bg-paper px-2.5 py-0.5 font-mono text-[10px] font-semibold text-ink hover:bg-lavender"
                    >
                      <Icon icon={VolumeHighIcon} className="h-3 w-3 text-accent-royal" />
                      Listen (English)
                    </button>
                  </div>
                  <pre className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-sans text-xs text-ink">
                    {summaryPkg.englishText}
                  </pre>
                </div>
              </div>
            </div>
          </div>

          {/* 8-State Complaint Lifecycle & Acknowledgement Tracker */}
          <div className="csss-frame p-4 sm:p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-ink">
                Complaint Lifecycle &amp; Manual Acknowledgement Tracking
              </h3>
              {draft.official_acknowledgement_number && (
                <span className="rounded-full border border-accent-teal bg-[#E6F4F0] px-3 py-1 font-mono font-bold text-[#0B534B]">
                  Ack #: {draft.official_acknowledgement_number}
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {LIFECYCLE_STEPS.map((st) => {
                const active = draft.lifecycle_status === st.status;
                return (
                  <span
                    key={st.status}
                    className={`rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold ${
                      active
                        ? 'border-ink bg-ink text-cream'
                        : 'border-ink/30 bg-surface text-ink-muted'
                    }`}
                  >
                    {st.label}
                  </span>
                );
              })}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
              <div className="space-y-2">
                <label htmlFor="civic-ack-number" className="block font-semibold text-ink">
                  Official Acknowledgement / Docket Number (Entered After Real Submission)
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    id="civic-ack-number"
                    type="text"
                    value={ackInput}
                    onChange={(e) => {
                      setAckInput(e.target.value);
                      setAckError(null);
                    }}
                    placeholder="e.g., VMC-2026-84721"
                    className="flex-1 min-w-[180px] rounded-xl border border-ink/60 bg-surface px-3 py-2 text-xs text-ink focus:border-accent-royal focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = ackInput.trim();
                      if (!clean) {
                        setAckError('Enter the real official acknowledgement/complaint ID first.');
                        return;
                      }
                      transitionLifecycle(
                        'acknowledgement_recorded',
                        `Recorded official acknowledgement ID ${clean}`,
                        {
                          official_acknowledgement_number: clean,
                          official_acknowledgement_date: new Date().toISOString(),
                        }
                      );
                    }}
                    className="csss-pill bg-accent-teal px-4 py-2 font-semibold text-white hover:bg-accent-tealHover"
                  >
                    Record Official Acknowledgement
                  </button>
                </div>
                {ackError && <p className="text-[11px] text-[#991B1B]">{ackError}</p>}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    transitionLifecycle(
                      'submitted_user_confirmed',
                      'User confirmed submission on official portal/channel',
                      { user_confirmed_submitted_at: new Date().toISOString() }
                    )
                  }
                  className="csss-pill bg-surface px-3.5 py-2 font-medium text-ink hover:bg-lavender"
                >
                  Confirm Submitted
                </button>
                <button
                  type="button"
                  onClick={() =>
                    transitionLifecycle('under_review', 'Marked Under Review by citizen')
                  }
                  className="csss-pill bg-surface px-3.5 py-2 font-medium text-ink hover:bg-lavender"
                >
                  Under Review
                </button>
                <button
                  type="button"
                  onClick={() =>
                    transitionLifecycle('resolved', 'Issue marked Resolved by citizen')
                  }
                  className="csss-pill bg-[#E6F4F0] border-accent-teal px-3.5 py-2 font-medium text-[#0B534B]"
                >
                  Mark Resolved
                </button>
                <button
                  type="button"
                  onClick={() =>
                    transitionLifecycle('reopened', 'Issue reopened by citizen for follow-up')
                  }
                  className="csss-pill bg-[#FDECEC] border-accent-saffron px-3.5 py-2 font-medium text-[#991B1B]"
                >
                  Reopen
                </button>
              </div>
            </div>

            {draft.tracking_history && draft.tracking_history.length > 0 && (
              <div className="rounded-xl border border-ink/20 bg-paper p-3 space-y-1">
                <div className="font-mono text-[10px] font-bold uppercase text-ink-subtle">
                  Audit Timeline
                </div>
                <ul className="space-y-1 text-[11px] text-ink-muted">
                  {draft.tracking_history.map((ev, i) => (
                    <li key={`${ev.timestamp}-${i}`}>
                      <span className="font-mono text-ink">
                        {new Date(ev.timestamp).toLocaleString()}
                      </span>{' '}
                      — <strong>{ev.status.replace(/_/g, ' ')}</strong>
                      {ev.note ? `: ${ev.note}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Saved Issues & Lifecycle Records */}
      <section className="csss-lavender-zone p-5 space-y-3">
        <h2 className="text-sm font-bold text-ink">
          Saved Civic Issue Reports ({savedComplaints.length})
        </h2>
        {savedComplaints.length === 0 ? (
          <div className="rounded-xl border border-dashed border-ink/40 bg-paper p-6 text-center text-xs text-ink-subtle">
            No civic issue drafts saved on this device yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {savedComplaints.map((comp) => (
              <div
                key={comp.complaint_id}
                className="rounded-xl border-[1.5px] border-ink/75 bg-paper p-4 text-xs space-y-2 shadow-crisp-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-bold text-ink">{comp.complaint_id}</span>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full border border-ink/40 bg-surface px-2.5 py-0.5 font-mono text-[10px] text-ink">
                      {(comp.lifecycle_status ?? comp.status).replace(/_/g, ' ')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setDraft(comp);
                        setAckInput(comp.official_acknowledgement_number ?? '');
                        setStatusMessage(`Loaded ${comp.complaint_id} into editor & tracker.`);
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-ink/40 bg-surface px-2.5 py-0.5 text-[11px] font-medium text-ink hover:bg-lavender"
                    >
                      <Icon icon={Edit02Icon} className="h-3 w-3" />
                      Open
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${comp.complaint_id}`}
                      onClick={async () => {
                        await deleteComplaint(comp.complaint_id);
                        if (draft?.complaint_id === comp.complaint_id) setDraft(null);
                        await refreshSavedComplaints();
                      }}
                      className="text-ink-subtle hover:text-red-700"
                    >
                      <Icon icon={Delete02Icon} className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <p className="font-semibold text-ink">
                  {comp.category.replace(/_/g, ' ')} · Priority: {comp.priority}
                </p>
                <p className="text-ink-muted line-clamp-2">{comp.description}</p>
                <div className="flex flex-wrap gap-2 text-[11px] text-ink-subtle">
                  {comp.authority_resolution?.primaryAuthority && (
                    <span>Authority: {comp.authority_resolution.primaryAuthority.shortName}</span>
                  )}
                  {comp.official_acknowledgement_number && (
                    <span className="font-mono text-[#0B534B] font-semibold">
                      Ack #: {comp.official_acknowledgement_number}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
