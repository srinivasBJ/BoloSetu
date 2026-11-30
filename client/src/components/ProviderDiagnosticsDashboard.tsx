import React, { useRef, useState } from 'react';
import {
  Alert02Icon,
  CheckmarkCircle02Icon,
  InformationCircleIcon,
  Mic01Icon,
  RefreshIcon,
  VolumeHighIcon,
} from '@hugeicons/core-free-icons';
import type {
  ProviderDiagnosticProbeResult,
  ProviderProbeId,
  ProviderProbeState,
  VoiceProfileId,
} from '@shared/types.js';
import type {
  AudioInputDeviceInfo,
  MicPermissionState,
  RecordedAudio,
} from '../hooks/useAudioRecorder.ts';
import { runBackendDiagnosticProbe } from '../services/apiClient.ts';
import type { UserPreferences } from '../types/storage.ts';
import { Icon } from './ui/Icon.tsx';

interface ProviderDiagnosticsDashboardProps {
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  isOffline: boolean;
  sarvamSpeechConfigured: boolean;
  sarvamTtsConfigured: boolean;
  sarvamChatConfigured: boolean;
  sttModel: string;
  translateModel: string;
  ttsModel: string;
  chatModel: string;
  devices: AudioInputDeviceInfo[];
  micPermissionStatus: MicPermissionState;
  micRecordingState: string;
  micAudioLevel: number;
  micRecordedAudio: RecordedAudio | null;
  micError: string | null;
  onRefreshDevices: () => Promise<void>;
  onStartMicTest: () => Promise<void>;
  onStopMicTest: () => void;
}

const PROBE_BADGE_STYLES: Record<ProviderProbeState, string> = {
  last_test_passed: 'border-accent-teal bg-[#E6F4F0] text-[#0B534B]',
  ready: 'border-accent-teal bg-[#E6F4F0] text-[#0B534B]',
  configured_untested: 'border-accent-royal/60 bg-lavender text-ink',
  consent_disabled: 'border-amber-700/60 bg-amber-100 text-amber-950',
  missing_credentials: 'border-accent-saffron bg-[#FDECEC] text-[#991B1B]',
  auth_failed: 'border-accent-saffron bg-[#FDECEC] text-[#991B1B]',
  network_failed: 'border-accent-saffron bg-[#FDECEC] text-[#991B1B]',
  upstream_unavailable: 'border-accent-saffron bg-[#FDECEC] text-[#991B1B]',
  last_test_failed: 'border-accent-saffron bg-[#FDECEC] text-[#991B1B]',
  offline: 'border-ink/40 bg-paper text-ink-muted',
};

function defaultInitialProbe(params: {
  id: ProviderProbeId;
  configured: boolean;
  allowCloud: boolean;
  isOffline: boolean;
  model: string;
}): ProviderDiagnosticProbeResult {
  const now = '';
  if (params.isOffline) {
    return {
      providerId: params.id,
      state: 'offline',
      statusLabel: 'Offline',
      stateless: params.id !== 'speech_realtime',
      lastTestedAt: now,
      model: params.model,
      message: 'Offline mode active — upstream probes paused.',
      remediation: 'Reconnect to internet or disable Simulate Offline to run diagnostics.',
    };
  }
  if (!params.configured) {
    return {
      providerId: params.id,
      state: 'missing_credentials',
      statusLabel: 'Missing credentials',
      stateless: params.id !== 'speech_realtime',
      lastTestedAt: now,
      model: params.model,
      message: 'SARVAM_API_KEY is not configured in server environment.',
      remediation: 'Set SARVAM_API_KEY in .env and restart the backend server.',
    };
  }
  if (!params.allowCloud) {
    return {
      providerId: params.id,
      state: 'consent_disabled',
      statusLabel: 'Consent disabled',
      stateless: params.id !== 'speech_realtime',
      lastTestedAt: now,
      model: params.model,
      message: 'Cloud consent toggle is off in Settings.',
      remediation: 'Enable the matching cloud permission toggle to test upstream APIs.',
    };
  }
  return {
    providerId: params.id,
    state: 'configured_untested',
    statusLabel: 'Configured — click Check Connection',
    stateless: params.id !== 'speech_realtime',
    lastTestedAt: now,
    model: params.model,
    message:
      params.id === 'speech_realtime'
        ? 'No WebSocket handshake verified in this session yet.'
        : 'Stateless REST endpoint configured — run Check Connection to test authentication and reachability.',
    remediation: 'Click Check Connection to run a genuine backend probe.',
  };
}

export const ProviderDiagnosticsDashboard: React.FC<ProviderDiagnosticsDashboardProps> = ({
  prefs,
  onUpdatePrefs,
  isOffline,
  sarvamSpeechConfigured,
  sarvamTtsConfigured,
  sarvamChatConfigured,
  sttModel,
  translateModel,
  ttsModel,
  chatModel,
  devices,
  micPermissionStatus,
  micRecordingState,
  micAudioLevel,
  micRecordedAudio,
  micError,
  onRefreshDevices,
  onStartMicTest,
  onStopMicTest,
}) => {
  const [probes, setProbes] = useState<Partial<Record<ProviderProbeId, ProviderDiagnosticProbeResult>>>({});
  const [running, setRunning] = useState<Partial<Record<ProviderProbeId | 'all', boolean>>>({});
  const [voicePlayStatus, setVoicePlayStatus] = useState<string | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  const allowForProvider = (id: ProviderProbeId): boolean => {
    if (id === 'speech_realtime' || id === 'speech_rest_batch') return prefs.allowCloudSpeech;
    if (id === 'translation') return prefs.allowCloudTranslation;
    if (id === 'tts') return prefs.allowCloudTts;
    return prefs.allowCloudReasoning;
  };

  const getProbe = (id: ProviderProbeId): ProviderDiagnosticProbeResult => {
    if (probes[id]) return probes[id]!;
    const configured =
      id === 'tts'
        ? sarvamTtsConfigured
        : id === 'orchestrator'
          ? sarvamChatConfigured
          : sarvamSpeechConfigured;
    const model =
      id === 'translation'
        ? translateModel
        : id === 'tts'
          ? ttsModel
          : id === 'orchestrator'
            ? chatModel
            : sttModel;
    return defaultInitialProbe({
      id,
      configured,
      allowCloud: allowForProvider(id),
      isOffline,
      model,
    });
  };

  const playBase64Audio = async (base64?: string, mimeType?: string) => {
    if (!base64) return;
    try {
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
      const url = URL.createObjectURL(blob);
      if (audioElRef.current) {
        audioElRef.current.pause();
      }
      const el = new Audio(url);
      audioElRef.current = el;
      el.onended = () => URL.revokeObjectURL(url);
      await el.play();
      setVoicePlayStatus('Playing verified Sarvam test audio.');
    } catch {
      setVoicePlayStatus('Test audio generated on backend, but browser autoplay was blocked.');
    }
  };

  const executeProbe = async (
    id: ProviderProbeId,
    options?: { runSample?: boolean; languageCode?: string }
  ) => {
    if (isOffline) {
      setProbes((prev) => ({
        ...prev,
        [id]: {
          providerId: id,
          state: 'offline',
          statusLabel: 'Offline',
          stateless: id !== 'speech_realtime',
          lastTestedAt: new Date().toISOString(),
          message: 'Offline mode active — reconnect before running upstream probe.',
          remediation: 'Connect to the internet and turn off Simulate Offline.',
        },
      }));
      return;
    }

    setRunning((prev) => ({ ...prev, [id]: true }));
    if (id === 'tts' && options?.languageCode) {
      setVoicePlayStatus(`Synthesizing live ${options.languageCode} voice test...`);
    }
    try {
      const res = await runBackendDiagnosticProbe({
        provider: id,
        allowCloud: allowForProvider(id),
        runSample: Boolean(options?.runSample),
        languageCode: options?.languageCode,
        voiceProfile: (prefs.voiceProfile ?? 'reference_v3') as VoiceProfileId,
        speaker: prefs.voiceSpeaker,
        pace: prefs.voicePace ?? 0.92,
      });
      setProbes((prev) => ({ ...prev, [id]: res }));
      if (id === 'tts' && res.audioBase64) {
        await playBase64Audio(res.audioBase64, res.mimeType);
      }
    } finally {
      setRunning((prev) => ({ ...prev, [id]: false }));
    }
  };

  const handleRunAllDiagnostics = async () => {
    setRunning((prev) => ({ ...prev, all: true }));
    try {
      await Promise.all([
        executeProbe('speech_realtime', { runSample: false }),
        executeProbe('speech_rest_batch', { runSample: false }),
        executeProbe('translation', { runSample: false }),
        executeProbe('tts', { runSample: false }),
        executeProbe('orchestrator', { runSample: false }),
        onRefreshDevices(),
      ]);
    } finally {
      setRunning((prev) => ({ ...prev, all: false }));
    }
  };

  const sttRealtime = getProbe('speech_realtime');
  const sttRestBatch = getProbe('speech_rest_batch');
  const transProbe = getProbe('translation');
  const ttsProbe = getProbe('tts');
  const orchProbe = getProbe('orchestrator');

  const isFailedState = (state: ProviderProbeState) =>
    state === 'auth_failed' ||
    state === 'network_failed' ||
    state === 'upstream_unavailable' ||
    state === 'last_test_failed';

  const renderProbeStatus = (probe: ProviderDiagnosticProbeResult, onRetry: () => void) => (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="text-ink-muted">
          Model: <strong className="font-mono text-ink">{probe.model || 'sarvam'}</strong>
          {typeof probe.latencyMs === 'number' ? ` · ${probe.latencyMs}ms` : ''}
          {probe.lastTestedAt ? ` · Tested ${new Date(probe.lastTestedAt).toLocaleTimeString()}` : ''}
        </span>
        {probe.stateless && (
          <span className="font-mono text-[10px] text-ink-subtle">Stateless HTTP API</span>
        )}
      </div>
      <p className="text-[11px] text-ink">{probe.message}</p>
      {probe.sampleOutput && (
        <div className="rounded-lg border border-ink/20 bg-surface px-2.5 py-1.5 font-mono text-[10px] text-ink">
          Sample output: {probe.sampleOutput}
        </div>
      )}
      {isFailedState(probe.state) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent-saffron/60 bg-[#FDECEC] px-2.5 py-1.5 text-[11px] text-[#991B1B]">
          <span>{probe.remediation}</span>
          <button
            type="button"
            onClick={onRetry}
            className="underline font-bold shrink-0"
          >
            Retry
          </button>
        </div>
      )}
    </div>
  );

  return (
    <section className="frosh-card p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-muted">
            Interactive Provider Probes &amp; Hardware Checks
          </div>
          <h2 className="text-lg font-extrabold tracking-tight text-ink">
            Provider Connections &amp; Diagnostics
          </h2>
          <p className="text-xs text-ink-muted mt-0.5 max-w-2xl">
            Run real backend verification probes against Sarvam endpoints without exposing your API
            key. Stateless REST services report &ldquo;Last connection test passed&rdquo; with
            timestamps rather than fake persistent sessions.
          </p>
        </div>

        <button
          type="button"
          disabled={Boolean(running.all) || isOffline}
          onClick={handleRunAllDiagnostics}
          className="csss-pill inline-flex items-center gap-1.5 bg-ink px-4 py-2 text-xs font-semibold text-cream hover:opacity-90 disabled:opacity-50"
        >
          <Icon icon={RefreshIcon} className="h-3.5 w-3.5" />
          {running.all ? 'Running All Checks...' : 'Run All Diagnostics'}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        {/* 1. Speech Recognition (Realtime WebSocket + Batch/REST) */}
        <div className="rounded-xl border-[1.5px] border-ink/50 bg-paper p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold text-ink">Speech Recognition (Realtime + Batch)</h3>
            <span
              className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                PROBE_BADGE_STYLES[sttRealtime.state]
              }`}
            >
              {sttRealtime.statusLabel}
            </span>
          </div>

          {renderProbeStatus(sttRealtime, () => executeProbe('speech_realtime', { runSample: false }))}

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={Boolean(running.speech_realtime) || isOffline}
              onClick={() => executeProbe('speech_realtime', { runSample: false })}
              className="csss-pill bg-surface px-3 py-1 font-semibold text-ink hover:bg-lavender disabled:opacity-50"
            >
              {running.speech_realtime ? 'Probing WS...' : 'Check Connection'}
            </button>
            <button
              type="button"
              disabled={Boolean(running.speech_realtime) || isOffline}
              onClick={() => executeProbe('speech_realtime', { runSample: false })}
              className="csss-pill bg-lavender px-3 py-1 font-semibold text-ink hover:bg-surface disabled:opacity-50"
            >
              Reconnect WS
            </button>
            <button
              type="button"
              disabled={Boolean(running.speech_rest_batch) || isOffline}
              onClick={() => executeProbe('speech_rest_batch', { runSample: true })}
              className="csss-pill bg-surface px-3 py-1 font-medium text-ink hover:bg-lavender disabled:opacity-50"
              title="Sends a tiny 0.45s WAV sample (billed API call) to test REST & Batch auth"
            >
              {running.speech_rest_batch ? 'Testing Sample...' : 'Run Sample Test'}
            </button>
          </div>

          <div className="border-t border-ink/15 pt-2">
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span className="font-semibold text-ink">REST (&le;30s) &amp; Batch (&gt;30s) Pipeline</span>
              <span
                className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                  PROBE_BADGE_STYLES[sttRestBatch.state]
                }`}
              >
                {sttRestBatch.statusLabel}
              </span>
            </div>
            {renderProbeStatus(sttRestBatch, () => executeProbe('speech_rest_batch', { runSample: false }))}
          </div>
        </div>

        {/* 2. Translation Card */}
        <div className="rounded-xl border-[1.5px] border-ink/50 bg-paper p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold text-ink">Text Translation (Mayura v1)</h3>
            <span
              className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                PROBE_BADGE_STYLES[transProbe.state]
              }`}
            >
              {transProbe.statusLabel}
            </span>
          </div>

          {renderProbeStatus(transProbe, () => executeProbe('translation', { runSample: false }))}

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={Boolean(running.translation) || isOffline}
              onClick={() => executeProbe('translation', { runSample: false })}
              className="csss-pill bg-surface px-3 py-1 font-semibold text-ink hover:bg-lavender disabled:opacity-50"
            >
              {running.translation ? 'Testing...' : 'Check Connection'}
            </button>
            <button
              type="button"
              disabled={Boolean(running.translation) || isOffline}
              onClick={() => executeProbe('translation', { runSample: true })}
              className="csss-pill bg-surface px-3 py-1 font-medium text-ink hover:bg-lavender disabled:opacity-50"
            >
              Run Sample Test (en→hi)
            </button>
          </div>
        </div>

        {/* 3. Text-to-Speech Card + 4 Language Voice Tests */}
        <div className="rounded-xl border-[1.5px] border-ink/50 bg-paper p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold text-ink">Text-to-Speech (Unified Voice Engine)</h3>
            <span
              className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                PROBE_BADGE_STYLES[ttsProbe.state]
              }`}
            >
              {ttsProbe.statusLabel}
            </span>
          </div>

          {renderProbeStatus(ttsProbe, () => executeProbe('tts', { runSample: false }))}

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={Boolean(running.tts) || isOffline}
              onClick={() => executeProbe('tts', { runSample: false })}
              className="csss-pill bg-surface px-3 py-1 font-semibold text-ink hover:bg-lavender disabled:opacity-50"
            >
              {running.tts ? 'Checking...' : 'Check Connection'}
            </button>
            {[
              { code: 'hi-IN', label: 'Test Hindi Voice' },
              { code: 'te-IN', label: 'Test Telugu Voice' },
              { code: 'gu-IN', label: 'Test Gujarati Voice' },
              { code: 'en-IN', label: 'Test English Voice' },
            ].map((lang) => (
              <button
                key={lang.code}
                type="button"
                disabled={Boolean(running.tts) || isOffline}
                onClick={() =>
                  executeProbe('tts', { runSample: true, languageCode: lang.code })
                }
                className="inline-flex items-center gap-1 rounded-full border border-ink/40 bg-surface px-2.5 py-1 font-mono text-[10px] font-semibold text-ink hover:bg-lavender disabled:opacity-50"
              >
                <Icon icon={VolumeHighIcon} className="h-3 w-3 text-accent-royal" />
                {lang.label}
              </button>
            ))}
          </div>
          {voicePlayStatus && (
            <p role="status" aria-live="polite" className="text-[11px] text-[#0B534B]">
              {voicePlayStatus}
            </p>
          )}
        </div>

        {/* 4. Conversational Orchestrator */}
        <div className="rounded-xl border-[1.5px] border-ink/50 bg-paper p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold text-ink">Conversational Orchestrator</h3>
            <span
              className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                PROBE_BADGE_STYLES[orchProbe.state]
              }`}
            >
              {orchProbe.statusLabel}
            </span>
          </div>

          {renderProbeStatus(orchProbe, () => executeProbe('orchestrator', { runSample: false }))}

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={Boolean(running.orchestrator) || isOffline}
              onClick={() => executeProbe('orchestrator', { runSample: false })}
              className="csss-pill bg-surface px-3 py-1 font-semibold text-ink hover:bg-lavender disabled:opacity-50"
            >
              {running.orchestrator ? 'Testing...' : 'Check Connection'}
            </button>
            <button
              type="button"
              disabled={Boolean(running.orchestrator) || isOffline}
              onClick={() => executeProbe('orchestrator', { runSample: true })}
              className="csss-pill bg-surface px-3 py-1 font-medium text-ink hover:bg-lavender disabled:opacity-50"
            >
              Run Sample Request
            </button>
          </div>
        </div>

        {/* 5. Microphone Hardware & Device Selector (Spans Full Row on Desktop) */}
        <div className="md:col-span-2 rounded-xl border-[1.5px] border-ink/50 bg-paper p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-ink">Microphone Hardware &amp; Live Recording Test</h3>
            <span
              className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                micPermissionStatus === 'denied'
                  ? 'border-accent-saffron bg-[#FDECEC] text-[#991B1B]'
                  : micPermissionStatus === 'granted' || devices.length > 0
                    ? 'border-accent-teal bg-[#E6F4F0] text-[#0B534B]'
                    : 'border-ink/40 bg-surface text-ink-muted'
              }`}
            >
              Permission: {micPermissionStatus} · {devices.length} input device{devices.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div>
              <label htmlFor="pref-mic-device" className="block font-semibold text-ink mb-1">
                Select Input Device
              </label>
              <select
                id="pref-mic-device"
                value={prefs.preferredInputDeviceId || ''}
                onChange={(e) =>
                  onUpdatePrefs({ preferredInputDeviceId: e.target.value || undefined })
                }
                className="w-full rounded-xl border border-ink/60 bg-surface px-3 py-2 text-xs text-ink focus:border-accent-royal focus:outline-none"
              >
                <option value="">System Default Microphone</option>
                {devices.map((dev, idx) => (
                  <option key={dev.deviceId || `mic-${idx}`} value={dev.deviceId}>
                    {dev.label || `Microphone Input ${idx + 1}`}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onRefreshDevices}
                className="csss-pill bg-surface px-3 py-2 font-semibold text-ink hover:bg-lavender"
              >
                Check Microphone Devices
              </button>
              {micRecordingState !== 'recording' ? (
                <button
                  type="button"
                  onClick={onStartMicTest}
                  className="csss-pill inline-flex items-center gap-1.5 bg-accent-teal px-3.5 py-2 font-semibold text-white hover:bg-accent-tealHover"
                >
                  <Icon icon={Mic01Icon} className="h-3.5 w-3.5" />
                  Start Recording Test
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onStopMicTest}
                  className="csss-pill bg-[#FDECEC] border-accent-saffron px-3.5 py-2 font-semibold text-[#991B1B]"
                >
                  Stop Recording Test
                </button>
              )}
            </div>
          </div>

          {micRecordingState === 'recording' && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] font-mono text-ink-muted">
                <span>Live Input Level</span>
                <span>{Math.round(micAudioLevel * 100)}%</span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-surface border border-ink/30 overflow-hidden">
                <div
                  className="h-full bg-accent-teal transition-all duration-100"
                  style={{ width: `${Math.min(100, Math.max(4, Math.round(micAudioLevel * 100)))}%` }}
                />
              </div>
            </div>
          )}

          {micError && (
            <div className="flex items-start gap-2 rounded-lg border border-accent-saffron bg-[#FDECEC] p-2.5 text-[11px] text-[#991B1B]">
              <Icon icon={Alert02Icon} className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{micError}</span>
            </div>
          )}

          {micRecordedAudio && (
            <div className="rounded-xl border border-ink/25 bg-surface p-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-ink">
                Recorded Sample: {micRecordedAudio.durationSec.toFixed(1)}s ·{' '}
                {Math.round(micRecordedAudio.byteSize / 1024)} KB ({micRecordedAudio.mimeType})
              </span>
              <audio
                controls
                src={micRecordedAudio.url}
                className="h-8 max-w-full"
                preload="metadata"
              />
            </div>
          )}

          <div className="flex items-start gap-2 text-[11px] text-ink-muted">
            <Icon icon={InformationCircleIcon} className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span>
              Selected input device persists locally in preferences and automatically falls back to
              default if unplugged.
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 text-[11px] text-ink-subtle">
        <Icon icon={CheckmarkCircle02Icon} className="h-3.5 w-3.5 text-accent-teal" />
        <span>
          Note: Sample tests run tiny short requests (charged per Sarvam API usage). Connection
          checks never store or expose raw API keys in the browser.
        </span>
      </div>
    </section>
  );
};
