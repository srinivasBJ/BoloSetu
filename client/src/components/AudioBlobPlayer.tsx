import React, { useEffect, useRef, useState } from 'react';
import { VolumeHighIcon } from '@hugeicons/core-free-icons';
import { formatAudioDuration } from '../hooks/useAudioRecorder.ts';
import { Icon } from './ui/Icon.tsx';

interface AudioBlobPlayerProps {
  blob: Blob;
  recordKey?: string;
  durationSec?: number;
  mimeType?: string;
  label?: string;
  className?: string;
}

export const AudioBlobPlayer: React.FC<AudioBlobPlayerProps> = ({
  blob,
  recordKey,
  durationSec,
  mimeType,
  label,
  className = '',
}) => {
  const [url, setUrl] = useState<string | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [resolvedDurationSec, setResolvedDurationSec] = useState<number>(durationSec ?? 0);
  const blobRef = useRef<Blob>(blob);
  blobRef.current = blob;

  const stableDep = recordKey
    ? `${recordKey}:${blob.size}:${blob.type}`
    : blob;

  useEffect(() => {
    setPlaybackError(null);
    setResolvedDurationSec(durationSec ?? 0);
    const activeBlob = blobRef.current;
    if (!activeBlob || activeBlob.size === 0) {
      setUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(activeBlob);
    setUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [stableDep, durationSec]);

  if (!blob || blob.size < 128 || !url) {
    return (
      <span className="text-xs text-ink-subtle">
        Audio recording unavailable (empty or unplayable capture).
      </span>
    );
  }

  const sizeKb = (blob.size / 1024).toFixed(1);

  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        {label && (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted">
            <Icon icon={VolumeHighIcon} className="h-3.5 w-3.5 text-accent-teal" />
            {label}
          </span>
        )}
        <audio
          controls
          preload="metadata"
          src={url}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0.05 && (!durationSec || durationSec <= 0)) {
              setResolvedDurationSec(Number(d.toFixed(1)));
            }
          }}
          onError={() => {
            setPlaybackError('Audio file could not be decoded for playback in this browser.');
          }}
          className="h-8 max-w-full w-56 sm:w-64"
        />
      </div>
      {playbackError ? (
        <div className="text-[11px] text-red-700">{playbackError}</div>
      ) : (
        <div className="text-[11px] text-ink-subtle">
          {resolvedDurationSec > 0 ? `Duration: ${formatAudioDuration(resolvedDurationSec)} · ` : ''}
          {sizeKb} KB · {mimeType || blob.type || 'audio/webm'}
        </div>
      )}
    </div>
  );
};
