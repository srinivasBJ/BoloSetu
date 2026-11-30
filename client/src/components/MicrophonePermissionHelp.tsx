import React from 'react';
import { Alert02Icon, RefreshIcon } from '@hugeicons/core-free-icons';
import type { MicDeviceState, MicPermissionState } from '../hooks/useAudioRecorder.ts';
import { Icon } from './ui/Icon.tsx';

interface MicrophonePermissionHelpProps {
  permission: MicPermissionState;
  deviceState: MicDeviceState;
  error: string | null;
  onRetryCheck: () => void;
}

export const MicrophonePermissionHelp: React.FC<MicrophonePermissionHelpProps> = ({
  permission,
  deviceState,
  error,
  onRetryCheck,
}) => {
  if (permission !== 'denied' && deviceState !== 'no_microphone' && !error) {
    return null;
  }

  return (
    <div
      role="alert"
      className="rounded-xl border-[1.5px] border-accent-saffron bg-[#FDECEC] p-4 text-xs text-ink space-y-2"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <Icon icon={Alert02Icon} className="h-4 w-4 text-accent-saffron shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-ink">
              {permission === 'denied'
                ? 'Microphone permission is blocked'
                : deviceState === 'no_microphone'
                  ? 'No microphone hardware detected'
                  : 'Microphone check required'}
            </p>
            {error && <p className="text-ink-muted">{error}</p>}
          </div>
        </div>
        <button
          type="button"
          onClick={onRetryCheck}
          className="inline-flex items-center gap-1 rounded-full border-[1.5px] border-ink bg-surface px-3 py-1 text-xs font-medium text-ink hover:bg-lavender shrink-0 transition"
        >
          <Icon icon={RefreshIcon} className="h-3.5 w-3.5" />
          Retry Check
        </button>
      </div>

      {permission === 'denied' && (
        <div className="pl-6 space-y-1 text-ink-muted">
          <p className="font-medium text-ink">To enable microphone access (Brave / Chrome on macOS):</p>
          <ol className="list-decimal list-inside space-y-0.5">
            <li>Click the site permissions icon beside localhost:3000 in the address bar.</li>
            <li>Allow Microphone access for this site.</li>
            <li>Open macOS System Settings → Privacy &amp; Security → Microphone.</li>
            <li>Ensure Brave Browser (or your active browser) is permitted to use the microphone.</li>
            <li>Reload the application and retry.</li>
          </ol>
        </div>
      )}

      {deviceState === 'no_microphone' && permission !== 'denied' && (
        <p className="pl-6 text-ink-muted">
          Connect a microphone or headset, check your OS Sound input settings, and tap Retry Check.
          You can still type or paste text below to translate.
        </p>
      )}
    </div>
  );
};
