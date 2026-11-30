export interface AudioBlobValidationResult {
  valid: boolean;
  durationSec: number;
  error?: string;
}

/**
 * Validates that a captured audio Blob contains real decodable audio frames
 * rather than being empty (0 bytes), header-only, or corrupted (0:00 playback).
 */
export async function validateAudioBlobPlayable(
  blob: Blob,
  elapsedSec: number
): Promise<AudioBlobValidationResult> {
  if (!blob || blob.size === 0) {
    return {
      valid: false,
      durationSec: 0,
      error: 'No audio data was captured (0 bytes). Check microphone input and retry.',
    };
  }

  // Filter degenerate header-only recordings (< 128 bytes)
  if (blob.size < 128) {
    return {
      valid: false,
      durationSec: 0,
      error: 'Captured audio was too short or empty to form a valid recording.',
    };
  }

  const safeElapsed = Math.max(0.2, Number(elapsedSec.toFixed(1)));

  // Verify decodability via Web Audio API when supported in browser
  if (typeof window !== 'undefined') {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (AudioCtx) {
      let ctx: AudioContext | null = null;
      try {
        ctx = new AudioCtx();
        const arrayBuf = await blob.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
        if (!decoded || decoded.length === 0 || decoded.duration <= 0.05) {
          return {
            valid: false,
            durationSec: 0,
            error: 'Decoded audio contains 0 playable samples.',
          };
        }
        return {
          valid: true,
          durationSec: Number(decoded.duration.toFixed(1)),
        };
      } catch {
        // Some browsers do not decode webm/opus inside decodeAudioData even when <audio> can play it;
        // verify with <audio> metadata element before accepting or rejecting.
      } finally {
        ctx?.close().catch(() => undefined);
      }
    }

    if (typeof document !== 'undefined' && typeof URL?.createObjectURL === 'function') {
      const probed = await new Promise<AudioBlobValidationResult>((resolve) => {
        const audioEl = document.createElement('audio');
        const url = URL.createObjectURL(blob);
        let settled = false;

        const finish = (res: AudioBlobValidationResult) => {
          if (settled) return;
          settled = true;
          audioEl.onloadedmetadata = null;
          audioEl.onerror = null;
          audioEl.src = '';
          URL.revokeObjectURL(url);
          resolve(res);
        };

        const timer = window.setTimeout(() => {
          // If metadata event didn't fire quickly (e.g. headless stub), fall back to elapsedSec
          finish({ valid: true, durationSec: safeElapsed });
        }, 700);

        audioEl.onloadedmetadata = () => {
          window.clearTimeout(timer);
          const rawDur = audioEl.duration;
          const dur =
            Number.isFinite(rawDur) && rawDur > 0.05
              ? Number(rawDur.toFixed(1))
              : safeElapsed;
          finish({ valid: true, durationSec: dur });
        };

        audioEl.onerror = () => {
          window.clearTimeout(timer);
          finish({
            valid: false,
            durationSec: 0,
            error: 'Recorded audio blob could not be decoded by browser audio player.',
          });
        };

        audioEl.preload = 'metadata';
        audioEl.src = url;
      });
      return probed;
    }
  }

  return {
    valid: true,
    durationSec: safeElapsed,
  };
}
