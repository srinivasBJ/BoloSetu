import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { LocalDemoTranslationProvider } from '@shared/localTranslation.js';
import {
  clearAllOfflineData,
  exportBackupJson,
  importBackupJson,
  listConversations,
  saveConversation,
} from '../indexedDb.ts';
import { DEFAULT_PREFERENCES } from '../preferences.ts';
import { evaluateProviderDiagnostics } from '../providerDiagnostics.ts';
import {
  buildConversationRecordFromTurn,
  finalizeAndTranslateTurn,
  resolveAutoDirectionForPair,
  translateOriginalToVariant,
} from '../voiceBridgeWorkflow.ts';

describe('Two-Way Voice Bridge Workflow, Provider Diagnostics & Privacy Controls (Tests 13, 22, 23)', () => {
  const localProvider = new LocalDemoTranslationProvider();
  const translateFn = async (params: {
    text: string;
    sourceLanguage: string;
    targetLanguage: string;
  }) => localProvider.translate(params.text, params.sourceLanguage, params.targetLanguage);

  beforeEach(async () => {
    await clearAllOfflineData();
  });

  it('produces chronological Person A <-> B turns with exact receiver target language metadata and auto speaker swap', async () => {
    const turnA = await finalizeAndTranslateTurn(
      {
        id: 'VB-T1',
        speaker: 'A',
        configuredSourceLanguage: 'te',
        targetLanguage: 'hi',
        originalText: 'మా వీధిలో నీటి పైపు లీక్ అవుతోంది.',
        detectedLanguage: 'te-IN',
        transcriptionProvider: 'sarvam_saaras_realtime:transcribe',
        preferredTtsProvider: 'sarvam_bulbul',
        allowCloudTranslation: false,
        isOffline: false,
      },
      { translateFn }
    );

    expect(turnA.turn.speaker).toBe('A');
    expect(turnA.turn.sourceLanguage).toBe('te-IN');
    expect(turnA.turn.targetLanguage).toBe('hi-IN');
    expect(turnA.turn.translatedText).toBe('हमारी गली में पानी का पाइप लीक हो रहा है।');
    expect(turnA.turn.detectedLanguage).toBe('te-IN');
    expect(turnA.turn.status).toBe('finalized');
    expect(turnA.nextSpeaker).toBe('B');

    const turnB = await finalizeAndTranslateTurn(
      {
        id: 'VB-T2',
        speaker: turnA.nextSpeaker,
        configuredSourceLanguage: 'hi',
        targetLanguage: 'te',
        originalText: 'कृपया अपनी गली का नाम और पास का कोई लैंडमार्क बताएं।',
        detectedLanguage: 'hi-IN',
        transcriptionProvider: 'sarvam_saaras_realtime:transcribe',
        preferredTtsProvider: 'sarvam_bulbul',
        allowCloudTranslation: false,
        isOffline: false,
      },
      { translateFn }
    );

    expect(turnB.turn.speaker).toBe('B');
    expect(turnB.turn.sourceLanguage).toBe('hi-IN');
    expect(turnB.turn.targetLanguage).toBe('te-IN');
    expect(turnB.turn.translatedText).toBe(
      'దయచేసి వీధి పేరు మరియు దగ్గరలోని ల్యాండ్‌మార్క్ చెప్పండి.'
    );
    expect(turnB.nextSpeaker).toBe('A');
  });

  it('resolves Auto-detect via upstream detectedLanguage before translating and handles same-language speech safely', async () => {
    const autoTurn = await finalizeAndTranslateTurn(
      {
        id: 'VB-AUTO-1',
        speaker: 'A',
        configuredSourceLanguage: 'auto',
        targetLanguage: 'hi-IN',
        originalText: 'નમસ્તે, મને મદદ જોઈએ છે.',
        detectedLanguage: 'gu-IN',
        transcriptionProvider: 'sarvam_saaras_realtime:transcribe',
        preferredTtsProvider: 'sarvam_bulbul',
        allowCloudTranslation: false,
        isOffline: false,
      },
      { translateFn }
    );

    expect(autoTurn.turn.sourceLanguage).toBe('gu-IN');
    expect(autoTurn.turn.detectedLanguage).toBe('gu-IN');
    expect(autoTurn.turn.translatedText).toBe('नमस्ते, मुझे मदद चाहिए।');

    const sameLangTurn = await finalizeAndTranslateTurn(
      {
        id: 'VB-SAME-1',
        speaker: 'A',
        configuredSourceLanguage: 'auto',
        targetLanguage: 'hi-IN',
        originalText: 'नमस्ते, मुझे मदद चाहिए।',
        detectedLanguage: 'hi-IN',
        transcriptionProvider: 'sarvam_saaras_realtime:transcribe',
        preferredTtsProvider: 'browser_tts',
        allowCloudTranslation: false,
        isOffline: false,
      },
      { translateFn }
    );
    expect(sameLangTurn.turn.status).toBe('finalized');
    expect(sameLangTurn.turn.translatedText).toBe('नमस्ते, मुझे मदद चाहिए।');
  });

  it('respects saveAudioLocally privacy toggle in IndexedDB (stores valid blobs vs discards audio when disabled)', async () => {
    const result = await finalizeAndTranslateTurn(
      {
        id: 'VB-PRIV-OFF',
        speaker: 'A',
        configuredSourceLanguage: 'te',
        targetLanguage: 'hi',
        originalText: 'నమస్కారం, నాకు సహాయం కావాలి.',
        transcriptionProvider: 'sarvam_realtime',
        preferredTtsProvider: 'browser_tts',
        allowCloudTranslation: false,
        isOffline: false,
      },
      { translateFn }
    );

    const mockAudio = {
      blob: new Blob(['non-zero-wav'], { type: 'audio/webm' }),
      url: 'blob:test',
      mimeType: 'audio/webm',
      durationSec: 2.4,
      byteSize: 12,
    };

    const recDiscard = buildConversationRecordFromTurn({
      turn: result.turn,
      translationMeta: result.translationMeta,
      audio: mockAudio,
      saveAudioLocally: false,
    });
    expect(recDiscard.audioBlob).toBeUndefined();
    await saveConversation(recDiscard);

    const recKeep = buildConversationRecordFromTurn({
      turn: { ...result.turn, id: 'VB-PRIV-ON' },
      translationMeta: result.translationMeta,
      audio: mockAudio,
      saveAudioLocally: true,
    });
    expect(recKeep.audioBlob).toBeDefined();
    await saveConversation(recKeep);

    const stored = await listConversations();
    expect(stored.find((s) => s.id === 'VB-PRIV-OFF')?.audioBlob).toBeUndefined();
    expect(stored.find((s) => s.id === 'VB-PRIV-ON')?.audioByteSize).toBe(12);
  });

  it('Test 13 & Test 23: reports distinct Phase 8 diagnostic statuses accurately (Missing API key, Consent disabled, Configured but disconnected, Connected, Offline, Failed)', () => {
    const base = {
      prefs: { ...DEFAULT_PREFERENCES },
      isOffline: false,
      sarvamConfigured: false,
      sarvamSpeechConfigured: false,
      sarvamTtsConfigured: false,
      ttsModel: 'bulbul:v4-flash',
      ttsSpeakers: { 'hi-IN': 'kavya_hi_conversational', 'te-IN': 'pooja_te_conversation' },
      targetLanguage: 'hi-IN',
      micPermission: 'granted' as const,
      micDeviceState: 'ready' as const,
      activeDeviceLabel: 'MacBook Pro Mic',
      recordingState: 'idle' as const,
    };

    // 1) Missing API key
    const missing = evaluateProviderDiagnostics(base);
    expect(missing.speech.statusBadge).toBe('Missing API key');
    expect(missing.translation.statusBadge).toBe('Missing API key');
    expect(missing.tts.statusBadge).toBe('Missing API key');
    expect(missing.tts.model).toBe('bulbul:v4-flash');
    expect(missing.tts.selectedSpeaker).toBe('kavya_hi_conversational');

    // 2) Consent disabled when keys ARE present
    const consentOff = evaluateProviderDiagnostics({
      ...base,
      sarvamConfigured: true,
      sarvamSpeechConfigured: true,
      sarvamTtsConfigured: true,
    });
    expect(consentOff.speech.statusBadge).toBe('Consent disabled');
    expect(consentOff.translation.statusBadge).toBe('Consent disabled');
    expect(consentOff.tts.statusBadge).toBe('Consent disabled');

    // 3) Configured but disconnected vs Connected
    const configuredNotWs = evaluateProviderDiagnostics({
      ...base,
      prefs: {
        ...DEFAULT_PREFERENCES,
        allowCloudSpeech: true,
        allowCloudTranslation: true,
        allowCloudTts: true,
      },
      sarvamConfigured: true,
      sarvamSpeechConfigured: true,
      sarvamTtsConfigured: true,
      wsConnected: false,
    });
    expect(configuredNotWs.speech.statusBadge).toBe('Configured but disconnected');
    expect(configuredNotWs.translation.statusBadge).toBe('Connected');
    expect(configuredNotWs.tts.statusBadge).toBe('Connected');

    const connected = evaluateProviderDiagnostics({
      ...base,
      prefs: {
        ...DEFAULT_PREFERENCES,
        allowCloudSpeech: true,
        allowCloudTranslation: true,
        allowCloudTts: true,
      },
      sarvamConfigured: true,
      sarvamSpeechConfigured: true,
      sarvamTtsConfigured: true,
      wsConnected: true,
    });
    expect(connected.speech.statusBadge).toBe('Connected');

    // 4) Offline & Failed
    const offline = evaluateProviderDiagnostics({ ...base, isOffline: true });
    expect(offline.speech.statusBadge).toBe('Offline');
    expect(offline.translation.statusBadge).toBe('Offline');
    expect(offline.tts.statusBadge).toBe('Offline');

    const failed = evaluateProviderDiagnostics({
      ...base,
      sttError: 'Upstream disconnected',
    });
    expect(failed.speech.statusBadge).toBe('Failed');
    expect(missing.chat.model).toBe('sarvam-105b-conversations');
    expect(consentOff.chat.statusBadge).toBe('Consent disabled');
  });

  it('stores per-turn target TTS WAV audio & rejects explicit same-language pairs (hi -> hi)', async () => {
    const sameExplicit = await finalizeAndTranslateTurn(
      {
        id: 'VB-EXPLICIT-SAME',
        speaker: 'B',
        configuredSourceLanguage: 'hi',
        targetLanguage: 'hi',
        originalText: 'नमस्ते, मुझे मदद चाहिए।',
        transcriptionProvider: 'manual_text',
        preferredTtsProvider: 'sarvam_bulbul',
        allowCloudTranslation: false,
        isOffline: false,
      },
      { translateFn }
    );
    expect(sameExplicit.translationMeta.translated).toBe(false);
    expect(sameExplicit.turn.status).toBe('failed');

    const ttsWavBlob = new Blob([Uint8Array.from([82, 73, 70, 70, 0, 0, 0, 0])], {
      type: 'audio/wav',
    });
    const rec = buildConversationRecordFromTurn({
      turn: {
        id: 'VB-TTS-PERSIST',
        speaker: 'A',
        sourceLanguage: 'te-IN',
        targetLanguage: 'hi-IN',
        originalText: 'నమస్కారం',
        translatedText: 'नमस्ते',
        transcriptionProvider: 'sarvam_realtime',
        translationProvider: 'sarvam',
        ttsProvider: 'sarvam_bulbul',
        ttsSpeaker: 'kavya_hi_conversational',
        ttsModel: 'bulbul:v4-flash',
        orchestratorRoute: 'civic_help',
        timestamp: Date.now(),
        status: 'finalized',
      },
      translationMeta: {
        originalText: 'నమస్కారం',
        translatedText: 'नमस्ते',
        sourceLanguage: 'te',
        targetLanguage: 'hi',
        provider: 'sarvam',
        translated: true,
        preservedEntities: [],
        missingEntities: [],
        requiresConfirmation: false,
      },
      ttsAudioBlob: ttsWavBlob,
      ttsAudioMimeType: 'audio/wav',
      civicDraftId: 'BS-DRAFT-1',
      saveAudioLocally: false,
    });

    await saveConversation(rec);
    const list = await listConversations();
    const fetched = list.find((item) => item.id === 'VB-TTS-PERSIST');
    expect(fetched?.ttsSpeaker).toBe('kavya_hi_conversational');
    expect(fetched?.ttsModel).toBe('bulbul:v4-flash');
    expect(fetched?.ttsAudioBlob?.size).toBe(8);
    expect(fetched?.orchestratorRoute).toBe('civic_help');
    expect(fetched?.civicDraftId).toBe('BS-DRAFT-1');
  });

  it('defaults Voice Bridge to interpreter mode and auto-resolves Telugu <-> Hindi direction from spoken input', () => {
    expect(DEFAULT_PREFERENCES.bridgeOrchestratorMode).toBe('interpreter');

    const teDirection = resolveAutoDirectionForPair({
      langA: 'te',
      langB: 'hi',
      detectedLanguage: 'te-IN',
      languageProbability: 0.92,
      transcriptText: 'మా వీధిలో నీటి పైపు లీక్ అవుతోంది.',
    });
    expect(teDirection.sourceLanguage).toBe('te-IN');
    expect(teDirection.targetLanguage).toBe('hi-IN');
    expect(teDirection.speaker).toBe('A');
    expect(teDirection.confident).toBe(true);

    const hiDirection = resolveAutoDirectionForPair({
      langA: 'te',
      langB: 'hi',
      detectedLanguage: 'hi-IN',
      languageProbability: 0.94,
      transcriptText: 'हमारी गली में पानी का पाइप लीक हो रहा है।',
    });
    expect(hiDirection.sourceLanguage).toBe('hi-IN');
    expect(hiDirection.targetLanguage).toBe('te-IN');
    expect(hiDirection.speaker).toBe('B');
    expect(hiDirection.confident).toBe(true);
  });

  it('translates "Listen in" variants from originalTranscript (never chained) and persists original audio + all variants', async () => {
    const calls: Array<{ text: string; sourceLanguage: string; targetLanguage: string }> = [];
    const spyingTranslate = async (params: {
      text: string;
      sourceLanguage: string;
      targetLanguage: string;
      allowCloud: boolean;
      isOffline: boolean;
    }) => {
      calls.push({
        text: params.text,
        sourceLanguage: params.sourceLanguage,
        targetLanguage: params.targetLanguage,
      });
      return translateFn(params);
    };

    const originalText = 'మా వీధిలో నీటి పైపు లీక్ అవుతోంది.';
    const { turn, translationMeta } = await finalizeAndTranslateTurn(
      {
        id: 'VB-MULTIVAR-1',
        speaker: 'A',
        configuredSourceLanguage: 'te-IN',
        targetLanguage: 'hi-IN',
        originalText,
        detectedLanguage: 'te-IN',
        transcriptionProvider: 'sarvam_saaras_realtime',
        preferredTtsProvider: 'sarvam_bulbul',
        allowCloudTranslation: false,
        isOffline: true,
      },
      { translateFn: spyingTranslate }
    );

    const originalAudioBlob = new Blob([new Uint8Array([9, 8, 7, 6])], {
      type: 'audio/webm',
    });
    const hiTtsBlob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/wav' });

    const rec = buildConversationRecordFromTurn({
      turn,
      translationMeta,
      audio: {
        blob: originalAudioBlob,
        url: 'blob:original',
        mimeType: 'audio/webm',
        durationSec: 2.1,
        byteSize: 4,
      },
      ttsAudioBlob: hiTtsBlob,
      ttsAudioMimeType: 'audio/wav',
      saveAudioLocally: true,
    });

    const synthCalls: string[] = [];
    const { updatedRecord: withEn } = await translateOriginalToVariant(
      {
        record: rec,
        targetLanguage: 'en',
        allowCloudTranslation: false,
        allowCloudTts: false,
        isOffline: true,
        ttsProvider: 'sarvam_bulbul',
      },
      {
        translateFn: spyingTranslate,
        synthesizeTtsFn: async (p) => {
          synthCalls.push(`${p.languageCode}:${p.text}`);
          return {
            success: true,
            audioBlob: new Blob([new Uint8Array([5, 5, 5])], { type: 'audio/wav' }),
            audioBase64: 'BQUF',
            mimeType: 'audio/wav',
            provider: 'sarvam_bulbul',
            model: 'bulbul:v4-flash',
            languageCode: p.languageCode,
            speaker: 'ananya_en',
            simulated: false,
          };
        },
      }
    );

    const { updatedRecord: withGu } = await translateOriginalToVariant(
      {
        record: withEn,
        targetLanguage: 'gu',
        allowCloudTranslation: false,
        allowCloudTts: false,
        isOffline: true,
        ttsProvider: 'sarvam_bulbul',
      },
      { translateFn: spyingTranslate }
    );

    // Every translation call must have used ORIGINAL Telugu transcript & te source!
    expect(calls.every((c) => c.text === originalText && c.sourceLanguage === 'te')).toBe(true);
    expect(calls.map((c) => c.targetLanguage)).toEqual(['hi', 'en', 'gu']);
    expect(withGu.audioBlob?.size).toBe(4);
    expect(withGu.variants?.hi?.ttsAudioBlob?.size).toBe(4);
    expect(withGu.variants?.en?.translatedText).toContain('water pipe');
    expect(withGu.variants?.en?.ttsAudioBlob?.size).toBe(3);
    expect(withGu.variants?.gu?.translatedText.length).toBeGreaterThan(0);

    // Persist through IndexedDB backup export -> clear -> import
    await saveConversation(withGu);
    const backup = await exportBackupJson();
    await clearAllOfflineData();
    await importBackupJson(backup);
    const reloaded = (await listConversations()).find((c) => c.id === 'VB-MULTIVAR-1');
    expect(reloaded?.audioBlob?.size).toBe(4);
    expect(reloaded?.variants?.hi?.ttsAudioBlob?.size).toBe(4);
    expect(reloaded?.variants?.en?.ttsAudioBlob?.size).toBe(3);
  });
});
