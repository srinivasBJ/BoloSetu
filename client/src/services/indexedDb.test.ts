import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAllAudioBlobs,
  clearAllOfflineData,
  deleteComplaint,
  deleteConversation,
  deleteSyncItem,
  enqueueSyncItem,
  exportBackupJson,
  importBackupJson,
  listComplaints,
  listConversations,
  listPendingSyncItems,
  saveComplaint,
  saveConversation,
  updateSyncItem,
} from './indexedDb.ts';

describe('Offline IndexedDB Persistence & Sync Queue', () => {
  beforeEach(async () => {
    await clearAllOfflineData();
  });

  it('persists conversations, complaints, and pending sync queue items locally', async () => {
    await saveConversation({
      id: 'CONV-1',
      timestamp: new Date().toISOString(),
      sourceLanguage: 'te',
      targetLanguage: 'hi',
      originalTranscript: 'మా వీధిలో నీటి పైపు లీక్ అవుతోంది.',
      translatedTranscript: 'हमारी गली में पानी का पाइप लीक हो रहा है।',
      provider: 'local_demo',
      conversationType: 'voice_bridge',
      processingStatus: 'verified_local',
      preservedEntities: [],
      missingEntities: [],
      requiresConfirmation: false,
    });

    await saveComplaint({
      complaint_id: 'BS-TEST-01',
      category: 'water_leakage',
      description: 'Water pipe leak',
      source_language: 'en',
      translated_description: 'Water pipe leak',
      location: 'Ward 12',
      landmark: 'School',
      priority: 'normal',
      status: 'pending_sync',
      confirmed_by_user: true,
    });

    await enqueueSyncItem({
      id: 'SYNC-BS-TEST-01',
      kind: 'complaint_submission',
      createdAt: new Date().toISOString(),
      status: 'pending',
      attempts: 0,
      payload: { complaint_id: 'BS-TEST-01', description: 'Water pipe leak' },
    });

    const convs = await listConversations();
    const comps = await listComplaints();
    const pending = await listPendingSyncItems();

    expect(convs).toHaveLength(1);
    expect(comps).toHaveLength(1);
    expect(comps[0].confirmed_by_user).toBe(true);
    expect(pending).toHaveLength(1);
    expect(pending[0].status).toBe('pending');
  });

  it('transitions queue items on sync and supports full backup export/import', async () => {
    const queueItem = {
      id: 'SYNC-2',
      kind: 'complaint_submission' as const,
      createdAt: new Date().toISOString(),
      status: 'pending' as const,
      attempts: 0,
      payload: { description: 'Broken streetlight' },
    };
    await enqueueSyncItem(queueItem);

    await updateSyncItem({
      ...queueItem,
      status: 'synced_simulated',
      attempts: 1,
      reference: 'SIM-ACK-SYNC-2',
    });

    expect(await listPendingSyncItems()).toHaveLength(0);

    const backup = await exportBackupJson();
    expect(backup.schemaVersion).toBe(1);
    expect(backup.syncQueue).toHaveLength(1);

    await deleteSyncItem('SYNC-2');
    await clearAllOfflineData();

    const imported = await importBackupJson(backup);
    expect(imported.queueImported).toBe(1);
  });

  it('preserves original & variant audio blobs across backup export, deduplicates re-imports, and supports selective/full deletions', async () => {
    const origBlob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/webm' });
    const ttsBlob = new Blob([new Uint8Array([9, 8, 7, 6])], { type: 'audio/wav' });
    const varBlob = new Blob([new Uint8Array([5, 6, 7, 8])], { type: 'audio/wav' });

    await saveConversation({
      id: 'CONV-AUDIO-1',
      timestamp: '2026-11-30T10:00:00.000Z',
      sourceLanguage: 'te',
      targetLanguage: 'hi',
      originalTranscript: 'నమస్కారం',
      translatedTranscript: 'नमस्ते',
      provider: 'sarvam',
      conversationType: 'voice_bridge',
      processingStatus: 'verified_local',
      preservedEntities: [],
      missingEntities: [],
      requiresConfirmation: false,
      audioBlob: origBlob,
      audioMimeType: 'audio/webm',
      ttsAudioBlob: ttsBlob,
      ttsAudioMimeType: 'audio/wav',
      variants: {
        gu: {
          language: 'gu',
          translatedText: 'નમસ્તે',
          provider: 'sarvam',
          preservedEntities: [],
          missingEntities: [],
          requiresConfirmation: false,
          ttsAudioBlob: varBlob,
          ttsAudioMimeType: 'audio/wav',
          generatedAt: '2026-11-30T10:00:05.000Z',
        },
      },
    });
    await saveComplaint({
      complaint_id: 'BS-DEL-1',
      category: 'water_leakage',
      description: 'Pipe leak',
      source_language: 'en',
      translated_description: 'Pipe leak',
      location: 'Ward 5',
      landmark: 'Gate',
      priority: 'normal',
      status: 'draft',
      confirmed_by_user: false,
    });

    const backup = await exportBackupJson();
    expect(backup.conversations).toHaveLength(1);
    expect(backup.conversations[0].audioBase64).toBeTruthy();
    expect(backup.conversations[0].ttsAudioBase64).toBeTruthy();
    expect(backup.conversations[0].variants?.gu?.ttsAudioBase64).toBeTruthy();

    // Importing duplicate backup into existing database must deduplicate by keyPath ID
    await importBackupJson(backup);
    await importBackupJson(backup);
    expect(await listConversations()).toHaveLength(1);
    expect(await listComplaints()).toHaveLength(1);

    // Wipe completely, then restore and verify binary audio + variants came back intact
    await clearAllOfflineData();
    expect(await listConversations()).toHaveLength(0);
    await importBackupJson(backup);
    const restored = await listConversations();
    expect(restored).toHaveLength(1);
    expect(restored[0].audioBlob?.size).toBe(4);
    expect(restored[0].ttsAudioBlob?.size).toBe(4);
    expect(restored[0].variants?.gu?.ttsAudioBlob?.size).toBe(4);

    // Clear audio blobs only: transcripts remain, binary blobs removed
    const clearedAudioCount = await clearAllAudioBlobs();
    expect(clearedAudioCount).toBe(1);
    const textOnly = await listConversations();
    expect(textOnly).toHaveLength(1);
    expect(textOnly[0].originalTranscript).toBe('నమస్కారం');
    expect(textOnly[0].audioBlob).toBeUndefined();
    expect(textOnly[0].variants?.gu?.ttsAudioBlob).toBeUndefined();

    // Individual deletion works
    await deleteConversation('CONV-AUDIO-1');
    await deleteComplaint('BS-DEL-1');
    expect(await listConversations()).toHaveLength(0);
    expect(await listComplaints()).toHaveLength(0);
  });
});
