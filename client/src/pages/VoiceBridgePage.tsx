import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert02Icon,
  ArrowLeftRightIcon,
  ClipboardIcon,
  Delete02Icon,
  Download01Icon,
  Edit02Icon,
  HistoryIcon,
  InformationCircleIcon,
  Mic01Icon,
  RefreshIcon,
  Search01Icon,
  StopCircleIcon,
  VolumeHighIcon,
  VolumeMute01Icon,
} from '@hugeicons/core-free-icons';
import {
  SUPPORTED_LANGUAGES,
  getLanguageConfig,
  normalizeLanguageCode,
  toBcp47LanguageCode,
} from '@shared/languages.js';
import { VERIFIED_PHRASEBOOK } from '@shared/phrasebook.js';
import { resolveVoiceSpecForLanguage } from '@shared/voiceRegistry.js';
import type {
  CivicComplaint,
  OrchestrationResult,
  TranslationResult,
  VoiceBridgeTurn,
} from '@shared/types.js';
import { AudioBlobPlayer } from '../components/AudioBlobPlayer.tsx';
import { MicrophonePermissionHelp } from '../components/MicrophonePermissionHelp.tsx';
import {
  HeroDialogueIllustration,
  SpeakingWalkerCharacter,
} from '../components/react-bits/BolSetuCharacters.tsx';
import { ClickSpark } from '../components/react-bits/ClickSpark.tsx';
import { Magnet } from '../components/react-bits/Magnet.tsx';
import { Ripple } from '../components/react-bits/Ripple.tsx';
import { SplitText } from '../components/react-bits/SplitText.tsx';
import { Icon } from '../components/ui/Icon.tsx';
import {
  formatAudioDuration,
  useAudioRecorder,
  type RecordedAudio,
} from '../hooks/useAudioRecorder.ts';
import {
  orchestrateConversation,
  synthesizeSpeechWithSarvam,
  transcribeSavedAudioDurationAware,
  translateText,
} from '../services/apiClient.ts';
import {
  deleteConversation,
  listComplaints,
  listConversations,
  saveComplaint,
  saveConversation,
} from '../services/indexedDb.ts';
import { evaluateProviderDiagnostics } from '../services/providerDiagnostics.ts';
import { RealtimeSttClient } from '../services/realtimeSttClient.ts';
import { combineCommittedAndPartialSegments } from '../services/sharedSpeechEngine.ts';
import {
  getSpeechProviderInfo,
  startBrowserLiveRecognition,
} from '../services/speechRecognition.ts';
import {
  pauseSpeaking,
  playStoredAudioBlob,
  resumeSpeaking,
  speakText,
  stopSpeaking,
  type TtsSpeakResult,
} from '../services/tts.ts';
import {
  buildConversationRecordFromTurn,
  conversationRecordToTurn,
  createPendingTurn,
  finalizeAndTranslateTurn,
  resolveAutoDirectionForPair,
  translateOriginalToVariant,
} from '../services/voiceBridgeWorkflow.ts';
import type { ConversationRecord, UserPreferences } from '../types/storage.ts';

interface VoiceBridgePageProps {
  prefs: UserPreferences;
  onUpdatePrefs: (next: Partial<UserPreferences>) => void;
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
  onQueueChanged?: () => void;
}

interface BridgeTurn {
  record: ConversationRecord;
  turn: VoiceBridgeTurn;
  translationMeta: TranslationResult;
}

type ListenInChoice = 'original_audio' | 'original_language' | 'hi' | 'te' | 'gu' | 'en';

const LISTEN_IN_LANGUAGES: Array<{ value: 'hi' | 'te' | 'gu' | 'en'; label: string }> = [
  { value: 'hi', label: 'Hindi (हिन्दी)' },
  { value: 'te', label: 'Telugu (తెలుగు)' },
  { value: 'gu', label: 'Gujarati (ગુજરાતી)' },
  { value: 'en', label: 'English' },
];

const SESSION_RESET_KEY = 'bolsetu.bridgeSessionClearedAt';
const BAR_WEIGHTS = [0.45, 0.8, 1.0, 0.72, 0.52];

const WaveformBars: React.FC<{ active: boolean; level: number }> = ({ active, level }) => (
  <div aria-hidden="true" className="flex items-end gap-0.5 h-4">
    {BAR_WEIGHTS.map((weight, i) => {
      const scale = active ? Math.max(0.25, Math.min(1, level * 1.4 * weight)) : 0.25;
      return (
        <span
          key={i}
          className="w-1 h-4 origin-bottom rounded-full bg-accent-saffron transition-transform duration-100"
          style={{ transform: `scaleY(${scale.toFixed(2)})` }}
        />
      );
    })}
  </div>
);

function renderStatusPill(status: VoiceBridgeTurn['status']) {
  const styles: Record<VoiceBridgeTurn['status'], string> = {
    listening: 'bg-[#E6F4F0] text-[#0B534B] border-accent-teal',
    transcribing: 'bg-amber-100/80 text-amber-950 border-amber-700',
    translating: 'bg-[#E6E8FA] text-accent-royal border-accent-royal',
    speaking: 'bg-emerald-100 text-emerald-950 border-emerald-700',
    finalized: 'bg-paper text-ink-muted border-ink/30',
    failed: 'bg-[#FDECEC] text-[#991B1B] border-accent-saffron',
  };
  return (
    <span
      className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wide ${styles[status]}`}
    >
      {status}
    </span>
  );
}

export const VoiceBridgePage: React.FC<VoiceBridgePageProps> = ({
  prefs,
  onUpdatePrefs,
  isOffline,
  sarvamConfigured,
  sarvamSpeechConfigured,
  sarvamTtsConfigured,
  sarvamChatConfigured = false,
  sttModel = 'saaras:v4',
  translateModel = 'mayura:v1',
  ttsModel = 'bulbul:v4-flash',
  chatModel = 'sarvam-105b-conversations',
  ttsSpeakers,
  onQueueChanged,
}) => {
  const {
    permission,
    deviceState,
    activeDeviceLabel,
    recordingState,
    recording,
    durationSec,
    audioLevel,
    pcmStreamActive,
    pcmFramesSent,
    recordedAudio,
    error: micError,
    startRecording,
    stopRecording,
    flushPcm,
    clearRecording,
    checkPermission,
  } = useAudioRecorder();

  const langA = prefs.bridgeLangA && prefs.bridgeLangA !== 'auto' ? normalizeLanguageCode(prefs.bridgeLangA) : 'te';
  const langB = prefs.bridgeLangB && prefs.bridgeLangB !== 'auto' ? normalizeLanguageCode(prefs.bridgeLangB) : 'hi';

  const [turns, setTurns] = useState<BridgeTurn[]>([]);
  const [routedComplaints, setRoutedComplaints] = useState<Record<string, CivicComplaint>>({});
  const [liveTurn, setLiveTurn] = useState<VoiceBridgeTurn | null>(null);
  const [manualText, setManualText] = useState<string>('');
  const [manualSourceLang, setManualSourceLang] = useState<string>(langA);
  const [showManualDrawer, setShowManualDrawer] = useState<boolean>(false);
  const [voiceBanner, setVoiceBanner] = useState<string | null>(null);

  // Per-message "Listen in" selection (defaults to the turn's paired target language)
  const [listenInByTurn, setListenInByTurn] = useState<Record<string, ListenInChoice>>({});
  const [loadingVariantTurnId, setLoadingVariantTurnId] = useState<string | null>(null);

  const [sessionClearedAt, setSessionClearedAt] = useState<number>(() => {
    try {
      const saved = window.sessionStorage.getItem(SESSION_RESET_KEY);
      return saved ? Number(saved) || 0 : 0;
    } catch {
      return 0;
    }
  });

  const [translating, setTranslating] = useState<boolean>(false);
  const [retryingTurnId, setRetryingTurnId] = useState<string | null>(null);
  const [editingTurnId, setEditingTurnId] = useState<string | null>(null);
  const [editOriginal, setEditOriginal] = useState<string>('');
  const [editSourceLang, setEditSourceLang] = useState<string>('te');

  // Playback status
  const [ttsStatusMsg, setTtsStatusMsg] = useState<string | null>(null);
  const [activeTtsTurnId, setActiveTtsTurnId] = useState<string | null>(null);
  const [ttsPaused, setTtsPaused] = useState<boolean>(false);

  // History view state
  const [showHistory, setShowHistory] = useState<boolean>(false);
  const [allHistory, setAllHistory] = useState<ConversationRecord[]>([]);
  const [historySearch, setHistorySearch] = useState<string>('');
  const [historyTypeFilter, setHistoryTypeFilter] = useState<string>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Active live ASR session refs
  const realtimeClientRef = useRef<RealtimeSttClient | null>(null);
  const stopBrowserSpeechRef = useRef<(() => void) | null>(null);
  const activeTurnRef = useRef<VoiceBridgeTurn | null>(null);
  const pendingRestFallbackRef = useRef<{
    turnId: string;
    pairA: string;
    pairB: string;
  } | null>(null);
  const finalizedTurnLockRef = useRef<Set<string>>(new Set());

  const loadConversationsFromDb = useCallback(
    async (clearedThreshold: number = sessionClearedAt) => {
      const [items, complaintsList] = await Promise.all([
        listConversations().catch(() => []),
        listComplaints().catch(() => []),
      ]);
      const compMap: Record<string, CivicComplaint> = {};
      for (const c of complaintsList) {
        compMap[c.complaint_id] = c;
      }
      setRoutedComplaints(compMap);
      setAllHistory(items);

      // Latest first order: most recent turn appears immediately below Tap to Speak
      const bridgeItems = items
        .filter((c) => {
          if (c.conversationType !== 'voice_bridge') return false;
          const ts = Date.parse(c.timestamp) || 0;
          return ts >= clearedThreshold;
        })
        .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0))
        .slice(0, 40)
        .map((record) => ({
          record,
          turn: conversationRecordToTurn(record),
          translationMeta: {
            originalText: record.originalTranscript,
            translatedText: record.translatedTranscript,
            sourceLanguage: record.sourceLanguage,
            targetLanguage: record.targetLanguage,
            detectedLanguage: record.detectedLanguage,
            provider: record.provider,
            translated: record.processingStatus !== 'untranslated',
            exactMatch:
              normalizeLanguageCode(record.sourceLanguage) ===
              normalizeLanguageCode(record.targetLanguage),
            preservedEntities: record.preservedEntities,
            missingEntities: record.missingEntities,
            requiresConfirmation: record.requiresConfirmation,
          },
        }));
      setTurns(bridgeItems);
    },
    [sessionClearedAt]
  );

  useEffect(() => {
    setManualSourceLang(langA);
  }, [langA]);

  useEffect(() => {
    loadConversationsFromDb(sessionClearedAt);
  }, [loadConversationsFromDb, sessionClearedAt]);

  useEffect(() => {
    return () => {
      realtimeClientRef.current?.stop();
      stopBrowserSpeechRef.current?.();
      stopSpeaking();
    };
  }, []);

  const speechProviderInfo = getSpeechProviderInfo({
    providerId: prefs.speechProvider,
    isOffline,
    sarvamSpeechConfigured,
    allowCloudSpeech: prefs.allowCloudSpeech,
  });

  const playTargetAudioBlob = useCallback(
    async (
      turnId: string,
      blob: Blob,
      langCode: string,
      meta?: { mimeType?: string; speaker?: string; model?: string }
    ): Promise<TtsSpeakResult> => {
      setTtsPaused(false);
      const langName = getLanguageConfig(langCode)?.name ?? langCode;
      setTtsStatusMsg(`Playing ${langName} voice...`);
      const res = await playStoredAudioBlob(
        blob,
        toBcp47LanguageCode(langCode),
        meta,
        {
          onStart: () => {
            setActiveTtsTurnId(turnId);
            setTtsPaused(false);
          },
          onEnd: () => {
            setActiveTtsTurnId(null);
            setTtsPaused(false);
          },
          onError: (msg) => {
            setTtsStatusMsg(msg);
            setActiveTtsTurnId(null);
            setTtsPaused(false);
          },
        }
      );
      setTtsStatusMsg(res.message);
      if (!res.played) setActiveTtsTurnId(null);
      return res;
    },
    []
  );

  const handlePlaySpeech = useCallback(
    async (turnId: string, text: string, targetLanguage: string): Promise<TtsSpeakResult> => {
      setTtsPaused(false);
      const langName = getLanguageConfig(targetLanguage)?.name ?? targetLanguage;
      setTtsStatusMsg(`Preparing ${langName} voice...`);
      const res = await speakText(text, targetLanguage, {
        allowCloudTts: prefs.allowCloudTts,
        sarvamTtsConfigured,
        isOffline,
        preferredProvider: prefs.ttsProvider,
        voiceProfile: prefs.voiceProfile ?? 'reference_v3',
        speaker: prefs.voiceSpeaker,
        pace: prefs.voicePace ?? 0.92,
        onStart: () => {
          setActiveTtsTurnId(turnId);
          setTtsPaused(false);
        },
        onEnd: () => {
          setActiveTtsTurnId(null);
          setTtsPaused(false);
        },
        onError: (msg) => {
          setTtsStatusMsg(msg);
          setActiveTtsTurnId(null);
          setTtsPaused(false);
        },
      });
      setTtsStatusMsg(res.message);
      if (!res.played) {
        setActiveTtsTurnId(null);
      }
      return res;
    },
    [
      isOffline,
      prefs.allowCloudTts,
      prefs.ttsProvider,
      prefs.voicePace,
      prefs.voiceProfile,
      prefs.voiceSpeaker,
      sarvamTtsConfigured,
    ]
  );

  const commitCompletedUtterance = useCallback(
    async (params: {
      id: string;
      pairA: string;
      pairB: string;
      explicitSourceLanguage?: string;
      originalText: string;
      detectedLanguage?: string;
      languageProbability?: number;
      transcriptionProvider: string;
      audio?: RecordedAudio | null;
    }) => {
      const clean = params.originalText.trim();
      if (!clean) return;
      if (finalizedTurnLockRef.current.has(params.id)) return;
      finalizedTurnLockRef.current.add(params.id);

      setTranslating(true);
      const direction = params.explicitSourceLanguage
        ? (() => {
            const srcNorm = normalizeLanguageCode(params.explicitSourceLanguage);
            const tgtNorm = srcNorm === params.pairB ? params.pairA : params.pairB;
            return {
              sourceLanguage: toBcp47LanguageCode(srcNorm),
              targetLanguage: toBcp47LanguageCode(tgtNorm),
              speaker: (srcNorm === params.pairB ? 'B' : 'A') as 'A' | 'B',
              detectedLanguage: toBcp47LanguageCode(srcNorm),
              isCodeMixed: false,
              confident: true,
            };
          })()
        : resolveAutoDirectionForPair({
            langA: params.pairA,
            langB: params.pairB,
            detectedLanguage: params.detectedLanguage,
            languageProbability: params.languageProbability,
            transcriptText: clean,
          });

      setLiveTurn((prev) =>
        prev && prev.id === params.id
          ? {
              ...prev,
              speaker: direction.speaker,
              sourceLanguage: direction.sourceLanguage,
              targetLanguage: direction.targetLanguage,
              originalText: clean,
              detectedLanguage: direction.detectedLanguage,
              languageProbability: params.languageProbability,
              isCodeMixed: direction.isCodeMixed,
              status: 'translating',
            }
          : prev
      );

      try {
        let orchestrationOutcome: OrchestrationResult | null = null;
        // Default strictly remains Two-Way Interpreter (Part A)
        const useOrchestrator = prefs.bridgeOrchestratorMode === 'auto';

        const result = await finalizeAndTranslateTurn(
          {
            id: params.id,
            speaker: direction.speaker,
            configuredSourceLanguage: direction.sourceLanguage,
            targetLanguage: direction.targetLanguage,
            originalText: clean,
            detectedLanguage: direction.detectedLanguage,
            transcriptionProvider: params.transcriptionProvider,
            preferredTtsProvider:
              !isOffline && sarvamTtsConfigured && prefs.allowCloudTts
                ? 'sarvam_bulbul'
                : 'browser_tts',
            allowCloudTranslation: prefs.allowCloudTranslation,
            isOffline,
          },
          {
            translateFn: async (trParams) => {
              if (!useOrchestrator) {
                return translateText(trParams);
              }
              const orch = await orchestrateConversation({
                text: trParams.text,
                sourceLanguage: trParams.sourceLanguage,
                targetLanguage: trParams.targetLanguage,
                mode: 'auto',
                allowCloudTranslation: trParams.allowCloud,
                allowCloudReasoning: prefs.allowCloudReasoning,
                isOffline: trParams.isOffline,
                localComplaints: Object.values(routedComplaints),
              });
              orchestrationOutcome = orch;
              return orch.translation;
            },
          }
        );

        let createdCivicDraftId: string | undefined;
        const orchRes = orchestrationOutcome as OrchestrationResult | null;
        if (
          orchRes?.capability === 'civic_help' &&
          orchRes.civicAnalysis?.complaint
        ) {
          await saveComplaint(orchRes.civicAnalysis.complaint);
          createdCivicDraftId = orchRes.civicAnalysis.complaint.complaint_id;
          onQueueChanged?.();
          setVoiceBanner(
            orchRes.assistantReplyTranslated ??
              orchRes.assistantReplyOriginal ??
              `Routed utterance to Civic Issue draft ${createdCivicDraftId}.`
          );
        } else if (!direction.confident) {
          setVoiceBanner(
            'Low language-detection confidence for this utterance. Verify or adjust the detected language below if needed.'
          );
        }

        let actualTtsProvider = result.turn.ttsProvider;
        let ttsAudioBlob: Blob | undefined;
        let ttsAudioMimeType: string | undefined;
        let ttsSpeaker: string | undefined;
        let ttsModelUsed: string | undefined;

        if (prefs.autoPlayTts && result.translationMeta.translated) {
          setLiveTurn({ ...result.turn, status: 'speaking' });
          const ttsRes = await handlePlaySpeech(
            result.turn.id,
            result.turn.translatedText,
            result.turn.targetLanguage
          );
          actualTtsProvider = ttsRes.provider;
          ttsAudioBlob = ttsRes.audioBlob;
          ttsAudioMimeType = ttsRes.audioMimeType;
          ttsSpeaker = ttsRes.speaker;
          ttsModelUsed = ttsRes.model;
        }

        const completedTurn: VoiceBridgeTurn = {
          ...result.turn,
          languageProbability: params.languageProbability,
          isCodeMixed: direction.isCodeMixed,
          ttsProvider: actualTtsProvider,
          ttsSpeaker,
          ttsModel: ttsModelUsed,
          orchestratorRoute: orchRes?.capability ?? 'interpreter',
        };

        const record = buildConversationRecordFromTurn({
          turn: completedTurn,
          translationMeta: result.translationMeta,
          audio: params.audio ?? null,
          ttsAudioBlob,
          ttsAudioMimeType,
          civicDraftId: createdCivicDraftId,
          saveAudioLocally: prefs.saveAudioLocally,
        });

        await saveConversation(record);
        setListenInByTurn((prev) => ({
          ...prev,
          [record.id]: (normalizeLanguageCode(record.targetLanguage) as ListenInChoice) || 'hi',
        }));
        await loadConversationsFromDb();
        setLiveTurn(null);
        activeTurnRef.current = null;
      } finally {
        setTranslating(false);
      }
    },
    [
      handlePlaySpeech,
      isOffline,
      loadConversationsFromDb,
      onQueueChanged,
      prefs.allowCloudReasoning,
      prefs.allowCloudTranslation,
      prefs.allowCloudTts,
      prefs.autoPlayTts,
      prefs.bridgeOrchestratorMode,
      prefs.saveAudioLocally,
      routedComplaints,
      sarvamTtsConfigured,
    ]
  );

  // REST short-recording fallback effect
  useEffect(() => {
    const pending = pendingRestFallbackRef.current;
    if (!pending || recordingState !== 'stopped') return;
    if (!recordedAudio || recordedAudio.byteSize === 0) {
      pendingRestFallbackRef.current = null;
      setLiveTurn((prev) =>
        prev ? { ...prev, status: 'failed', error: 'No non-zero audio captured.' } : null
      );
      return;
    }

    pendingRestFallbackRef.current = null;
    let cancelled = false;

    const runRestStt = async () => {
      setLiveTurn((prev) => (prev ? { ...prev, status: 'transcribing' } : null));
      setVoiceBanner(
        recordedAudio.durationSec > 30
          ? `Clip is ${Math.round(recordedAudio.durationSec)}s (>30s) — routing to Sarvam Batch STT...`
          : 'Transcribing short clip via Sarvam Saaras v4 REST fallback...'
      );
      const res = await transcribeSavedAudioDurationAware({
        blob: recordedAudio.blob,
        mimeType: recordedAudio.mimeType,
        durationSec: recordedAudio.durationSec,
        languageCode: 'unknown',
        allowCloud: prefs.allowCloudSpeech,
        isOffline,
        mode: prefs.sttMode,
      });
      if (cancelled) return;

      if (res.success && res.transcript) {
        setVoiceBanner(null);
        await commitCompletedUtterance({
          id: pending.turnId,
          pairA: pending.pairA,
          pairB: pending.pairB,
          originalText: res.transcript,
          detectedLanguage: res.detectedLanguage || res.languageCode,
          transcriptionProvider:
            res.routeUsed === 'batch' ? 'sarvam_saaras_batch' : 'sarvam_saaras_rest',
          audio: recordedAudio,
        });
      } else {
        setVoiceBanner(
          res.error ??
            'REST transcription failed. Type or correct transcript manually in the drawer.'
        );
        setLiveTurn((prev) =>
          prev
            ? {
                ...prev,
                status: 'failed',
                error: res.error ?? 'Speech recognition returned no transcript.',
              }
            : null
        );
      }
    };

    runRestStt();
    return () => {
      cancelled = true;
    };
  }, [
    commitCompletedUtterance,
    isOffline,
    prefs.allowCloudSpeech,
    prefs.sttMode,
    recordedAudio,
    recordingState,
  ]);

  const stopActiveSpeechEngine = useCallback(async () => {
    flushPcm();
    if (realtimeClientRef.current) {
      realtimeClientRef.current.stop();
      realtimeClientRef.current = null;
    }
    if (stopBrowserSpeechRef.current) {
      stopBrowserSpeechRef.current();
      stopBrowserSpeechRef.current = null;
    }
    await stopRecording();
  }, [flushPcm, stopRecording]);

  const handleToggleMicrophone = async () => {
    if (recording) {
      await handleEndTurn();
      return;
    }

    setVoiceBanner(null);
    setTtsStatusMsg(null);
    stopSpeaking();

    const pairASnap = langA;
    const pairBSnap = langB;

    const pendingTurn = createPendingTurn({
      speaker: 'A',
      sourceLanguage: 'auto',
      targetLanguage: toBcp47LanguageCode(pairBSnap),
      transcriptionProvider: prefs.speechProvider,
      translationProvider:
        !isOffline && sarvamConfigured && prefs.allowCloudTranslation ? 'sarvam' : 'local_demo',
      ttsProvider:
        !isOffline && sarvamTtsConfigured && prefs.allowCloudTts ? 'sarvam_bulbul' : 'browser_tts',
    });

    activeTurnRef.current = pendingTurn;
    setLiveTurn(pendingTurn);

    // 1) Sarvam Saaras v4 Realtime AudioWorklet -> WebSocket /ws/speech with AUTO language identification
    if (prefs.speechProvider === 'sarvam_realtime' && speechProviderInfo.available) {
      const committedSegments: string[] = [];
      const wsClient = new RealtimeSttClient();
      realtimeClientRef.current = wsClient;

      try {
        await wsClient.connect(
          {
            languageCode: 'auto',
            mode: prefs.sttMode,
            streamType: 'balanced',
            endpointing: 'vad',
            allowCloud: true,
          },
          {
            onPartial: (transcript, detectedLanguage) => {
              const cur = activeTurnRef.current;
              if (!cur) return;
              const combined = combineCommittedAndPartialSegments(committedSegments, transcript);
              const resolved = resolveAutoDirectionForPair({
                langA: pairASnap,
                langB: pairBSnap,
                detectedLanguage,
                transcriptText: combined,
              });
              const next: VoiceBridgeTurn = {
                ...cur,
                speaker: resolved.speaker,
                sourceLanguage: resolved.sourceLanguage,
                targetLanguage: resolved.targetLanguage,
                originalText: combined,
                detectedLanguage: resolved.detectedLanguage,
                isCodeMixed: resolved.isCodeMixed,
                status: 'transcribing',
              };
              activeTurnRef.current = next;
              setLiveTurn(next);
            },
            onFinal: async (transcript, detectedLanguage, languageProbability) => {
              if (!transcript.trim()) return;
              committedSegments.push(transcript.trim());
              const fullText = combineCommittedAndPartialSegments(committedSegments, '');
              const curId = activeTurnRef.current?.id ?? pendingTurn.id;
              wsClient.stop();
              realtimeClientRef.current = null;
              // Always await MediaRecorder stop so original audioBlob is saved!
              const capturedAudio = await stopRecording();
              await commitCompletedUtterance({
                id: curId,
                pairA: pairASnap,
                pairB: pairBSnap,
                originalText: fullText,
                detectedLanguage,
                languageProbability,
                transcriptionProvider: `sarvam_saaras_realtime:${prefs.sttMode}`,
                audio: capturedAudio,
              });
            },
            onError: (_code, msg, recoverable) => {
              setVoiceBanner(msg);
              if (!recoverable) {
                setLiveTurn((prev) =>
                  prev ? { ...prev, status: 'failed', error: msg } : null
                );
              }
            },
            onClose: () => {
              realtimeClientRef.current = null;
            },
          }
        );

        const started = await startRecording({
          saveAudioBlob: prefs.saveAudioLocally,
          deviceId: prefs.preferredInputDeviceId,
          onPcmFrame: (pcmBuf) => {
            wsClient.sendPcmFrame(pcmBuf);
          },
        });
        if (!started) {
          wsClient.stop();
          realtimeClientRef.current = null;
          setLiveTurn(null);
          activeTurnRef.current = null;
        }
        return;
      } catch (err) {
        wsClient.stop();
        realtimeClientRef.current = null;
        const msg = err instanceof Error ? err.message : 'Unable to connect realtime speech stream.';
        setVoiceBanner(`${msg} You can retry, switch to REST fallback, or type manually below.`);
        setLiveTurn({ ...pendingTurn, status: 'failed', error: msg });
        return;
      }
    }

    // 2) Short-recording REST fallback (also supports auto LID!)
    if (prefs.speechProvider === 'sarvam_saaras' && speechProviderInfo.available) {
      pendingRestFallbackRef.current = {
        turnId: pendingTurn.id,
        pairA: pairASnap,
        pairB: pairBSnap,
      };
      const started = await startRecording({
        saveAudioBlob: true,
        deviceId: prefs.preferredInputDeviceId,
      });
      if (!started) {
        pendingRestFallbackRef.current = null;
        setLiveTurn(null);
        activeTurnRef.current = null;
      } else {
        setVoiceBanner('Recording short clip for Sarvam Saaras v4 REST auto-detect...');
      }
      return;
    }

    // 3) Browser SpeechRecognition fallback
    if (prefs.speechProvider === 'browser_speech' && speechProviderInfo.available) {
      const started = await startRecording({ saveAudioBlob: prefs.saveAudioLocally });
      if (!started) {
        setLiveTurn(null);
        activeTurnRef.current = null;
        return;
      }

      let latestText = '';
      stopBrowserSpeechRef.current = startBrowserLiveRecognition(pairASnap, {
        onInterimTranscript: (text) => {
          latestText = text;
          const next: VoiceBridgeTurn = {
            ...pendingTurn,
            originalText: text,
            status: 'transcribing',
          };
          activeTurnRef.current = next;
          setLiveTurn(next);
        },
        onFinalTranscript: (text) => {
          latestText = text;
          const next: VoiceBridgeTurn = {
            ...pendingTurn,
            originalText: text,
            status: 'transcribing',
          };
          activeTurnRef.current = next;
          setLiveTurn(next);
        },
        onError: (msg) => {
          setVoiceBanner(msg);
          setLiveTurn((prev) => (prev ? { ...prev, status: 'failed', error: msg } : null));
        },
        onEnd: async () => {
          stopBrowserSpeechRef.current = null;
          if (latestText.trim()) {
            const capturedAudio = await stopRecording();
            await commitCompletedUtterance({
              id: pendingTurn.id,
              pairA: pairASnap,
              pairB: pairBSnap,
              originalText: latestText,
              transcriptionProvider: 'browser_speech',
              audio: capturedAudio,
            });
          }
        },
      });
      return;
    }

    // 4) Local audio capture only
    const started = await startRecording({ saveAudioBlob: prefs.saveAudioLocally });
    if (!started) {
      setLiveTurn(null);
      activeTurnRef.current = null;
      return;
    }
    setShowManualDrawer(true);
    setVoiceBanner(
      speechProviderInfo.honestNote + ' Enter or choose a phrase manually after stopping.'
    );
  };

  const handleEndTurn = async () => {
    const active = activeTurnRef.current;
    if (realtimeClientRef.current) {
      flushPcm();
      const wsRef = realtimeClientRef.current;
      wsRef.endTurnGracefully();
      window.setTimeout(async () => {
        const capturedAudio = await stopRecording();
        wsRef.stop();
        if (realtimeClientRef.current === wsRef) {
          realtimeClientRef.current = null;
        }
        if (
          active &&
          activeTurnRef.current?.id === active.id &&
          activeTurnRef.current.originalText.trim()
        ) {
          await commitCompletedUtterance({
            id: active.id,
            pairA: langA,
            pairB: langB,
            originalText: activeTurnRef.current.originalText,
            detectedLanguage: activeTurnRef.current.detectedLanguage,
            transcriptionProvider: `sarvam_saaras_realtime:${prefs.sttMode}`,
            audio: capturedAudio,
          });
        } else if (activeTurnRef.current?.id === active?.id) {
          setLiveTurn(null);
          activeTurnRef.current = null;
        }
      }, 1400);
      return;
    }

    if (stopBrowserSpeechRef.current) {
      stopBrowserSpeechRef.current();
      stopBrowserSpeechRef.current = null;
      const capturedAudio = await stopRecording();
      if (active && active.originalText.trim()) {
        await commitCompletedUtterance({
          id: active.id,
          pairA: langA,
          pairB: langB,
          originalText: active.originalText,
          transcriptionProvider: 'browser_speech',
          audio: capturedAudio,
        });
      }
      return;
    }

    if (recording) {
      const capturedAudio = await stopRecording();
      if (manualText.trim() && !pendingRestFallbackRef.current) {
        await handleManualSubmit(capturedAudio);
        return;
      }
    } else if (manualText.trim()) {
      await handleManualSubmit(recordedAudio);
      return;
    }

    if (!pendingRestFallbackRef.current) {
      setLiveTurn(null);
      activeTurnRef.current = null;
    }
  };

  const handleManualSubmit = async (explicitAudio?: RecordedAudio | null) => {
    const clean = manualText.trim();
    if (!clean) return;
    const turnId = `VB-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const audioSnap = explicitAudio ?? recordedAudio;
    setManualText('');
    setLiveTurn({
      id: turnId,
      speaker: 'A',
      sourceLanguage: toBcp47LanguageCode(manualSourceLang),
      targetLanguage: toBcp47LanguageCode(manualSourceLang === langB ? langA : langB),
      originalText: clean,
      translatedText: '',
      transcriptionProvider: audioSnap ? 'manual_audio' : 'manual_text',
      translationProvider: 'pending',
      ttsProvider: prefs.ttsProvider,
      timestamp: Date.now(),
      status: 'translating',
    });

    await commitCompletedUtterance({
      id: turnId,
      pairA: langA,
      pairB: langB,
      explicitSourceLanguage: manualSourceLang === 'auto' ? undefined : manualSourceLang,
      originalText: clean,
      transcriptionProvider: audioSnap ? 'manual_audio' : 'manual_text',
      audio: audioSnap,
    });
    clearRecording();
  };

  const synthVariantAudio = useCallback(
    async (p: {
      text: string;
      languageCode: string;
      allowCloud: boolean;
      isOffline: boolean;
      preferredProvider: string;
    }) => {
      const profileId = prefs.voiceProfile ?? 'reference_v3';
      const resolvedSpec = resolveVoiceSpecForLanguage(p.languageCode, {
        voiceProfile: profileId,
        requestedSpeaker: prefs.voiceSpeaker,
        pace: prefs.voicePace ?? 0.92,
      });
      const ttsRes = await synthesizeSpeechWithSarvam({
        text: p.text,
        targetLanguage: resolvedSpec.languageCode,
        allowCloud: p.allowCloud,
        isOffline: p.isOffline,
        voiceProfile: profileId,
        speaker: resolvedSpec.speaker,
        pace: resolvedSpec.pace,
      });
      if (ttsRes.success && ttsRes.audioBase64) {
        const bin = atob(ttsRes.audioBase64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
        return {
          ...ttsRes,
          audioBlob: new Blob([bytes], { type: ttsRes.mimeType ?? 'audio/wav' }),
        };
      }
      return ttsRes;
    },
    [prefs.voicePace, prefs.voiceProfile, prefs.voiceSpeaker]
  );

  const handleSelectListenIn = async (item: BridgeTurn, choice: ListenInChoice) => {
    const { record } = item;
    setListenInByTurn((prev) => ({ ...prev, [record.id]: choice }));
    stopSpeaking();
    setTtsPaused(false);

    if (choice === 'original_audio') {
      if (record.audioBlob && record.audioBlob.size > 0) {
        await playTargetAudioBlob(record.id, record.audioBlob, record.sourceLanguage, {
          mimeType: record.audioMimeType,
          speaker: 'Original Mic Recording',
          model: 'Original Mic Recording',
        });
      } else {
        setTtsStatusMsg(
          'Original mic recording blob was not saved for this turn (check "Save audio locally" in Settings).'
        );
      }
      return;
    }

    if (choice === 'original_language') {
      const srcNorm = normalizeLanguageCode(record.sourceLanguage);
      const existingOrigVariant = record.variants?.[srcNorm];
      if (existingOrigVariant?.ttsAudioBlob && existingOrigVariant.ttsAudioBlob.size > 0) {
        await playTargetAudioBlob(record.id, existingOrigVariant.ttsAudioBlob, srcNorm, {
          mimeType: existingOrigVariant.ttsAudioMimeType,
          speaker: existingOrigVariant.ttsSpeaker,
          model: existingOrigVariant.ttsModel,
        });
        return;
      }

      setLoadingVariantTurnId(record.id);
      try {
        const res = await translateOriginalToVariant(
          {
            record,
            targetLanguage: srcNorm,
            allowCloudTranslation: prefs.allowCloudTranslation,
            allowCloudTts: prefs.allowCloudTts,
            isOffline,
            ttsProvider: prefs.ttsProvider,
            forceRegenerateAudio: true,
          },
          {
            translateFn: translateText,
            synthesizeTtsFn: synthVariantAudio,
          }
        );
        await saveConversation(res.updatedRecord);
        await loadConversationsFromDb();
        if (res.variant.ttsAudioBlob && res.variant.ttsAudioBlob.size > 0) {
          await playTargetAudioBlob(record.id, res.variant.ttsAudioBlob, srcNorm, {
            mimeType: res.variant.ttsAudioMimeType,
            speaker: res.variant.ttsSpeaker,
            model: res.variant.ttsModel,
          });
        } else {
          await handlePlaySpeech(record.id, record.originalTranscript, toBcp47LanguageCode(srcNorm));
        }
      } finally {
        setLoadingVariantTurnId(null);
      }
      return;
    }

    // Target language ('hi' | 'te' | 'gu' | 'en') -> ALWAYS translate from ORIGINAL transcript
    const cached = record.variants?.[choice];
    if (cached?.translatedText && cached.ttsAudioBlob && cached.ttsAudioBlob.size > 0) {
      await playTargetAudioBlob(record.id, cached.ttsAudioBlob, choice, {
        mimeType: cached.ttsAudioMimeType,
        speaker: cached.ttsSpeaker,
        model: cached.ttsModel,
      });
      return;
    }

    setLoadingVariantTurnId(record.id);
    try {
      const { variant, updatedRecord } = await translateOriginalToVariant(
        {
          record,
          targetLanguage: choice,
          allowCloudTranslation: prefs.allowCloudTranslation,
          allowCloudTts: prefs.allowCloudTts,
          isOffline,
          ttsProvider: prefs.ttsProvider,
        },
        {
          translateFn: translateText,
          synthesizeTtsFn: synthVariantAudio,
        }
      );

      await saveConversation(updatedRecord);
      await loadConversationsFromDb();

      if (variant.ttsAudioBlob && variant.ttsAudioBlob.size > 0) {
        await playTargetAudioBlob(record.id, variant.ttsAudioBlob, choice, {
          mimeType: variant.ttsAudioMimeType,
          speaker: variant.ttsSpeaker,
          model: variant.ttsModel,
        });
      } else if (variant.translatedText) {
        await handlePlaySpeech(record.id, variant.translatedText, toBcp47LanguageCode(choice));
      } else {
        setTtsStatusMsg(
          variant.note ?? `Unable to translate original speech into ${getLanguageConfig(choice)?.name ?? choice}.`
        );
      }
    } finally {
      setLoadingVariantTurnId(null);
    }
  };

  const handleSaveCorrectedTurn = async (item: BridgeTurn) => {
    setRetryingTurnId(item.record.id);
    try {
      const cleanOrig = editOriginal.trim() || item.record.originalTranscript;
      const chosenSrc = normalizeLanguageCode(editSourceLang || item.record.sourceLanguage);
      const nextTarget =
        chosenSrc === normalizeLanguageCode(item.record.targetLanguage)
          ? chosenSrc === langB
            ? langA
            : langB
          : normalizeLanguageCode(item.record.targetLanguage);

      const result = await finalizeAndTranslateTurn(
        {
          id: item.record.id,
          speaker: chosenSrc === langB ? 'B' : 'A',
          configuredSourceLanguage: chosenSrc,
          targetLanguage: nextTarget,
          originalText: cleanOrig,
          detectedLanguage: chosenSrc,
          transcriptionProvider: item.turn.transcriptionProvider,
          preferredTtsProvider: item.turn.ttsProvider,
          allowCloudTranslation: prefs.allowCloudTranslation,
          isOffline,
        },
        { translateFn: translateText }
      );

      const updated: ConversationRecord = {
        ...item.record,
        sourceLanguage: chosenSrc,
        detectedLanguage: chosenSrc,
        targetLanguage: nextTarget,
        originalTranscript: cleanOrig,
        translatedTranscript: result.translationMeta.translatedText,
        provider: result.translationMeta.provider,
        processingStatus: 'manual_edited',
        turnStatus: result.translationMeta.translated ? 'finalized' : 'failed',
        requiresConfirmation: false,
        variants: result.translationMeta.translated
          ? {
              [nextTarget]: {
                language: nextTarget,
                translatedText: result.translationMeta.translatedText,
                provider: result.translationMeta.provider,
                preservedEntities: result.translationMeta.preservedEntities,
                missingEntities: result.translationMeta.missingEntities,
                requiresConfirmation: false,
                generatedAt: new Date().toISOString(),
              },
            }
          : {},
      };
      await saveConversation(updated);
      setEditingTurnId(null);
      setListenInByTurn((prev) => ({ ...prev, [updated.id]: nextTarget as ListenInChoice }));
      await loadConversationsFromDb();
    } finally {
      setRetryingTurnId(null);
    }
  };

  const handleClearConversation = async () => {
    await stopActiveSpeechEngine();
    stopSpeaking();
    clearRecording();
    pendingRestFallbackRef.current = null;
    activeTurnRef.current = null;
    setLiveTurn(null);
    setActiveTtsTurnId(null);
    setTtsPaused(false);
    setTtsStatusMsg(null);
    setVoiceBanner(null);

    const now = Date.now();
    setSessionClearedAt(now);
    try {
      window.sessionStorage.setItem(SESSION_RESET_KEY, String(now));
    } catch {
      // ignore
    }
    setTurns([]);
  };

  const handleSwapLanguages = () => {
    onUpdatePrefs({
      bridgeLangA: langB,
      bridgeLangB: langA,
    });
  };

  const handleEnableCloudVoiceBundle = () => {
    onUpdatePrefs({
      allowCloudSpeech: true,
      allowCloudTranslation: true,
      allowCloudTts: true,
      speechProvider: 'sarvam_realtime',
      ttsProvider: 'sarvam_bulbul',
    });
    setVoiceBanner(
      'Enabled Sarvam realtime speech recognition, translation, and Bulbul voice output.'
    );
  };

  const handleExportHistoryJson = () => {
    const exportable = allHistory.map(({ audioBlob, ttsAudioBlob, variants, ...rest }) => ({
      ...rest,
      hasAudioBlob: Boolean(audioBlob),
      hasTtsAudioBlob: Boolean(ttsAudioBlob),
      savedVariantLanguages: variants ? Object.keys(variants) : [],
    }));
    const blob = new Blob([JSON.stringify(exportable, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bolosetu-history-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredHistory = useMemo(() => {
    return allHistory.filter((rec) => {
      if (historyTypeFilter !== 'all' && rec.conversationType !== historyTypeFilter) return false;
      if (historySearch.trim()) {
        const q = historySearch.toLowerCase();
        return (
          rec.originalTranscript.toLowerCase().includes(q) ||
          rec.translatedTranscript.toLowerCase().includes(q) ||
          rec.id.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allHistory, historySearch, historyTypeFilter]);

  const langAConfig = getLanguageConfig(langA);
  const langBConfig = getLanguageConfig(langB);
  const sameLanguagePair = langA === langB;
  const cloudAvailableOnServer = sarvamSpeechConfigured && sarvamConfigured;
  const cloudConsentIncomplete =
    cloudAvailableOnServer &&
    (!prefs.allowCloudSpeech || !prefs.allowCloudTranslation || !prefs.allowCloudTts);

  const diagnostics = evaluateProviderDiagnostics({
    prefs,
    isOffline,
    sarvamConfigured,
    sarvamSpeechConfigured,
    sarvamTtsConfigured,
    sarvamChatConfigured,
    sttModel,
    translateModel,
    ttsModel,
    chatModel,
    ttsSpeakers,
    targetLanguage: langB,
    wsConnected: Boolean(realtimeClientRef.current),
    sttError: liveTurn?.status === 'failed' ? liveTurn.error : null,
    micPermission: permission,
    micDeviceState: deviceState,
    activeDeviceLabel,
    recordingState,
  });

  const samplePhrases = VERIFIED_PHRASEBOOK.filter((p) =>
    ['civic_complaint', 'bridge_dialogue', 'greeting', 'confirmation'].includes(p.category)
  );

  return (
    <div className="space-y-4">
      {/* 1. Editorial Stage */}
      <section className="csss-frame px-5 pt-4 pb-5 sm:px-7">
        <div className="flex flex-col items-center text-center">
          <HeroDialogueIllustration className="mb-1" />
          <div className="w-full flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-ink/15">
            <div className="text-left">
              <SplitText
                text="Voice Bridge"
                as="h1"
                className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink"
              />
              <p className="font-mono text-xs text-ink-muted mt-0.5">
                Speak in your language. Hear it in theirs. · Automatic language detection · Original audio always preserved.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-pressed={prefs.autoPlayTts}
                onClick={() => onUpdatePrefs({ autoPlayTts: !prefs.autoPlayTts })}
                className={`csss-pill inline-flex items-center gap-1.5 px-3.5 py-1.5 font-mono text-xs font-medium transition ${
                  prefs.autoPlayTts
                    ? 'bg-[#E6F4F0] text-[#0B534B] border-accent-teal'
                    : 'bg-paper text-ink-muted hover:bg-lavender hover:text-ink'
                }`}
              >
                <Icon
                  icon={prefs.autoPlayTts ? VolumeHighIcon : VolumeMute01Icon}
                  className="h-3.5 w-3.5"
                />
                Auto-play voice: {prefs.autoPlayTts ? 'On' : 'Off'}
              </button>

              <button
                type="button"
                aria-pressed={showHistory}
                onClick={() => setShowHistory((prev) => !prev)}
                className={`csss-pill inline-flex items-center gap-1.5 px-3.5 py-1.5 font-mono text-xs font-medium transition ${
                  showHistory
                    ? 'bg-ink text-cream'
                    : 'bg-paper text-ink hover:bg-lavender'
                }`}
              >
                <Icon icon={HistoryIcon} className="h-3.5 w-3.5" />
                History ({allHistory.length})
              </button>
            </div>
          </div>
        </div>
      </section>

      {showHistory ? (
        /* Saved Conversation History Drawer */
        <section className="csss-lavender-zone p-4 sm:p-6 space-y-4">
          <div className="csss-frame p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-ink">Saved Conversation History</h2>
                <p className="font-mono text-xs text-ink-muted">
                  Persisted locally in browser IndexedDB across reloads with original recordings and language variants.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportHistoryJson}
                  disabled={allHistory.length === 0}
                  className="csss-pill inline-flex items-center gap-1.5 bg-surface px-3.5 py-1.5 text-xs font-medium text-ink hover:bg-lavender disabled:opacity-40"
                >
                  <Icon icon={Download01Icon} className="h-3.5 w-3.5" />
                  Export JSON
                </button>
                <button
                  type="button"
                  onClick={() => setShowHistory(false)}
                  className="csss-pill bg-ink px-3.5 py-1.5 text-xs font-medium text-cream"
                >
                  Back to Bridge
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="sm:col-span-2 relative">
                <label htmlFor="history-search" className="visually-hidden">
                  Search history
                </label>
                <Icon
                  icon={Search01Icon}
                  className="h-3.5 w-3.5 text-ink-subtle absolute left-3 top-2.5"
                />
                <input
                  id="history-search"
                  type="search"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Search transcripts or translations..."
                  className="w-full rounded-xl border border-ink/50 bg-surface pl-8 pr-3 py-2 text-xs text-ink focus:border-accent-royal focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="history-type-filter" className="visually-hidden">
                  Filter conversation type
                </label>
                <select
                  id="history-type-filter"
                  value={historyTypeFilter}
                  onChange={(e) => setHistoryTypeFilter(e.target.value)}
                  className="w-full rounded-xl border border-ink/50 bg-surface px-3 py-2 text-xs text-ink focus:border-accent-royal focus:outline-none"
                >
                  <option value="all">All records</option>
                  <option value="voice_bridge">Voice Bridge turns</option>
                  <option value="civic_complaint">Civic Issue transcripts</option>
                </select>
              </div>
            </div>

            {filteredHistory.length === 0 ? (
              <div className="rounded-xl border border-dashed border-ink/40 bg-paper p-8 text-center text-xs text-ink-muted">
                No matching records in local IndexedDB.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredHistory.map((rec) => {
                  const srcName = getLanguageConfig(rec.sourceLanguage)?.name ?? rec.sourceLanguage;
                  const tgtName = getLanguageConfig(rec.targetLanguage)?.name ?? rec.targetLanguage;
                  return (
                    <div
                      key={rec.id}
                      className="rounded-xl border-[1.5px] border-ink/70 bg-paper p-4 space-y-2.5 text-xs shadow-crisp-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold text-ink">
                            {srcName} → {tgtName}
                          </span>
                          <span className="rounded-full border border-ink/30 bg-surface px-2.5 py-0.5 font-mono text-[10px]">
                            {rec.provider === 'sarvam' ? 'Sarvam Translate' : 'Local Verified'}
                          </span>
                          {rec.variants && Object.keys(rec.variants).length > 0 && (
                            <span className="rounded-full border border-accent-teal/50 bg-[#E6F4F0] px-2 py-0.5 font-mono text-[10px] text-[#0B534B]">
                              Saved variants: {Object.keys(rec.variants).map((k) => k.toUpperCase()).join(', ')}
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-ink-subtle">
                          {new Date(rec.timestamp).toLocaleString()}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="rounded-lg border border-ink/20 bg-surface p-2.5 space-y-1">
                          <div className="font-mono text-[10px] text-ink-subtle">Original ({srcName})</div>
                          <p className="text-sm text-ink">{rec.originalTranscript}</p>
                        </div>
                        <div className="rounded-lg border border-accent-teal/40 bg-[#F4FBF8] p-2.5 space-y-1">
                          <div className="font-mono text-[10px] text-[#0B534B]">
                            Translation ({tgtName})
                          </div>
                          <p className="text-sm font-medium text-ink">{rec.translatedTranscript}</p>
                        </div>
                      </div>

                      {rec.audioBlob && (
                        <AudioBlobPlayer
                          blob={rec.audioBlob}
                          recordKey={`hist-${rec.id}`}
                          durationSec={rec.audioDurationSec}
                          mimeType={rec.audioMimeType}
                          label="Original mic recording"
                        />
                      )}

                      <div className="flex items-center justify-end gap-2 pt-1">
                        {confirmDeleteId === rec.id ? (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteConversation(rec.id);
                                setConfirmDeleteId(null);
                                await loadConversationsFromDb();
                              }}
                              className="rounded-full bg-accent-saffron px-3 py-1 font-medium text-white"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-full border border-ink/40 bg-paper px-3 py-1 text-ink-muted"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(rec.id)}
                            className="inline-flex items-center gap-1 rounded-full border border-accent-saffron/60 bg-[#FDECEC] px-3 py-1 text-[#991B1B] hover:bg-red-100"
                          >
                            <Icon icon={Delete02Icon} className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      ) : (
        <>
          {/* 2. Preferred Conversation Pair Setup (NO manual Person A / Person B toggle) */}
          <section className="csss-frame p-4 sm:p-5 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-3 items-end">
              <div>
                <label
                  htmlFor="bridge-pair-a"
                  className="block font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-1"
                >
                  Participant 1 Language
                </label>
                <select
                  id="bridge-pair-a"
                  value={langA}
                  onChange={(e) => onUpdatePrefs({ bridgeLangA: e.target.value })}
                  className="w-full rounded-xl border-[1.5px] border-ink/80 bg-surface px-3.5 py-2.5 text-sm font-medium text-ink focus:border-accent-royal focus:outline-none"
                >
                  {SUPPORTED_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.name} ({lang.nativeName} · {lang.bcp47})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-center pb-0.5">
                <Magnet strength={0.28}>
                  <button
                    type="button"
                    onClick={handleSwapLanguages}
                    aria-label="Swap preferred languages"
                    className="csss-pill inline-flex items-center justify-center bg-surface p-2.5 text-ink hover:bg-lavender shadow-crisp-sm"
                  >
                    <Icon icon={ArrowLeftRightIcon} className="h-4 w-4" />
                  </button>
                </Magnet>
              </div>

              <div>
                <label
                  htmlFor="bridge-pair-b"
                  className="block font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-1"
                >
                  Participant 2 Language
                </label>
                <select
                  id="bridge-pair-b"
                  value={langB}
                  onChange={(e) => onUpdatePrefs({ bridgeLangB: e.target.value })}
                  className="w-full rounded-xl border-[1.5px] border-ink/80 bg-surface px-3.5 py-2.5 text-sm font-medium text-ink focus:border-accent-royal focus:outline-none"
                >
                  {SUPPORTED_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.name} ({lang.nativeName} · {lang.bcp47})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-ink/15 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-ink-muted">
                <Icon icon={InformationCircleIcon} className="h-3.5 w-3.5 shrink-0 text-ink" />
                <span>
                  Speech: <strong className="text-ink">{diagnostics.speech.provider}</strong>
                </span>
                <span className="rounded-full border border-ink/40 bg-lavender/60 px-2.5 py-0.5 font-mono text-[11px] font-medium text-ink">
                  {diagnostics.speech.statusBadge}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="inline-flex items-center rounded-full border-[1.5px] border-ink/80 bg-paper p-0.5 text-[11px]"
                  role="group"
                  aria-label="Speech recognition mode"
                >
                  <button
                    type="button"
                    aria-pressed={prefs.sttMode !== 'codemix'}
                    onClick={() => onUpdatePrefs({ sttMode: 'transcribe' })}
                    className={`rounded-full px-3 py-1 font-medium transition ${
                      prefs.sttMode !== 'codemix'
                        ? 'bg-ink text-cream'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Standard STT
                  </button>
                  <button
                    type="button"
                    aria-pressed={prefs.sttMode === 'codemix'}
                    onClick={() => onUpdatePrefs({ sttMode: 'codemix' })}
                    className={`rounded-full px-3 py-1 font-medium transition ${
                      prefs.sttMode === 'codemix'
                        ? 'bg-accent-teal text-white'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Code-mixed Speech
                  </button>
                </div>

                <div
                  className="inline-flex items-center rounded-full border-[1.5px] border-ink/80 bg-paper p-0.5 text-[11px]"
                  role="group"
                  aria-label="Conversation mode"
                >
                  <button
                    type="button"
                    aria-pressed={prefs.bridgeOrchestratorMode !== 'auto'}
                    onClick={() => onUpdatePrefs({ bridgeOrchestratorMode: 'interpreter' })}
                    className={`rounded-full px-3 py-1 font-medium transition ${
                      prefs.bridgeOrchestratorMode !== 'auto'
                        ? 'bg-accent-teal text-white'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Two-Way Interpreter
                  </button>
                  <button
                    type="button"
                    aria-pressed={prefs.bridgeOrchestratorMode === 'auto'}
                    onClick={() => onUpdatePrefs({ bridgeOrchestratorMode: 'auto' })}
                    className={`rounded-full px-3 py-1 font-medium transition ${
                      prefs.bridgeOrchestratorMode === 'auto'
                        ? 'bg-ink text-cream'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Auto-route Civic Help
                  </button>
                </div>

                {cloudConsentIncomplete && !isOffline && (
                  <ClickSpark>
                    <button
                      type="button"
                      onClick={handleEnableCloudVoiceBundle}
                      className="rounded-full border-[1.5px] border-ink bg-accent-royal px-3.5 py-1 text-[11px] font-semibold text-white hover:bg-accent-royalHover shadow-crisp-sm transition"
                    >
                      Enable Live Sarvam Voice (STT + Translate + TTS)
                    </button>
                  </ClickSpark>
                )}
              </div>
            </div>

            {sameLanguagePair && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border-[1.5px] border-accent-saffron bg-[#FDECEC] px-3.5 py-2 text-xs text-[#991B1B]"
              >
                <Icon icon={Alert02Icon} className="h-4 w-4 shrink-0 text-accent-saffron" />
                <span>
                  Both paired languages match ({langAConfig?.name}). Select two different languages
                  for automatic bidirectional translation.
                </span>
              </div>
            )}
          </section>

          {/* 3. Shared One-Button Dock + Chronological Conversation Thread inside #DCDAED Lavender Zone */}
          <section
            aria-label="Shared conversation workspace"
            className="csss-lavender-zone p-4 sm:p-5 space-y-4"
          >
            {/* Shared Microphone Dock Pinned Above Thread */}
            <div className="csss-frame p-4 sm:p-5 shadow-crisp space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-accent-teal/60 bg-[#E6F4F0] px-3 py-1 font-mono font-semibold text-[#0B534B]">
                    Auto-direction: {langAConfig?.name ?? langA} ↔ {langBConfig?.name ?? langB}
                  </span>
                  <span className="font-mono text-ink-muted">
                    Either speaker talks into one mic · language detection picks direction automatically
                  </span>
                </div>
                <div className="font-mono text-xs text-ink-muted">
                  {activeDeviceLabel ||
                    (deviceState === 'no_microphone'
                      ? 'No microphone detected'
                      : permission === 'granted'
                        ? 'Microphone ready'
                        : `Mic permission: ${permission}`)}
                </div>
              </div>

              {recording && (
                <div className="space-y-1.5 rounded-xl border border-accent-saffron/40 bg-[#FFF7F6] px-3.5 py-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-2 font-mono font-semibold text-[#991B1B]">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 rounded-full bg-accent-saffron"
                      />
                      {pcmStreamActive
                        ? `Streaming 16 kHz PCM (${pcmFramesSent} frames) · Auto-detecting language`
                        : 'Capturing microphone audio'}
                    </span>
                    <div className="flex items-center gap-2.5">
                      <WaveformBars active={recording} level={audioLevel} />
                      <span className="font-mono font-semibold text-ink">
                        {formatAudioDuration(durationSec)}
                      </span>
                    </div>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-lavender">
                    <div
                      className="h-full bg-accent-teal transition-all duration-75"
                      style={{ width: `${Math.max(4, Math.round(audioLevel * 100))}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <SpeakingWalkerCharacter speaker="A" recording={recording} />

                <ClickSpark className="flex-1 min-w-[220px]">
                  <Magnet strength={0.14} disabled={recordingState === 'requesting' || translating || sameLanguagePair}>
                    <div className="relative">
                      {recording && <Ripple color="#D13B3B" numCircles={3} />}
                      <button
                        type="button"
                        onClick={handleToggleMicrophone}
                        disabled={recordingState === 'requesting' || translating || sameLanguagePair}
                        aria-label={recording ? 'Stop speaking and translate' : 'Tap to speak'}
                        className={`relative z-10 w-full inline-flex items-center justify-center gap-2.5 rounded-2xl border-[1.5px] border-ink px-6 py-4 text-base font-bold text-white shadow-crisp transition disabled:opacity-50 ${
                          recording
                            ? 'bg-accent-saffron hover:opacity-95'
                            : 'bg-accent-teal hover:bg-accent-tealHover'
                        }`}
                      >
                        <Icon icon={recording ? StopCircleIcon : Mic01Icon} className="h-5 w-5" />
                        <span>
                          {recording
                            ? `Stop & Translate (${formatAudioDuration(durationSec)})`
                            : translating
                              ? 'Translating & Generating Audio...'
                              : `Tap to Speak (${langAConfig?.name ?? langA} ↔ ${langBConfig?.name ?? langB})`}
                        </span>
                      </button>
                    </div>
                  </Magnet>
                </ClickSpark>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-expanded={showManualDrawer}
                    aria-controls="manual-phrase-drawer"
                    onClick={() => setShowManualDrawer((prev) => !prev)}
                    className={`csss-pill px-4 py-2.5 font-mono text-xs font-medium ${
                      showManualDrawer
                        ? 'bg-ink text-cream'
                        : 'bg-surface text-ink hover:bg-lavender'
                    }`}
                  >
                    Type / Quick Phrases
                  </button>

                  {turns.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearConversation}
                      className="csss-pill bg-surface px-4 py-2.5 font-mono text-xs font-medium text-ink-muted hover:text-ink hover:bg-lavender"
                    >
                      Clear Thread
                    </button>
                  )}
                </div>
              </div>

              {(permission === 'denied' || deviceState === 'no_microphone' || micError) && (
                <MicrophonePermissionHelp
                  permission={permission}
                  deviceState={deviceState}
                  error={micError}
                  onRetryCheck={checkPermission}
                />
              )}

              {voiceBanner && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-start gap-2 rounded-xl border border-ink/35 bg-paper px-3.5 py-2.5 text-xs text-ink"
                >
                  <Icon icon={InformationCircleIcon} className="h-4 w-4 shrink-0 text-accent-royal mt-0.5" />
                  <span>{voiceBanner}</span>
                </div>
              )}

              {showManualDrawer && (
                <div
                  id="manual-phrase-drawer"
                  className="rounded-xl border border-ink/40 bg-paper p-3.5 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <label htmlFor="manual-source-lang" className="font-mono font-semibold text-ink">
                        Spoken Language:
                      </label>
                      <select
                        id="manual-source-lang"
                        value={manualSourceLang}
                        onChange={(e) => setManualSourceLang(e.target.value)}
                        className="rounded-lg border border-ink/50 bg-surface px-2.5 py-1 text-xs font-medium text-ink"
                      >
                        <option value="auto">Auto-detect from script</option>
                        {SUPPORTED_LANGUAGES.map((l) => (
                          <option key={l.code} value={l.code}>
                            {l.name} ({l.nativeName})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {samplePhrases.map((phrase) => {
                      const pickLang = manualSourceLang === 'auto' ? langA : manualSourceLang;
                      const txt = phrase.translations[pickLang] ?? phrase.translations.en;
                      if (!txt) return null;
                      return (
                        <button
                          key={phrase.id}
                          type="button"
                          onClick={() => setManualText(txt)}
                          className="rounded-full border border-ink/35 bg-surface px-3 py-1 text-left text-[11px] text-ink hover:bg-lavender transition"
                        >
                          {txt}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex gap-2">
                    <label htmlFor="manual-utterance-input" className="visually-hidden">
                      Type utterance
                    </label>
                    <input
                      id="manual-utterance-input"
                      type="text"
                      value={manualText}
                      onChange={(e) => setManualText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          handleManualSubmit();
                        }
                      }}
                      placeholder={`Type a ${getLanguageConfig(manualSourceLang === 'auto' ? langA : manualSourceLang)?.name ?? 'speech'} sentence...`}
                      className="flex-1 rounded-xl border border-ink/60 bg-surface px-3.5 py-2 text-sm text-ink focus:border-accent-royal focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={!manualText.trim() || translating}
                      onClick={() => handleManualSubmit()}
                      className="csss-pill bg-ink px-4 py-2 text-xs font-semibold text-cream disabled:opacity-40"
                    >
                      Translate &amp; Speak
                    </button>
                  </div>
                </div>
              )}
            </div>

            {ttsStatusMsg && (
              <div
                role="status"
                aria-live="polite"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-[1.5px] border-ink bg-paper px-4 py-2.5 text-xs text-ink-muted"
              >
                <span>{ttsStatusMsg}</span>
                {activeTtsTurnId && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (ttsPaused) {
                          resumeSpeaking();
                          setTtsPaused(false);
                        } else {
                          pauseSpeaking();
                          setTtsPaused(true);
                        }
                      }}
                      className="rounded-full border border-ink/50 bg-surface px-3 py-1 font-medium text-ink hover:bg-lavender"
                    >
                      {ttsPaused ? 'Resume' : 'Pause'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        stopSpeaking();
                        setActiveTtsTurnId(null);
                        setTtsPaused(false);
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-ink/50 bg-surface px-3 py-1 font-medium text-ink hover:bg-lavender"
                    >
                      <Icon icon={StopCircleIcon} className="h-3.5 w-3.5" />
                      Stop
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Single Shared Conversation Thread (Latest first so no scrolling needed) */}
            <div className="space-y-3" aria-label="Shared conversation thread">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <h2 className="text-sm font-bold text-ink tracking-tight">
                  Shared Conversation Thread ({turns.length + (liveTurn ? 1 : 0)})
                </h2>
                <span className="font-mono text-[11px] text-ink-muted">
                  Latest first ·{' '}
                  {prefs.saveAudioLocally
                    ? 'Original audio + multi-language versions persisted locally'
                    : 'Transcripts persisted locally'}
                </span>
              </div>

              {turns.length === 0 && !liveTurn ? (
                <div className="rounded-xl border border-dashed border-ink/40 bg-paper/80 px-4 py-6 text-center font-mono text-xs text-ink-muted">
                  Press <strong>Tap to Speak</strong> above — BoloSetu detects the spoken language,
                  preserves the original recording, translates for the other participant, and lets
                  anyone listen in Hindi, Telugu, Gujarati, English, or Original audio.
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Active Streaming Utterance Card rendered first at Top of Thread */}
                  {liveTurn && (
                    <article className="rounded-2xl border-2 border-accent-royal bg-paper p-4 sm:p-5 shadow-crisp space-y-3 fade-up">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full border border-accent-teal bg-[#E6F4F0] px-3 py-0.5 font-mono font-semibold text-[11px] text-[#0B534B]">
                            {liveTurn.sourceLanguage === 'auto'
                              ? 'Detecting spoken language...'
                              : `Detected: ${getLanguageConfig(liveTurn.sourceLanguage)?.name ?? liveTurn.sourceLanguage}`}
                          </span>
                          {renderStatusPill(liveTurn.status)}
                        </div>
                        <span className="font-mono text-ink-muted">
                          {formatAudioDuration(durationSec)}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                        <div className="rounded-xl border border-ink/25 bg-surface p-3.5">
                          <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-subtle mb-1">
                            Live Transcript
                          </div>
                          <p className="text-ink min-h-[1.5rem] leading-relaxed">
                            {liveTurn.originalText || (
                              <span className="text-ink-subtle italic">
                                {recording ? 'Listening for speech...' : 'Processing utterance...'}
                              </span>
                            )}
                          </p>
                        </div>
                        <div className="rounded-xl border-[1.5px] border-accent-teal/65 bg-[#F4FBF8] p-3.5">
                          <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#0B534B] mb-1">
                            Target Translation (
                            {getLanguageConfig(liveTurn.targetLanguage)?.name ??
                              liveTurn.targetLanguage}
                            )
                          </div>
                          <p className="text-ink-muted min-h-[1.5rem] leading-relaxed">
                            {liveTurn.translatedText ||
                              (translating
                                ? 'Translating from original transcript...'
                                : 'Waiting for utterance completion...')}
                          </p>
                        </div>
                      </div>

                      {liveTurn.error && (
                        <div className="rounded-xl border border-accent-saffron bg-[#FDECEC] px-3 py-2 text-xs text-[#991B1B]">
                          {liveTurn.error}
                        </div>
                      )}
                    </article>
                  )}

                  {turns.map((item) => {
                    const { record, turn, translationMeta } = item;
                    const srcNorm = normalizeLanguageCode(record.sourceLanguage);
                    const defaultTargetNorm = normalizeLanguageCode(record.targetLanguage);
                    const activeChoice: ListenInChoice =
                      listenInByTurn[record.id] ?? (defaultTargetNorm as ListenInChoice);

                    const srcName = getLanguageConfig(srcNorm)?.name ?? srcNorm;
                    const activeLangName =
                      activeChoice === 'original_audio'
                        ? `Original audio (${srcName})`
                        : activeChoice === 'original_language'
                          ? `${srcName} (Original language)`
                          : getLanguageConfig(activeChoice)?.name ?? activeChoice;

                    const activeVariant =
                      activeChoice === 'original_audio' || activeChoice === 'original_language'
                        ? record.variants?.[srcNorm]
                        : record.variants?.[activeChoice];

                    const displayTargetText =
                      activeChoice === 'original_audio' || activeChoice === 'original_language'
                        ? record.originalTranscript
                        : activeVariant?.translatedText ??
                          (activeChoice === defaultTargetNorm
                            ? record.translatedTranscript
                            : 'Select to translate from original utterance...');

                    const savedVariantKeys = Object.keys(record.variants ?? {});
                    const isThisTurnSpeaking = activeTtsTurnId === record.id;
                    const isLoadingVariant = loadingVariantTurnId === record.id;
                    const routedDraft = record.civicDraftId
                      ? routedComplaints[record.civicDraftId]
                      : undefined;

                    return (
                      <article
                        key={record.id}
                        data-turn-id={record.id}
                        className={`rounded-2xl border-[1.5px] bg-paper p-4 sm:p-5 space-y-3 fade-up transition-shadow ${
                          isThisTurnSpeaking
                            ? 'border-accent-royal shadow-crisp'
                            : 'border-ink/80 shadow-crisp-sm'
                        }`}
                      >
                        {/* Turn Metadata Row */}
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full border border-accent-teal bg-[#E6F4F0] px-3 py-0.5 font-mono font-semibold text-[11px] text-[#0B534B]">
                              Spoken: {srcName}
                              {record.languageProbability
                                ? ` (${Math.round(record.languageProbability * 100)}%)`
                                : ''}
                            </span>
                            {record.isCodeMixed && (
                              <span className="rounded-full border border-accent-royal/50 bg-[#E6E8FA] px-2.5 py-0.5 font-mono text-[10px] font-medium text-accent-royal">
                                Code-mixed
                              </span>
                            )}
                            {renderStatusPill(turn.status)}
                            <span className="rounded-full border border-ink/25 bg-surface px-2.5 py-0.5 font-mono text-[10px] text-ink-muted">
                              {record.provider === 'sarvam' ? 'Sarvam Translate' : 'Local Verified'}
                            </span>
                          </div>
                          <span className="font-mono text-[11px] text-ink-subtle">
                            {new Date(turn.timestamp).toLocaleTimeString()}
                          </span>
                        </div>

                        {editingTurnId === record.id ? (
                          <div className="space-y-3 rounded-xl border border-ink/30 bg-surface p-3.5 text-xs">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <div className="sm:col-span-2">
                                <label
                                  htmlFor={`edit-orig-${record.id}`}
                                  className="block font-medium text-ink-muted mb-1"
                                >
                                  Correct Original Transcript
                                </label>
                                <textarea
                                  id={`edit-orig-${record.id}`}
                                  rows={2}
                                  value={editOriginal}
                                  onChange={(e) => setEditOriginal(e.target.value)}
                                  className="w-full rounded-xl border border-ink/60 bg-paper p-2 text-sm text-ink focus:border-accent-royal focus:outline-none"
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor={`edit-lang-${record.id}`}
                                  className="block font-medium text-ink-muted mb-1"
                                >
                                  Intended Language
                                </label>
                                <select
                                  id={`edit-lang-${record.id}`}
                                  value={editSourceLang}
                                  onChange={(e) => setEditSourceLang(e.target.value)}
                                  className="w-full rounded-xl border border-ink/60 bg-paper px-2.5 py-2 text-xs font-medium text-ink"
                                >
                                  {SUPPORTED_LANGUAGES.map((l) => (
                                    <option key={l.code} value={l.code}>
                                      {l.name} ({l.nativeName})
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                disabled={retryingTurnId === record.id}
                                onClick={() => handleSaveCorrectedTurn(item)}
                                className="rounded-full bg-accent-teal px-4 py-1.5 font-semibold text-white"
                              >
                                {retryingTurnId === record.id
                                  ? 'Re-translating...'
                                  : 'Save & Re-translate from Original'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingTurnId(null)}
                                className="rounded-full border border-ink/40 bg-paper px-4 py-1.5 text-ink-muted"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {/* Immutable Original Box */}
                            <div className="rounded-xl border border-ink/25 bg-surface p-3.5 space-y-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-subtle">
                                  Original Speech ({srcName})
                                </span>
                                <span className="font-mono text-[10px] text-ink-subtle">
                                  Preserved verbatim
                                </span>
                              </div>
                              <p className="text-[15px] text-ink leading-relaxed">
                                {record.originalTranscript}
                              </p>
                              {record.audioBlob ? (
                                <AudioBlobPlayer
                                  blob={record.audioBlob}
                                  recordKey={record.id}
                                  durationSec={record.audioDurationSec}
                                  mimeType={record.audioMimeType}
                                  label="Original recording"
                                />
                              ) : (
                                <span className="block font-mono text-[11px] text-ink-subtle">
                                  {record.speechProvider === 'manual_text'
                                    ? 'Typed entry (no microphone recording)'
                                    : 'No original recording saved'}
                                </span>
                              )}
                            </div>

                            {/* Listen-In Translation & Voice Box */}
                            <div className="rounded-xl border-[1.5px] border-accent-teal/65 bg-[#F4FBF8] p-3.5 space-y-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label
                                  htmlFor={`listen-in-${record.id}`}
                                  className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#0B534B]"
                                >
                                  Listen in
                                </label>
                                <select
                                  id={`listen-in-${record.id}`}
                                  value={activeChoice}
                                  disabled={isLoadingVariant}
                                  onChange={(e) =>
                                    handleSelectListenIn(item, e.target.value as ListenInChoice)
                                  }
                                  className="rounded-lg border border-ink/70 bg-surface px-2.5 py-1 text-xs font-semibold text-ink focus:border-accent-royal focus:outline-none"
                                >
                                  <option value="original_audio">
                                    Original audio ({srcName} recording)
                                  </option>
                                  <option value="original_language">
                                    Original spoken language ({srcName})
                                  </option>
                                  {LISTEN_IN_LANGUAGES.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <p className="text-[15px] font-semibold text-ink leading-relaxed min-h-[1.5rem]">
                                {isLoadingVariant
                                  ? `Translating original ${srcName} text & generating ${activeLangName} voice...`
                                  : displayTargetText}
                              </p>

                              {/* Active audio indicator / quick playback button */}
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                                <span className="font-mono text-[#0B534B]">
                                  Showing: <strong>{activeLangName}</strong>
                                  {activeVariant?.ttsSpeaker ? ` · ${activeVariant.ttsSpeaker}` : ''}
                                </span>
                                {savedVariantKeys.length > 0 && (
                                  <span className="font-mono text-ink-subtle">
                                    Saved: {savedVariantKeys.map((k) => k.toUpperCase()).join(' · ')}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        )}

                        {routedDraft && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent-teal/50 bg-[#E6F4F0] px-3 py-2 text-xs text-ink">
                            <div className="flex items-center gap-2">
                              <Icon icon={ClipboardIcon} className="h-3.5 w-3.5 text-[#0B534B]" />
                              <span>
                                <strong>Civic Draft:</strong>{' '}
                                {routedDraft.category.replace(/_/g, ' ')} ({routedDraft.complaint_id})
                              </span>
                            </div>
                          </div>
                        )}

                        {!translationMeta.translated && (
                          <div className="flex items-start gap-2 rounded-xl border border-accent-saffron/60 bg-[#FDECEC] px-3 py-2 text-xs text-[#991B1B]">
                            <Icon
                              icon={Alert02Icon}
                              className="h-4 w-4 shrink-0 mt-0.5 text-accent-saffron"
                            />
                            <span>
                              {record.notes ??
                                'Translation could not be completed. Original transcript & recording remain preserved.'}
                            </span>
                          </div>
                        )}

                        {/* Card Footer Controls */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-ink/15 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            {isThisTurnSpeaking ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (ttsPaused) {
                                      resumeSpeaking();
                                      setTtsPaused(false);
                                    } else {
                                      pauseSpeaking();
                                      setTtsPaused(true);
                                    }
                                  }}
                                  className="csss-pill bg-[#E6F4F0] border-accent-teal px-3 py-1 font-medium text-[#0B534B]"
                                >
                                  {ttsPaused ? 'Resume' : 'Pause'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    stopSpeaking();
                                    setActiveTtsTurnId(null);
                                    setTtsPaused(false);
                                  }}
                                  className="csss-pill inline-flex items-center gap-1 bg-surface px-3 py-1 font-medium text-ink"
                                >
                                  <Icon icon={StopCircleIcon} className="h-3.5 w-3.5" />
                                  Stop
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={isLoadingVariant}
                                onClick={() => handleSelectListenIn(item, activeChoice)}
                                className="inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-surface px-3 py-1 font-medium text-ink hover:bg-lavender disabled:opacity-40 transition"
                              >
                                <Icon
                                  icon={VolumeHighIcon}
                                  className="h-3.5 w-3.5 text-accent-royal"
                                />
                                {activeChoice === 'original_audio'
                                  ? `Play Original Recording`
                                  : `Play ${activeLangName}`}
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTurnId(record.id);
                                setEditOriginal(record.originalTranscript);
                                setEditSourceLang(srcNorm);
                              }}
                              className="inline-flex items-center gap-1 rounded-full border border-ink/40 bg-surface px-3 py-1 text-ink-muted hover:text-ink hover:bg-lavender/50 transition"
                            >
                              <Icon icon={Edit02Icon} className="h-3.5 w-3.5" />
                              Correct Transcript / Language
                            </button>

                            <button
                              type="button"
                              disabled={retryingTurnId === record.id}
                              onClick={() => handleSelectListenIn(item, activeChoice)}
                              className="inline-flex items-center gap-1 rounded-full border border-ink/40 bg-surface px-3 py-1 text-ink-muted hover:text-ink hover:bg-lavender/50 disabled:opacity-40 transition"
                            >
                              <Icon icon={RefreshIcon} className="h-3.5 w-3.5" />
                              Refresh Audio
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
};
