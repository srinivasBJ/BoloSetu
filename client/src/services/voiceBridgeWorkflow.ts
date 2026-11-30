import {
  detectLanguageByScript,
  detectLanguageWithMix,
  normalizeLanguageCode,
  toBcp47LanguageCode,
} from '@shared/languages.js';
import type {
  TranslationResult,
  TtsSynthesisResult,
  TurnStatus,
  VoiceBridgeTurn,
} from '@shared/types.js';
import type { RecordedAudio } from '../hooks/useAudioRecorder.ts';
import type {
  ConversationRecord,
  StoredTurnLanguageVariant,
} from '../types/storage.ts';

export interface CommitTurnDeps {
  translateFn: (params: {
    text: string;
    sourceLanguage: string;
    targetLanguage: string;
    allowCloud: boolean;
    isOffline: boolean;
  }) => Promise<TranslationResult>;
}

/**
 * Resolves the effective source language prior to translation, prioritizing upstream ASR
 * language identification over fallback script heuristics.
 */
export function resolveEffectiveSourceLanguage(
  configuredSource: string,
  detectedLanguage?: string,
  transcriptText?: string
): string {
  if (
    detectedLanguage &&
    detectedLanguage !== 'auto' &&
    detectedLanguage !== 'unknown'
  ) {
    return toBcp47LanguageCode(detectedLanguage);
  }
  if (configuredSource && configuredSource !== 'auto' && configuredSource !== 'unknown') {
    return toBcp47LanguageCode(configuredSource);
  }
  if (transcriptText) {
    const byScript = detectLanguageByScript(transcriptText);
    if (byScript !== 'unknown') {
      return toBcp47LanguageCode(byScript);
    }
  }
  return 'auto';
}

export function createPendingTurn(params: {
  id?: string;
  speaker: 'A' | 'B';
  sourceLanguage: string;
  targetLanguage: string;
  transcriptionProvider: string;
  translationProvider: string;
  ttsProvider: string;
}): VoiceBridgeTurn {
  return {
    id: params.id ?? `VB-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    speaker: params.speaker,
    sourceLanguage: toBcp47LanguageCode(params.sourceLanguage),
    targetLanguage: toBcp47LanguageCode(params.targetLanguage),
    originalText: '',
    translatedText: '',
    transcriptionProvider: params.transcriptionProvider,
    translationProvider: params.translationProvider,
    ttsProvider: params.ttsProvider,
    timestamp: Date.now(),
    status: 'listening',
  };
}

export function conversationRecordToTurn(rec: ConversationRecord): VoiceBridgeTurn {
  const status: TurnStatus =
    rec.turnStatus ??
    (rec.processingStatus === 'untranslated' ? 'failed' : 'finalized');
  return {
    id: rec.id,
    speaker: rec.speaker === 'participant_b' ? 'B' : 'A',
    sourceLanguage: toBcp47LanguageCode(rec.sourceLanguage),
    targetLanguage: toBcp47LanguageCode(rec.targetLanguage),
    originalText: rec.originalTranscript,
    translatedText: rec.translatedTranscript,
    detectedLanguage: rec.detectedLanguage
      ? toBcp47LanguageCode(rec.detectedLanguage)
      : undefined,
    transcriptionProvider: rec.speechProvider ?? 'manual_audio',
    translationProvider: rec.provider,
    ttsProvider: rec.ttsProvider ?? 'browser_tts',
    ttsSpeaker: rec.ttsSpeaker,
    ttsModel: rec.ttsModel,
    orchestratorRoute: rec.orchestratorRoute,
    timestamp: Date.parse(rec.timestamp) || Date.now(),
    status,
    error: rec.processingStatus === 'untranslated' ? rec.notes : undefined,
  };
}

export function buildConversationRecordFromTurn(params: {
  turn: VoiceBridgeTurn;
  translationMeta: TranslationResult;
  audio?: RecordedAudio | null;
  ttsAudioBlob?: Blob;
  ttsAudioMimeType?: string;
  civicDraftId?: string;
  saveAudioLocally: boolean;
}): ConversationRecord {
  const { turn, translationMeta, audio, saveAudioLocally } = params;
  const keepAudio = Boolean(saveAudioLocally && audio && audio.byteSize > 0);

  return {
    id: turn.id,
    timestamp: new Date(turn.timestamp).toISOString(),
    speaker: turn.speaker === 'A' ? 'participant_a' : 'participant_b',
    sourceLanguage: normalizeLanguageCode(turn.sourceLanguage),
    targetLanguage: normalizeLanguageCode(turn.targetLanguage),
    detectedLanguage: turn.detectedLanguage
      ? normalizeLanguageCode(turn.detectedLanguage)
      : translationMeta.detectedLanguage,
    languageProbability: turn.languageProbability,
    isCodeMixed: turn.isCodeMixed,
    originalTranscript: turn.originalText,
    translatedTranscript: turn.translatedText,
    provider: translationMeta.provider,
    speechProvider: turn.transcriptionProvider,
    ttsProvider: turn.ttsProvider,
    ttsSpeaker: turn.ttsSpeaker,
    ttsModel: turn.ttsModel,
    variants:
      translationMeta.translated && turn.translatedText
        ? {
            [normalizeLanguageCode(turn.targetLanguage)]: {
              language: normalizeLanguageCode(turn.targetLanguage),
              translatedText: turn.translatedText,
              provider: translationMeta.provider,
              isOriginalLanguage:
                normalizeLanguageCode(turn.sourceLanguage) ===
                normalizeLanguageCode(turn.targetLanguage),
              preservedEntities: translationMeta.preservedEntities,
              missingEntities: translationMeta.missingEntities,
              requiresConfirmation: translationMeta.requiresConfirmation,
              ttsSpeaker: turn.ttsSpeaker,
              ttsModel: turn.ttsModel,
              ttsProvider: turn.ttsProvider,
              ttsAudioBlob: params.ttsAudioBlob,
              ttsAudioMimeType: params.ttsAudioMimeType,
              generatedAt: new Date(turn.timestamp).toISOString(),
              note: translationMeta.note,
            },
          }
        : undefined,
    orchestratorRoute: turn.orchestratorRoute,
    civicDraftId: params.civicDraftId,
    turnStatus: turn.status,
    conversationType: 'voice_bridge',
    processingStatus: !translationMeta.translated
      ? 'untranslated'
      : translationMeta.provider === 'sarvam'
        ? 'cloud_translated'
        : 'verified_local',
    preservedEntities: translationMeta.preservedEntities,
    missingEntities: translationMeta.missingEntities,
    requiresConfirmation: translationMeta.requiresConfirmation,
    audioBlob: keepAudio && audio ? audio.blob : undefined,
    audioMimeType: keepAudio && audio ? audio.mimeType : undefined,
    audioByteSize: keepAudio && audio ? audio.byteSize : undefined,
    audioDurationSec: keepAudio && audio ? audio.durationSec : undefined,
    ttsAudioBlob: params.ttsAudioBlob,
    ttsAudioMimeType: params.ttsAudioMimeType,
    notes: translationMeta.note ?? translationMeta.error ?? turn.error,
  };
}

export interface AutoDirectionResolution {
  sourceLanguage: string;
  targetLanguage: string;
  speaker: 'A' | 'B';
  detectedLanguage: string;
  isCodeMixed: boolean;
  confident: boolean;
}

/**
 * Resolves spoken source + target translation direction for a shared Voice Bridge pair
 * without requiring manual Person A / Person B toggling.
 */
export function resolveAutoDirectionForPair(params: {
  langA: string;
  langB: string;
  detectedLanguage?: string;
  languageProbability?: number;
  transcriptText?: string;
}): AutoDirectionResolution {
  const normA = normalizeLanguageCode(params.langA || 'te');
  const normB = normalizeLanguageCode(params.langB || 'hi');
  const rawTranscript = (params.transcriptText ?? '').trim();

  const mixInfo = rawTranscript ? detectLanguageWithMix(rawTranscript) : null;
  const asrNorm =
    params.detectedLanguage &&
    params.detectedLanguage !== 'auto' &&
    params.detectedLanguage !== 'unknown'
      ? normalizeLanguageCode(params.detectedLanguage)
      : 'unknown';

  const detectedNorm =
    asrNorm !== 'unknown'
      ? asrNorm
      : mixInfo && mixInfo.primary !== 'unknown'
        ? mixInfo.primary
        : normA;

  const prob = params.languageProbability ?? 1;
  const isCodeMixed = Boolean(mixInfo?.isCodeMixed);
  const confident =
    (asrNorm !== 'unknown' && prob >= 0.45) ||
    Boolean(mixInfo && mixInfo.primary !== 'unknown');

  if (detectedNorm === normB) {
    return {
      sourceLanguage: toBcp47LanguageCode(normB),
      targetLanguage: toBcp47LanguageCode(normA),
      speaker: 'B',
      detectedLanguage: toBcp47LanguageCode(detectedNorm),
      isCodeMixed,
      confident,
    };
  }

  if (detectedNorm === normA) {
    return {
      sourceLanguage: toBcp47LanguageCode(normA),
      targetLanguage: toBcp47LanguageCode(normB),
      speaker: 'A',
      detectedLanguage: toBcp47LanguageCode(detectedNorm),
      isCodeMixed,
      confident,
    };
  }

  // Spoken utterance is a third language (e.g., English inside Telugu <-> Hindi bridge):
  // translate into Partner B's language (unless already B) while preserving true spoken language.
  const targetNorm = detectedNorm === normB ? normA : normB;
  return {
    sourceLanguage: toBcp47LanguageCode(detectedNorm),
    targetLanguage: toBcp47LanguageCode(targetNorm),
    speaker: 'A',
    detectedLanguage: toBcp47LanguageCode(detectedNorm),
    isCodeMixed,
    confident: prob >= 0.4,
  };
}

/**
 * Translates from the turn's ORIGINAL spoken transcript (never chaining from a previous translation)
 * and persists an independent language variant + generated TTS audio blob.
 */
export async function translateOriginalToVariant(
  params: {
    record: ConversationRecord;
    targetLanguage: string;
    allowCloudTranslation: boolean;
    allowCloudTts: boolean;
    isOffline: boolean;
    ttsProvider: string;
    forceRegenerateAudio?: boolean;
  },
  deps: {
    translateFn: CommitTurnDeps['translateFn'];
    synthesizeTtsFn?: (params: {
      text: string;
      languageCode: string;
      allowCloud: boolean;
      isOffline: boolean;
      preferredProvider: string;
    }) => Promise<TtsSynthesisResult & { audioBlob?: Blob }>;
  }
): Promise<{
  variant: StoredTurnLanguageVariant;
  updatedRecord: ConversationRecord;
  ttsResult?: TtsSynthesisResult & { audioBlob?: Blob };
}> {
  const srcNorm = normalizeLanguageCode(
    params.record.detectedLanguage && params.record.detectedLanguage !== 'unknown'
      ? params.record.detectedLanguage
      : params.record.sourceLanguage
  );
  const tgtNorm = normalizeLanguageCode(params.targetLanguage);
  const existing = params.record.variants?.[tgtNorm];

  let translationMeta: TranslationResult;
  if (tgtNorm === srcNorm) {
    translationMeta = {
      originalText: params.record.originalTranscript,
      translatedText: params.record.originalTranscript,
      sourceLanguage: srcNorm,
      targetLanguage: tgtNorm,
      detectedLanguage: srcNorm,
      provider: 'local_demo',
      translated: true,
      exactMatch: true,
      preservedEntities: params.record.preservedEntities ?? [],
      missingEntities: [],
      requiresConfirmation: false,
      note: 'Original spoken transcript',
    };
  } else if (existing?.translatedText && existing.translatedText.trim().length > 0) {
    translationMeta = {
      originalText: params.record.originalTranscript,
      translatedText: existing.translatedText,
      sourceLanguage: srcNorm,
      targetLanguage: tgtNorm,
      detectedLanguage: srcNorm,
      provider: existing.provider,
      translated: true,
      exactMatch: false,
      preservedEntities: existing.preservedEntities,
      missingEntities: existing.missingEntities,
      requiresConfirmation: existing.requiresConfirmation,
      note: existing.note,
    };
  } else {
    translationMeta = await deps.translateFn({
      text: params.record.originalTranscript,
      sourceLanguage: srcNorm === 'unknown' ? 'auto' : srcNorm,
      targetLanguage: tgtNorm,
      allowCloud: params.allowCloudTranslation,
      isOffline: params.isOffline,
    });
  }

  let ttsAudioBlob = existing?.ttsAudioBlob;
  let ttsAudioMimeType = existing?.ttsAudioMimeType;
  let ttsSpeaker = existing?.ttsSpeaker;
  let ttsModel = existing?.ttsModel;
  let ttsProvider = existing?.ttsProvider;
  let ttsResult: (TtsSynthesisResult & { audioBlob?: Blob }) | undefined;

  const textForSpeech = translationMeta.translated
    ? translationMeta.translatedText
    : '';

  if (
    deps.synthesizeTtsFn &&
    textForSpeech &&
    (params.forceRegenerateAudio || !ttsAudioBlob) &&
    !(tgtNorm === srcNorm && params.record.audioBlob && !params.forceRegenerateAudio)
  ) {
    ttsResult = await deps.synthesizeTtsFn({
      text: textForSpeech,
      languageCode: toBcp47LanguageCode(tgtNorm),
      allowCloud: params.allowCloudTts,
      isOffline: params.isOffline,
      preferredProvider: params.ttsProvider,
    });
    if (ttsResult.audioBlob) {
      ttsAudioBlob = ttsResult.audioBlob;
      ttsAudioMimeType = ttsResult.mimeType ?? 'audio/wav';
    }
    ttsSpeaker = ttsResult.speaker;
    ttsModel = ttsResult.model;
    ttsProvider = ttsResult.provider;
  }

  const variant: StoredTurnLanguageVariant = {
    language: tgtNorm,
    translatedText: translationMeta.translated
      ? translationMeta.translatedText
      : existing?.translatedText ?? '',
    provider: translationMeta.provider,
    isOriginalLanguage: tgtNorm === srcNorm,
    preservedEntities: translationMeta.preservedEntities,
    missingEntities: translationMeta.missingEntities,
    requiresConfirmation: translationMeta.requiresConfirmation,
    ttsSpeaker,
    ttsModel,
    ttsProvider,
    ttsAudioBlob: tgtNorm === srcNorm ? params.record.audioBlob ?? ttsAudioBlob : ttsAudioBlob,
    ttsAudioMimeType:
      tgtNorm === srcNorm
        ? params.record.audioMimeType ?? ttsAudioMimeType
        : ttsAudioMimeType,
    generatedAt: new Date().toISOString(),
    note: translationMeta.error ?? translationMeta.note,
  };

  const updatedRecord: ConversationRecord = {
    ...params.record,
    variants: {
      ...(params.record.variants ?? {}),
      [tgtNorm]: variant,
    },
  };

  return { variant, updatedRecord, ttsResult };
}

/**
 * Finalizes an utterance through translation while resolving auto-detect language first.
 */
export async function finalizeAndTranslateTurn(
  params: {
    id: string;
    speaker: 'A' | 'B';
    configuredSourceLanguage: string;
    targetLanguage: string;
    originalText: string;
    detectedLanguage?: string;
    transcriptionProvider: string;
    preferredTtsProvider: string;
    allowCloudTranslation: boolean;
    isOffline: boolean;
  },
  deps: CommitTurnDeps
): Promise<{
  turn: VoiceBridgeTurn;
  translationMeta: TranslationResult;
  nextSpeaker: 'A' | 'B';
}> {
  const trimmed = params.originalText.trim();
  const effectiveSrc = resolveEffectiveSourceLanguage(
    params.configuredSourceLanguage,
    params.detectedLanguage,
    trimmed
  );
  const tgtBcp47 = toBcp47LanguageCode(params.targetLanguage);
  const sameLanguage =
    effectiveSrc !== 'auto' &&
    normalizeLanguageCode(effectiveSrc) === normalizeLanguageCode(tgtBcp47);

  let translationMeta: TranslationResult;
  if (sameLanguage && params.configuredSourceLanguage === 'auto') {
    translationMeta = {
      originalText: trimmed,
      translatedText: trimmed,
      sourceLanguage: normalizeLanguageCode(effectiveSrc),
      targetLanguage: normalizeLanguageCode(tgtBcp47),
      detectedLanguage: normalizeLanguageCode(effectiveSrc),
      provider: 'local_demo',
      translated: true,
      exactMatch: true,
      preservedEntities: [],
      missingEntities: [],
      requiresConfirmation: false,
      note: 'Detected spoken language matches target language.',
    };
  } else if (sameLanguage) {
    translationMeta = {
      originalText: trimmed,
      translatedText: trimmed,
      sourceLanguage: normalizeLanguageCode(effectiveSrc),
      targetLanguage: normalizeLanguageCode(tgtBcp47),
      detectedLanguage: normalizeLanguageCode(effectiveSrc),
      provider: 'local_demo',
      translated: false,
      exactMatch: false,
      preservedEntities: [],
      missingEntities: [],
      requiresConfirmation: true,
      error: 'Source and target languages are identical. Switch languages to translate between speakers.',
    };
  } else {
    translationMeta = await deps.translateFn({
      text: trimmed,
      sourceLanguage:
        effectiveSrc === 'auto' ? 'auto' : normalizeLanguageCode(effectiveSrc),
      targetLanguage: normalizeLanguageCode(tgtBcp47),
      allowCloud: params.allowCloudTranslation,
      isOffline: params.isOffline,
    });
  }

  const finalTurn: VoiceBridgeTurn = {
    id: params.id,
    speaker: params.speaker,
    sourceLanguage: toBcp47LanguageCode(
      translationMeta.sourceLanguage || effectiveSrc
    ),
    targetLanguage: tgtBcp47,
    originalText: translationMeta.originalText || trimmed,
    translatedText: translationMeta.translatedText,
    detectedLanguage: toBcp47LanguageCode(
      params.detectedLanguage || translationMeta.detectedLanguage || effectiveSrc
    ),
    transcriptionProvider: params.transcriptionProvider,
    translationProvider: translationMeta.provider,
    ttsProvider: params.preferredTtsProvider,
    timestamp: Date.now(),
    status: translationMeta.translated ? 'finalized' : 'failed',
    error: translationMeta.translated ? undefined : translationMeta.error ?? translationMeta.note,
  };

  return {
    turn: finalTurn,
    translationMeta,
    nextSpeaker: params.speaker === 'A' ? 'B' : 'A',
  };
}
