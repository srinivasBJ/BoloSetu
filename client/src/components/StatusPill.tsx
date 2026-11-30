import React from 'react';
import { RefreshIcon, Wifi01Icon, WifiOff01Icon } from '@hugeicons/core-free-icons';
import type { ConnectivityBadge } from '../hooks/useConnectivity.ts';
import { Icon } from './ui/Icon.tsx';

interface StatusPillProps {
  status: ConnectivityBadge;
  pendingCount: number;
  simulatedOffline: boolean;
}

export const StatusPill: React.FC<StatusPillProps> = ({
  status,
  pendingCount,
  simulatedOffline,
}) => {
  if (status === 'OFFLINE') {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-accent-saffron bg-[#FDECEC] px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wide text-[#991B1B]"
        title={
          simulatedOffline
            ? 'Simulated offline mode enabled in Settings'
            : 'Browser or server is unreachable'
        }
      >
        <Icon icon={WifiOff01Icon} className="h-3.5 w-3.5 text-accent-saffron" />
        Offline{simulatedOffline ? ' (Sim)' : ''}
      </span>
    );
  }

  if (status === 'SYNC PENDING') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-amber-700 bg-amber-100/80 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wide text-amber-950">
        <Icon icon={RefreshIcon} className="h-3.5 w-3.5" />
        Sync ({pendingCount})
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-accent-teal bg-[#E6F4F0] px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wide text-[#0B534B]">
      <Icon icon={Wifi01Icon} className="h-3.5 w-3.5 text-accent-teal" />
      Online
    </span>
  );
};
