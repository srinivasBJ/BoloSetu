import { useCallback, useEffect, useRef, useState } from 'react';
import { calculateRmsLevel } from '@shared/pcmResampler.js';
import { validateAudioBlobPlayable } from '../audio/validateAudioBlob.ts';

export type MicPermissionState = 'prompt' | 'granted' | 'denied' | 'unsupported' | 'unknown';
export type MicDeviceState = 'checking' | 'ready' | 'no_microphone' | 'unsupported';
export type RecordingLifecycleState =
  | 'idle'
  | 'requesting'
  | 'recording'
  | 'stopped'
  | 'error';

export interface AudioInputDeviceInfo {
  deviceId: string;
  label: string;
}

export interface RecordedAudio {
  blob: Blob;
  url: string;
  mimeType: string;
  durationSec: number;
  byteSize: number;
}

export interface StartRecordingOptions {
  /** Whether to also record an encoded audio Blob locally via MediaRecorder */
  saveAudioBlob?: boolean;
  /** Optional explicit audioinput deviceId selected in Settings */
  deviceId?: string;
  /** Real-time 16 kHz mono linear16 PCM (~100 ms / 3200 bytes) callback from AudioWorklet */
  onPcmFrame?: (pcm16Buffer: ArrayBuffer, rms: number) => void;
}

function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

export function formatAudioDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function normalizeMicrophoneError(err: unknown): string {
  if (!(err instanceof Error)) {
    return 'Microphone capture failed. Check browser permissions and audio hardware.';
  }
  if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
    return 'Microphone permission was denied. Allow microphone access in browser settings and retry.';
  }
  if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
    return 'No working microphone input device was found on this device.';
  }
  if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
    return 'Microphone hardware is busy in another app or browser tab.';
  }
  if (err.name === 'SecurityError') {
    return 'Microphone requires a secure context (HTTPS or http://localhost).';
  }
  return err.message || 'Unable to start microphone capture.';
}

/**
 * Dual-pipeline microphone capture hook:
 * 1) Real-time AudioWorklet -> 16 kHz mono linear16 PCM frames (~100 ms) + live RMS meter
 * 2) Optional MediaRecorder local Blob capture (gated by saveAudioBlob / user privacy toggle)
 */
export function useAudioRecorder() {
  const [permission, setPermission] = useState<MicPermissionState>('unknown');
  const [deviceState, setDeviceState] = useState<MicDeviceState>('checking');
  const [devices, setDevices] = useState<AudioInputDeviceInfo[]>([]);
  const [activeDeviceLabel, setActiveDeviceLabel] = useState<string>('');
  const [recordingState, setRecordingState] = useState<RecordingLifecycleState>('idle');
  const [durationSec, setDurationSec] = useState<number>(0);
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [pcmStreamActive, setPcmStreamActive] = useState<boolean>(false);
  const [pcmFramesSent, setPcmFramesSent] = useState<number>(0);
  const [recordedAudio, setRecordedAudio] = useState<RecordedAudio | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const meterRafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const startTimeRef = useRef<number>(0);
  const lastRecordedAudioRef = useRef<RecordedAudio | null>(null);
  const pendingStopResolversRef = useRef<Array<(audio: RecordedAudio | null) => void>>([]);

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      setDeviceState('unsupported');
      return;
    }
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const inputs = all
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Microphone ${idx + 1}`,
        }));
      setDevices(inputs);
      setDeviceState(inputs.length > 0 ? 'ready' : 'no_microphone');
    } catch {
      setDeviceState('checking');
    }
  }, []);

  const checkPermission = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setPermission('unsupported');
      setDeviceState('unsupported');
      return;
    }

    try {
      if (navigator.permissions?.query) {
        const res = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        setPermission(res.state as MicPermissionState);
        res.onchange = () => {
          setPermission(res.state as MicPermissionState);
          refreshDevices();
        };
      }
    } catch {
      setPermission('unknown');
    }

    await refreshDevices();
  }, [refreshDevices]);

  useEffect(() => {
    checkPermission();
  }, [checkPermission]);

  const cleanupStreams = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (meterRafRef.current !== null) {
      window.cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (workletNodeRef.current) {
      try {
        workletNodeRef.current.port.postMessage({ type: 'stop' });
        workletNodeRef.current.port.onmessage = null;
        workletNodeRef.current.disconnect();
      } catch {
        // ignore worklet stop error
      }
      workletNodeRef.current = null;
    }
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {
        // ignore
      }
      sourceNodeRef.current = null;
    }
    if (silentGainRef.current) {
      try {
        silentGainRef.current.disconnect();
      } catch {
        // ignore
      }
      silentGainRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setAudioLevel(0);
    setPcmStreamActive(false);
  }, []);

  useEffect(() => {
    return () => {
      cleanupStreams();
    };
  }, [cleanupStreams]);

  const flushPcm = useCallback(() => {
    if (workletNodeRef.current) {
      try {
        workletNodeRef.current.port.postMessage({ type: 'flush' });
      } catch {
        // ignore
      }
    }
  }, []);

  const startRecording = useCallback(
    async (options?: StartRecordingOptions): Promise<boolean> => {
      setError(null);
      lastRecordedAudioRef.current = null;
      setRecordedAudio((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return null;
      });
      setDurationSec(0);
      setPcmFramesSent(0);

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setPermission('unsupported');
        setError('This browser does not support navigator.mediaDevices.getUserMedia().');
        setRecordingState('error');
        return false;
      }

      setRecordingState('requesting');

      try {
        let stream: MediaStream;
        const baseConstraints: MediaTrackConstraints = {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        };
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: options?.deviceId
              ? { ...baseConstraints, deviceId: { exact: options.deviceId } }
              : baseConstraints,
          });
        } catch (firstErr) {
          // If chosen deviceId is unavailable/unplugged, fall back to default input device
          if (options?.deviceId) {
            stream = await navigator.mediaDevices.getUserMedia({ audio: baseConstraints });
          } else {
            throw firstErr;
          }
        }

        setPermission('granted');
        streamRef.current = stream;
        const firstTrack = stream.getAudioTracks()[0];
        if (firstTrack?.label) {
          setActiveDeviceLabel(firstTrack.label);
        }
        await refreshDevices();

        // Start AudioContext + AudioWorklet 16 kHz PCM capture (plus RMS meter)
        try {
          const Ctor =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (Ctor) {
            let ctx: AudioContext;
            try {
              ctx = new Ctor({ sampleRate: 16000 });
            } catch {
              ctx = new Ctor();
            }
            if (ctx.state === 'suspended') {
              await ctx.resume().catch(() => undefined);
            }
            audioCtxRef.current = ctx;
            const src = ctx.createMediaStreamSource(stream);
            sourceNodeRef.current = src;

            let workletWired = false;
            if ('audioWorklet' in ctx && typeof AudioWorkletNode !== 'undefined') {
              try {
                await ctx.audioWorklet.addModule('/pcm-worklet-processor.js');
                const node = new AudioWorkletNode(ctx, 'bolsetu-pcm-processor', {
                  numberOfInputs: 1,
                  numberOfOutputs: 1,
                  channelCount: 1,
                  processorOptions: {
                    targetSampleRate: 16000,
                    frameSamples: 1600,
                  },
                });
                const silentGain = ctx.createGain();
                silentGain.gain.value = 0;

                node.port.onmessage = (event) => {
                  const data = event.data as {
                    type?: string;
                    pcmBuffer?: ArrayBuffer;
                    rms?: number;
                  };
                  if (data?.type === 'pcm' && data.pcmBuffer instanceof ArrayBuffer) {
                    const rms = typeof data.rms === 'number' ? data.rms : 0;
                    setAudioLevel(Math.min(1, rms * 2.5));
                    setPcmFramesSent((n) => n + 1);
                    options?.onPcmFrame?.(data.pcmBuffer, rms);
                  }
                };

                src.connect(node);
                node.connect(silentGain);
                silentGain.connect(ctx.destination);
                workletNodeRef.current = node;
                silentGainRef.current = silentGain;
                setPcmStreamActive(true);
                workletWired = true;
              } catch {
                workletWired = false;
              }
            }

            if (!workletWired) {
              const analyser = ctx.createAnalyser();
              analyser.fftSize = 256;
              src.connect(analyser);
              const samples = new Float32Array(analyser.fftSize);
              const updateMeter = () => {
                if (!audioCtxRef.current) return;
                analyser.getFloatTimeDomainData(samples);
                setAudioLevel(Math.min(1, calculateRmsLevel(samples) * 2.5));
                meterRafRef.current = window.requestAnimationFrame(updateMeter);
              };
              meterRafRef.current = window.requestAnimationFrame(updateMeter);
            }
          }
        } catch {
          // Non-fatal: continue with MediaRecorder if AudioContext cannot start
        }

        const shouldSaveBlob = options?.saveAudioBlob !== false;
        if (shouldSaveBlob && typeof MediaRecorder !== 'undefined') {
          const mimeType = pickSupportedMimeType();
          const recorder = mimeType
            ? new MediaRecorder(stream, { mimeType })
            : new MediaRecorder(stream);
          mediaRecorderRef.current = recorder;
          chunksRef.current = [];

          recorder.ondataavailable = (event) => {
            if (event.data && event.data.size > 0) {
              chunksRef.current.push(event.data);
            }
          };

          recorder.onerror = () => {
            setError('Audio recording encountered a browser capture error.');
            setRecordingState('error');
            cleanupStreams();
            const resolvers = pendingStopResolversRef.current.splice(0);
            for (const res of resolvers) res(null);
          };

          recorder.onstop = async () => {
            const elapsedSec = Math.max(0.2, (Date.now() - startTimeRef.current) / 1000);
            const finalMime = recorder.mimeType || mimeType || 'audio/webm';
            const blob = new Blob(chunksRef.current, { type: finalMime });
            cleanupStreams();

            const check = await validateAudioBlobPlayable(blob, elapsedSec);
            if (!check.valid) {
              lastRecordedAudioRef.current = null;
              setRecordedAudio(null);
              setRecordingState('error');
              setError(
                check.error ??
                  'Recording is empty or unplayable. Verify microphone input and try again.'
              );
              const resolvers = pendingStopResolversRef.current.splice(0);
              for (const res of resolvers) res(null);
              return;
            }

            const url = URL.createObjectURL(blob);
            const nextAudio: RecordedAudio = {
              blob,
              url,
              mimeType: finalMime,
              durationSec: check.durationSec,
              byteSize: blob.size,
            };
            lastRecordedAudioRef.current = nextAudio;
            setRecordedAudio(nextAudio);
            setDurationSec(Math.max(1, Math.round(check.durationSec)));
            setRecordingState('stopped');
            const resolvers = pendingStopResolversRef.current.splice(0);
            for (const res of resolvers) res(nextAudio);
          };

          recorder.start(250);
        } else {
          mediaRecorderRef.current = null;
        }

        startTimeRef.current = Date.now();
        setRecordingState('recording');
        timerRef.current = window.setInterval(() => {
          setDurationSec(Math.floor((Date.now() - startTimeRef.current) / 1000));
        }, 250);

        return true;
      } catch (err) {
        const message = normalizeMicrophoneError(err);
        if (err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
          setPermission('denied');
        }
        setError(message);
        setRecordingState('error');
        cleanupStreams();
        return false;
      }
    },
    [cleanupStreams, refreshDevices]
  );

  const stopRecording = useCallback((): Promise<RecordedAudio | null> => {
    flushPcm();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      return new Promise((resolve) => {
        let settled = false;
        const finish = (audio: RecordedAudio | null) => {
          if (settled) return;
          settled = true;
          resolve(audio);
        };
        pendingStopResolversRef.current.push(finish);
        window.setTimeout(() => {
          finish(lastRecordedAudioRef.current);
        }, 2500);
        try {
          mediaRecorderRef.current?.stop();
        } catch {
          cleanupStreams();
          setRecordingState('stopped');
          finish(lastRecordedAudioRef.current);
        }
      });
    }
    cleanupStreams();
    setRecordingState('stopped');
    return Promise.resolve(lastRecordedAudioRef.current);
  }, [cleanupStreams, flushPcm]);

  const clearRecording = useCallback(() => {
    lastRecordedAudioRef.current = null;
    setRecordedAudio((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return null;
    });
    setDurationSec(0);
    setPcmFramesSent(0);
    setRecordingState('idle');
    setError(null);
  }, []);

  const restoreRecordedAudio = useCallback((restored: RecordedAudio | null) => {
    lastRecordedAudioRef.current = restored;
    setRecordedAudio((prev) => {
      if (prev?.url && prev.url !== restored?.url) URL.revokeObjectURL(prev.url);
      return restored;
    });
    if (restored) {
      setDurationSec(Math.max(1, Math.round(restored.durationSec)));
      setRecordingState('stopped');
    } else {
      setDurationSec(0);
      setRecordingState('idle');
    }
    setError(null);
  }, []);

  return {
    permission,
    deviceState,
    devices,
    activeDeviceLabel,
    recordingState,
    recording: recordingState === 'recording',
    durationSec,
    audioLevel,
    pcmStreamActive,
    pcmFramesSent,
    recordedAudio,
    error,
    startRecording,
    stopRecording,
    flushPcm,
    clearRecording,
    restoreRecordedAudio,
    refreshDevices,
    checkPermission,
  };
}
