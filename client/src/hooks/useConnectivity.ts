import { useCallback, useEffect, useState } from 'react';
import {
  fetchHealth,
  syncQueueBatch,
  type HealthResponse,
} from '../services/apiClient.ts';
import {
  listComplaints,
  listPendingSyncItems,
  saveComplaint,
  updateSyncItem,
} from '../services/indexedDb.ts';
import type { SyncQueueItem } from '../types/storage.ts';

export type ConnectivityBadge = 'ONLINE' | 'OFFLINE' | 'SYNC PENDING';

export interface SyncExecutionSummary {
  attempted: number;
  succeeded: number;
  failed: number;
  details: Array<{ id: string; ok: boolean; message: string }>;
}

export function useConnectivity(simulateOffline: boolean) {
  const [browserOnline, setBrowserOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [serverReachable, setServerReachable] = useState<boolean>(true);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [pendingItems, setPendingItems] = useState<SyncQueueItem[]>([]);
  const [reconnectedNotice, setReconnectedNotice] = useState<boolean>(false);
  const [syncing, setSyncing] = useState<boolean>(false);

  const refreshQueue = useCallback(async () => {
    try {
      const pending = await listPendingSyncItems();
      setPendingItems(pending);
      return pending;
    } catch {
      return [];
    }
  }, []);

  const checkHealth = useCallback(async () => {
    if (simulateOffline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setServerReachable(false);
      return false;
    }
    try {
      const h = await fetchHealth();
      setHealth(h);
      setServerReachable(true);
      return true;
    } catch {
      setServerReachable(false);
      return false;
    }
  }, [simulateOffline]);

  useEffect(() => {
    refreshQueue();
    checkHealth();

    const handleOnline = () => {
      setBrowserOnline(true);
      checkHealth().then(async (ok) => {
        const pending = await refreshQueue();
        if (ok && pending.length > 0) {
          setReconnectedNotice(true);
        }
      });
    };

    const handleOffline = () => {
      setBrowserOnline(false);
      setServerReachable(false);
      setReconnectedNotice(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const interval = window.setInterval(() => {
      checkHealth();
      refreshQueue();
    }, 15000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.clearInterval(interval);
    };
  }, [checkHealth, refreshQueue]);

  // Trigger reconnection prompt when user turns OFF simulated offline mode and queue has pending items
  useEffect(() => {
    if (!simulateOffline && browserOnline) {
      checkHealth().then(async (ok) => {
        const pending = await refreshQueue();
        if (ok && pending.length > 0) {
          setReconnectedNotice(true);
        }
      });
    } else if (simulateOffline) {
      setServerReachable(false);
      setReconnectedNotice(false);
    }
  }, [simulateOffline, browserOnline, checkHealth, refreshQueue]);

  const isOffline = simulateOffline || !browserOnline || !serverReachable;

  let statusBadge: ConnectivityBadge = 'ONLINE';
  if (isOffline) {
    statusBadge = 'OFFLINE';
  } else if (pendingItems.length > 0) {
    statusBadge = 'SYNC PENDING';
  }

  const executeUserApprovedSync = useCallback(async (): Promise<SyncExecutionSummary> => {
    if (isOffline) {
      throw new Error('Cannot sync while offline.');
    }
    setSyncing(true);
    try {
      const pending = await listPendingSyncItems();
      if (pending.length === 0) {
        setReconnectedNotice(false);
        return { attempted: 0, succeeded: 0, failed: 0, details: [] };
      }

      const response = await syncQueueBatch(pending);
      const complaints = await listComplaints();
      const details: Array<{ id: string; ok: boolean; message: string }> = [];
      let succeeded = 0;
      let failed = 0;

      for (const item of pending) {
        const match = response.results.find((r) => r.id === item.id);
        if (match?.ok) {
          succeeded += 1;
          await updateSyncItem({
            ...item,
            status: 'synced_simulated',
            attempts: item.attempts + 1,
            reference: match.reference,
            lastError: undefined,
          });
          // Update matching complaint status if applicable
          if (item.kind === 'complaint_submission') {
            const compId = String(item.payload.complaint_id ?? '');
            const existing = complaints.find((c) => c.complaint_id === compId);
            if (existing) {
              await saveComplaint({
                ...existing,
                status: 'synced_simulated',
                simulated_reference: match.reference,
                updated_at: new Date().toISOString(),
              });
            }
          }
          details.push({
            id: item.id,
            ok: true,
            message: `${match.reference ?? 'OK'} — ${match.note ?? 'Synced'}`,
          });
        } else {
          failed += 1;
          const errMsg = match?.error ?? 'Sync item rejected by server.';
          await updateSyncItem({
            ...item,
            status: 'failed',
            attempts: item.attempts + 1,
            lastError: errMsg,
          });
          details.push({ id: item.id, ok: false, message: errMsg });
        }
      }

      await refreshQueue();
      if (failed === 0) {
        setReconnectedNotice(false);
      }

      return {
        attempted: pending.length,
        succeeded,
        failed,
        details,
      };
    } finally {
      setSyncing(false);
    }
  }, [isOffline, refreshQueue]);

  return {
    browserOnline,
    serverReachable,
    isOffline,
    statusBadge,
    health,
    pendingItems,
    pendingCount: pendingItems.length,
    reconnectedNotice,
    dismissReconnectedNotice: () => setReconnectedNotice(false),
    syncing,
    refreshQueue,
    checkHealth,
    executeUserApprovedSync,
  };
}
