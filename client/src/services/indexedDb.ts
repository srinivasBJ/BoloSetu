import type { CivicComplaint } from '@shared/types.js';
import type {
  BolSetuBackupPayload,
  CivicAudioSessionRecord,
  ConversationRecord,
  SyncQueueItem,
} from '../types/storage.ts';

const DB_NAME = 'bolsetu-db';
const DB_VERSION = 2;

const STORES = {
  conversations: 'conversations',
  complaints: 'complaints',
  syncQueue: 'sync_queue',
  civicAudioSessions: 'civic_audio_sessions',
} as const;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this environment.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.conversations)) {
        const convStore = db.createObjectStore(STORES.conversations, { keyPath: 'id' });
        convStore.createIndex('timestamp', 'timestamp', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.complaints)) {
        const compStore = db.createObjectStore(STORES.complaints, { keyPath: 'complaint_id' });
        compStore.createIndex('created_at', 'created_at', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.syncQueue)) {
        const queueStore = db.createObjectStore(STORES.syncQueue, { keyPath: 'id' });
        queueStore.createIndex('status', 'status', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.civicAudioSessions)) {
        const sessionStore = db.createObjectStore(STORES.civicAudioSessions, {
          keyPath: 'sessionId',
        });
        sessionStore.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = executor(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error(`IndexedDB ${mode} error on ${storeName}`));
        tx.oncomplete = () => db.close();
      })
  );
}

export async function saveConversation(record: ConversationRecord): Promise<void> {
  await runTx(STORES.conversations, 'readwrite', (store) => store.put(record));
}

export async function listConversations(): Promise<ConversationRecord[]> {
  const items = await runTx<ConversationRecord[]>(STORES.conversations, 'readonly', (store) =>
    store.getAll()
  );
  return items.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export async function deleteConversation(id: string): Promise<void> {
  await runTx(STORES.conversations, 'readwrite', (store) => store.delete(id));
}

export async function clearAllConversations(): Promise<void> {
  await runTx(STORES.conversations, 'readwrite', (store) => store.clear());
}

export async function clearAllAudioBlobs(): Promise<number> {
  const records = await listConversations();
  let clearedCount = 0;
  for (const rec of records) {
    const hasVariantAudio =
      rec.variants && Object.values(rec.variants).some((v) => Boolean(v?.ttsAudioBlob));
    if (rec.audioBlob || rec.ttsAudioBlob || hasVariantAudio) {
      const updated: ConversationRecord = { ...rec };
      delete updated.audioBlob;
      delete updated.audioMimeType;
      delete updated.audioDurationSec;
      delete updated.ttsAudioBlob;
      delete updated.ttsAudioMimeType;
      if (updated.variants) {
        const cleanedVariants: typeof updated.variants = {};
        for (const [k, v] of Object.entries(updated.variants)) {
          if (v) {
            const copy = { ...v };
            delete copy.ttsAudioBlob;
            delete copy.ttsAudioMimeType;
            cleanedVariants[k] = copy;
          }
        }
        updated.variants = cleanedVariants;
      }
      await saveConversation(updated);
      clearedCount += 1;
    }
  }
  return clearedCount;
}

export async function saveComplaint(complaint: CivicComplaint): Promise<void> {
  await runTx(STORES.complaints, 'readwrite', (store) => store.put(complaint));
}

export async function listComplaints(): Promise<CivicComplaint[]> {
  const items = await runTx<CivicComplaint[]>(STORES.complaints, 'readonly', (store) =>
    store.getAll()
  );
  return items.sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''));
}

export async function deleteComplaint(complaintId: string): Promise<void> {
  await runTx(STORES.complaints, 'readwrite', (store) => store.delete(complaintId));
}

export async function enqueueSyncItem(item: SyncQueueItem): Promise<void> {
  await runTx(STORES.syncQueue, 'readwrite', (store) => store.put(item));
}

export async function listSyncQueue(): Promise<SyncQueueItem[]> {
  const items = await runTx<SyncQueueItem[]>(STORES.syncQueue, 'readonly', (store) =>
    store.getAll()
  );
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listPendingSyncItems(): Promise<SyncQueueItem[]> {
  const all = await listSyncQueue();
  return all.filter((item) => item.status === 'pending' || item.status === 'failed');
}

export async function updateSyncItem(item: SyncQueueItem): Promise<void> {
  await runTx(STORES.syncQueue, 'readwrite', (store) => store.put(item));
}

export async function deleteSyncItem(id: string): Promise<void> {
  await runTx(STORES.syncQueue, 'readwrite', (store) => store.delete(id));
}

export async function saveCivicAudioSession(session: CivicAudioSessionRecord): Promise<void> {
  await runTx(STORES.civicAudioSessions, 'readwrite', (store) => store.put(session));
}

export async function getCivicAudioSession(
  sessionId: string
): Promise<CivicAudioSessionRecord | undefined> {
  return runTx<CivicAudioSessionRecord | undefined>(STORES.civicAudioSessions, 'readonly', (store) =>
    store.get(sessionId)
  );
}

export async function listCivicAudioSessions(): Promise<CivicAudioSessionRecord[]> {
  const items = await runTx<CivicAudioSessionRecord[]>(
    STORES.civicAudioSessions,
    'readonly',
    (store) => store.getAll()
  );
  return items.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
}

export async function deleteCivicAudioSession(sessionId: string): Promise<void> {
  await runTx(STORES.civicAudioSessions, 'readwrite', (store) => store.delete(sessionId));
}

export async function clearAllOfflineData(): Promise<void> {
  await runTx(STORES.conversations, 'readwrite', (store) => store.clear());
  await runTx(STORES.complaints, 'readwrite', (store) => store.clear());
  await runTx(STORES.syncQueue, 'readwrite', (store) => store.clear());
  await runTx(STORES.civicAudioSessions, 'readwrite', (store) => store.clear());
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

function base64ToBlob(base64: string, mimeType = 'audio/webm'): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export async function exportBackupJson(): Promise<BolSetuBackupPayload> {
  const [conversations, complaints, syncQueue] = await Promise.all([
    listConversations(),
    listComplaints(),
    listSyncQueue(),
  ]);

  const serializedConversations = await Promise.all(
    conversations.map(async ({ audioBlob, ttsAudioBlob, variants, ...rest }) => {
      let audioBase64: string | undefined;
      let ttsAudioBase64: string | undefined;
      if (audioBlob) {
        try {
          audioBase64 = await blobToBase64(audioBlob);
        } catch {
          audioBase64 = undefined;
        }
      }
      if (ttsAudioBlob) {
        try {
          ttsAudioBase64 = await blobToBase64(ttsAudioBlob);
        } catch {
          ttsAudioBase64 = undefined;
        }
      }

      let serializedVariants: BolSetuBackupPayload['conversations'][number]['variants'];
      if (variants && Object.keys(variants).length > 0) {
        serializedVariants = {};
        for (const [langKey, variant] of Object.entries(variants)) {
          if (!variant) continue;
          const { ttsAudioBlob: vBlob, ...vRest } = variant;
          let vBase64: string | undefined;
          if (vBlob) {
            try {
              vBase64 = await blobToBase64(vBlob);
            } catch {
              vBase64 = undefined;
            }
          }
          serializedVariants[langKey] = {
            ...vRest,
            ...(vBase64 ? { ttsAudioBase64: vBase64 } : {}),
          };
        }
      }

      return {
        ...rest,
        ...(audioBase64 ? { audioBase64 } : {}),
        ...(ttsAudioBase64 ? { ttsAudioBase64 } : {}),
        ...(serializedVariants ? { variants: serializedVariants } : {}),
      };
    })
  );

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    conversations: serializedConversations,
    complaints,
    syncQueue,
  };
}

export async function importBackupJson(
  payload: BolSetuBackupPayload
): Promise<{ conversationsImported: number; complaintsImported: number; queueImported: number }> {
  if (!payload || payload.schemaVersion !== 1) {
    throw new Error('Unsupported or malformed BoloSetu backup file.');
  }

  let conversationsImported = 0;
  let complaintsImported = 0;
  let queueImported = 0;

  if (Array.isArray(payload.conversations)) {
    for (const item of payload.conversations) {
      if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id.trim()) {
        continue;
      }
      const { audioBase64, ttsAudioBase64, variants, ...rest } = item;
      let restoredVariants: ConversationRecord['variants'];
      if (variants && typeof variants === 'object') {
        restoredVariants = {};
        for (const [langKey, v] of Object.entries(variants)) {
          if (!v || typeof v !== 'object') continue;
          const { ttsAudioBase64: vBase64, ...vRest } = v;
          restoredVariants[langKey] = {
            ...vRest,
            ttsAudioBlob: vBase64
              ? base64ToBlob(vBase64, v.ttsAudioMimeType ?? 'audio/wav')
              : undefined,
          };
        }
      }
      const record: ConversationRecord = {
        ...rest,
        audioBlob: audioBase64 ? base64ToBlob(audioBase64, item.audioMimeType) : undefined,
        ttsAudioBlob: ttsAudioBase64
          ? base64ToBlob(ttsAudioBase64, item.ttsAudioMimeType ?? 'audio/wav')
          : undefined,
        ...(restoredVariants ? { variants: restoredVariants } : {}),
      };
      await saveConversation(record);
      conversationsImported += 1;
    }
  }

  if (Array.isArray(payload.complaints)) {
    for (const comp of payload.complaints) {
      if (
        !comp ||
        typeof comp !== 'object' ||
        typeof comp.complaint_id !== 'string' ||
        !comp.complaint_id.trim()
      ) {
        continue;
      }
      await saveComplaint(comp);
      complaintsImported += 1;
    }
  }

  if (Array.isArray(payload.syncQueue)) {
    for (const qItem of payload.syncQueue) {
      if (!qItem || typeof qItem !== 'object' || typeof qItem.id !== 'string' || !qItem.id.trim()) {
        continue;
      }
      await enqueueSyncItem(qItem);
      queueImported += 1;
    }
  }

  return { conversationsImported, complaintsImported, queueImported };
}
