import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAllOfflineData,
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
});
