import React, { useEffect, useRef, useState } from 'react';
import {
  Alert02Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  Delete02Icon,
  Download01Icon,
  RefreshIcon,
  Upload01Icon,
  VolumeHighIcon,
} from '@hugeicons/core-free-icons';
import { SUPPORTED_LANGUAGES, getLanguageConfig } from '@shared/languages.js';
import {
  CENTRAL_VOICE_REGISTRY,
  VOICE_SPEAKER_CATALOG,
} from '@shared/voiceRegistry.js';
import type { SyncExecutionSummary } from '../hooks/useConnectivity.ts';
import { useAudioRecorder } from '../hooks/useAudioRecorder.ts';
import {
  clearAllAudioBlobs,
  clearAllOfflineData,
  deleteSyncItem,
  exportBackupJson,
  importBackupJson,
  listComplaints,
  listConversations,
  listSyncQueue,
} from '../services/indexedDb.ts';
import { speakText } from '../services/tts.ts';
import type { VoiceProfileId } from '@shared/types.js';
import type {
  BolSetuBackupPayload,
  SpeechProviderId,
  SyncQueueItem,
  TtsProviderId,
  UserPreferences,
} from '../types/storage.ts';
import { MicrophonePermissionHelp } from '../components/MicrophonePermissionHelp.tsx';
import { ProviderDiagnosticsDashboard } from '../components/ProviderDiagnosticsDashboard.tsx';
import { SplitText } from '../components/react-bits/SplitText.tsx';
import { Icon } from '../components/ui/Icon.tsx';

interface SettingsPageProps {
  prefs: UserPreferences;
  onUpdatePrefs: (next: Partial<UserPreferences>) => void;
  onResetPrefs: () => void;
  isOffline: boolean;
  syncing: boolean;
  sarvamConfigured: boolean;
  sarvamSpeechConfigured: boolean;
  sarvamTtsConfigured: boolean;
  sarvamChatConfigured?: boolean;
  sttModel?: string;
  translateModel?: string;
  ttsModel?: string;
  chatModel?: string;
  ttsSpeakers?: Record<string, string>;
  onExecuteSync: () => Promise<SyncExecutionSummary>;
  onDataChanged: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  prefs,
  onUpdatePrefs,
  onResetPrefs,
  isOffline,
  syncing,
  sarvamConfigured,
  sarvamSpeechConfigured,
  sarvamTtsConfigured,
  sarvamChatConfigured = false,
  sttModel = 'saaras:v4',
  translateModel = 'mayura:v1',
  ttsModel = 'bulbul:v4-flash',
  chatModel = 'sarvam-105b-conversations',
  onExecuteSync,
  onDataChanged,
}) => {
  const {
    permission: micPermission,
    deviceState,
    devices,
    activeDeviceLabel,
    recordingState,
    audioLevel,
    recordedAudio,
    error: micError,
    startRecording,
    stopRecording,
    refreshDevices,
    checkPermission,
  } = useAudioRecorder();

  const [queue, setQueue] = useState<SyncQueueItem[]>([]);
  const [conversationCount, setConversationCount] = useState<number>(0);
  const [audioCount, setAudioCount] = useState<number>(0);
  const [complaintCount, setComplaintCount] = useState<number>(0);
  const [swActive, setSwActive] = useState<boolean>(false);
  const [syncSummary, setSyncSummary] = useState<SyncExecutionSummary | null>(null);
  const [confirmSyncPrompt, setConfirmSyncPrompt] = useState<boolean>(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [dataActionMsg, setDataActionMsg] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState<boolean>(false);
  const [testingVoice, setTestingVoice] = useState<boolean>(false);
  const [voiceTestMsg, setVoiceTestMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadStorageCounts = async () => {
    const [q, comp, convs] = await Promise.all([
      listSyncQueue().catch(() => []),
      listComplaints().catch(() => []),
      listConversations().catch(() => []),
    ]);
    setQueue(q);
    setComplaintCount(comp.length);
    setConversationCount(convs.length);
    setAudioCount(convs.filter((c) => Boolean(c.audioBlob)).length);
    onDataChanged();
  };

  useEffect(() => {
    loadStorageCounts();
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistration().then((reg) => {
        setSwActive(Boolean(reg?.active));
      });
    }
  }, []);

  const pendingItems = queue.filter((q) => q.status === 'pending' || q.status === 'failed');

  const handleConfirmSync = async () => {
    setConfirmSyncPrompt(false);
    const summary = await onExecuteSync();
    setSyncSummary(summary);
    await loadStorageCounts();
  };

  const handleExportBackup = async () => {
    const backup = await exportBackupJson();
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bolosetu-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportStatus(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BolSetuBackupPayload;
      const res = await importBackupJson(parsed);
      setImportStatus(
        `Imported ${res.conversationsImported} conversations, ${res.complaintsImported} drafts, and ${res.queueImported} queue entries.`
      );
      await loadStorageCounts();
    } catch (err) {
      setImportStatus(
        err instanceof Error ? `Import error: ${err.message}` : 'Invalid backup file.'
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const defaultLangName =
    getLanguageConfig(prefs.preferredLanguage)?.name ?? prefs.preferredLanguage;

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Clean Cream Header Strip */}
      <div className="csss-frame p-5 sm:p-6">
        <SplitText
          text="Settings"
          as="h1"
          className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink"
        />
        <p className="font-mono text-xs text-ink-muted mt-1">
          Configure spoken languages, microphone input, privacy preferences, and local backups.
        </p>
      </div>

      {/* Frosh-Inspired Card 1 (Full Width): Language & Voice Playback */}
      <section className="frosh-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-muted">
              Voice &amp; Defaults
            </div>
            <h2 className="text-lg font-extrabold tracking-tight text-ink">
              Language &amp; Spoken Playback
            </h2>
          </div>
          <div className="text-right font-mono text-xs text-ink-muted">
            <div className="font-semibold text-ink">{defaultLangName}</div>
            <div>{prefs.autoPlayTts ? 'Auto-play On' : 'Auto-play Off'}</div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-ink/40 bg-paper p-3.5">
            <label htmlFor="pref-lang" className="block font-semibold text-ink mb-1.5">
              Default language
            </label>
            <select
              id="pref-lang"
              value={prefs.preferredLanguage}
              onChange={(e) => onUpdatePrefs({ preferredLanguage: e.target.value })}
              className="w-full rounded-lg border-[1.5px] border-ink/70 bg-surface px-3 py-2 text-sm text-ink focus:border-accent-royal focus:outline-none"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name} ({l.nativeName})
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-center justify-between rounded-xl border border-ink/40 bg-paper px-4 py-3.5 cursor-pointer hover:bg-surface transition">
            <div className="pr-3">
              <div className="font-semibold text-ink">Automatic spoken playback</div>
              <p className="text-[11px] text-ink-muted mt-0.5">
                Speak translated replies out loud automatically for the listener.
              </p>
            </div>
            <input
              type="checkbox"
              checked={prefs.autoPlayTts}
              onChange={(e) => onUpdatePrefs({ autoPlayTts: e.target.checked })}
              className="h-4 w-4 accent-accent-royal"
            />
          </label>
        </div>

        {/* Clean 3-option Target Voice Selector */}
        <div className="space-y-2 text-xs">
          <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Spoken output voice
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(
              [
                {
                  id: 'sarvam_bulbul',
                  label: 'Sarvam Natural Voice',
                  note: sarvamTtsConfigured
                    ? 'Native Telugu, Hindi, Gujarati & English'
                    : 'Needs API key setup',
                },
                {
                  id: 'browser_tts',
                  label: 'Device Browser Voice',
                  note: 'Uses matching system voice',
                },
                {
                  id: 'none',
                  label: 'Text Only (Mute)',
                  note: 'Silent text translation',
                },
              ] as Array<{ id: TtsProviderId; label: string; note: string }>
            ).map((opt) => (
              <label
                key={opt.id}
                className={`flex items-start gap-2.5 rounded-xl border-[1.5px] p-3 cursor-pointer transition ${
                  prefs.ttsProvider === opt.id
                    ? 'border-accent-teal bg-[#E6F4F0]'
                    : 'border-ink/35 bg-paper hover:bg-surface'
                }`}
              >
                <input
                  type="radio"
                  name="tts-provider"
                  checked={prefs.ttsProvider === opt.id}
                  onChange={() => onUpdatePrefs({ ttsProvider: opt.id })}
                  className="mt-0.5 accent-accent-teal"
                />
                <div>
                  <div className="font-semibold text-ink">{opt.label}</div>
                  <div className="text-[11px] text-ink-muted">{opt.note}</div>
                </div>
              </label>
            ))}
          </div>
        </div>

        {/* Unified Voice Experience & Speaker Profile (Preserves Reference Bulbul v3 + Bulbul v4 Flash) */}
        <div className="border-t border-ink/20 pt-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Voice Personality &amp; Cadence
              </div>
              <p className="text-[11px] text-ink-muted">
                Choose the classic clear 0.92× conversational voices (Priya / Kavitha / Pooja /
                Aditya) or language-locked Bulbul v4 Flash personas.
              </p>
            </div>
            <button
              type="button"
              disabled={testingVoice}
              onClick={async () => {
                setTestingVoice(true);
                setVoiceTestMsg(null);
                try {
                  const cfg = getLanguageConfig(prefs.preferredLanguage);
                  const sample = cfg?.sampleGreeting ?? 'Welcome to BoloSetu.';
                  const res = await speakText(sample, cfg?.bcp47 ?? 'hi-IN', {
                    allowCloudTts: prefs.allowCloudTts,
                    sarvamTtsConfigured,
                    isOffline,
                    preferredProvider: prefs.ttsProvider,
                    voiceProfile: prefs.voiceProfile ?? 'reference_v3',
                    speaker: prefs.voiceSpeaker,
                    pace: prefs.voicePace ?? 0.92,
                  });
                  setVoiceTestMsg(res.message);
                } finally {
                  setTestingVoice(false);
                }
              }}
              className="csss-pill inline-flex items-center gap-1.5 bg-ink px-4 py-1.5 font-semibold text-cream hover:opacity-90 disabled:opacity-50"
            >
              <Icon icon={VolumeHighIcon} className="h-3.5 w-3.5" />
              {testingVoice ? 'Playing sample...' : `Test ${defaultLangName} Voice`}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(Object.keys(CENTRAL_VOICE_REGISTRY) as VoiceProfileId[]).map((profId) => {
              const prof = CENTRAL_VOICE_REGISTRY[profId];
              const active = (prefs.voiceProfile ?? 'reference_v3') === profId;
              return (
                <label
                  key={profId}
                  className={`flex items-start gap-2.5 rounded-xl border-[1.5px] p-3 cursor-pointer transition ${
                    active
                      ? 'border-accent-royal bg-[#E6E8FA]/60'
                      : 'border-ink/35 bg-paper hover:bg-surface'
                  }`}
                >
                  <input
                    type="radio"
                    name="voice-profile"
                    checked={active}
                    onChange={() => {
                      setVoiceTestMsg(null);
                      onUpdatePrefs({
                        voiceProfile: profId,
                        voiceSpeaker: 'auto',
                        voicePace: prof.defaultPace,
                      });
                    }}
                    className="mt-0.5 accent-accent-royal"
                  />
                  <div>
                    <div className="font-semibold text-ink">{prof.label}</div>
                    <div className="text-[11px] text-ink-muted">{prof.description}</div>
                  </div>
                </label>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl border border-ink/40 bg-paper p-3">
              <label htmlFor="pref-speaker" className="block font-semibold text-ink mb-1">
                Voice speaker persona
              </label>
              <select
                id="pref-speaker"
                value={prefs.voiceSpeaker ?? 'auto'}
                onChange={(e) => {
                  setVoiceTestMsg(null);
                  onUpdatePrefs({ voiceSpeaker: e.target.value });
                }}
                className="w-full rounded-lg border-[1.5px] border-ink/70 bg-surface px-3 py-2 text-xs text-ink focus:border-accent-royal focus:outline-none"
              >
                {VOICE_SPEAKER_CATALOG.filter(
                  (s) =>
                    s.model === 'any' ||
                    s.model ===
                      CENTRAL_VOICE_REGISTRY[prefs.voiceProfile ?? 'reference_v3'].model
                ).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-xl border border-ink/40 bg-paper p-3">
              <label htmlFor="pref-pace" className="block font-semibold text-ink mb-1">
                Speaking cadence (Pace: {(prefs.voicePace ?? 0.92).toFixed(2)}×)
              </label>
              <input
                id="pref-pace"
                type="range"
                min="0.75"
                max="1.25"
                step="0.01"
                value={prefs.voicePace ?? 0.92}
                onChange={(e) => onUpdatePrefs({ voicePace: Number(e.target.value) })}
                className="w-full accent-accent-royal"
              />
              <div className="flex justify-between font-mono text-[10px] text-ink-subtle mt-0.5">
                <span>0.75× Slower</span>
                <span>0.92× Classic</span>
                <span>1.25× Brisk</span>
              </div>
            </div>
          </div>

          {voiceTestMsg && (
            <div role="status" aria-live="polite" className="font-mono text-[11px] text-[#0B534B]">
              {voiceTestMsg}
            </div>
          )}
        </div>
      </section>

      {/* Frosh-Inspired Row 2 (Two Side-by-Side Cards: Speech Input | Privacy & Offline) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
        {/* Left Card: Microphone & Speech Recognition */}
        <section className="frosh-card p-5 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                  Audio Capture
                </div>
                <h2 className="text-lg font-extrabold tracking-tight text-ink">
                  Microphone &amp; Speech
                </h2>
              </div>
              <button
                type="button"
                onClick={checkPermission}
                className="csss-pill inline-flex items-center gap-1.5 bg-paper px-3 py-1 font-mono text-[11px] font-medium text-ink hover:bg-surface"
              >
                <Icon icon={RefreshIcon} className="h-3.5 w-3.5" />
                Check Microphone
              </button>
            </div>

            <div className="rounded-xl border border-ink/35 bg-paper px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-ink">
                {deviceState === 'no_microphone'
                  ? 'No microphone detected'
                  : activeDeviceLabel || 'Microphone ready'}
              </span>
              <span className="font-mono text-[11px] text-ink-muted">
                Permission: {micPermission}
              </span>
            </div>

            <MicrophonePermissionHelp
              permission={micPermission}
              deviceState={deviceState}
              error={micError}
              onRetryCheck={checkPermission}
            />

            <div className="space-y-2 text-xs">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Recognition mode
              </div>
              {(
                [
                  {
                    id: 'sarvam_realtime',
                    title: 'Live Streaming Speech (Recommended)',
                    desc: 'Words appear live as you speak across Indian languages.',
                  },
                  {
                    id: 'sarvam_saaras',
                    title: 'Short Recording Fallback',
                    desc: 'Transcribes after you finish speaking.',
                  },
                  {
                    id: 'browser_speech',
                    title: 'Browser Built-in Speech',
                    desc: 'Standard Web Speech fallback when supported.',
                  },
                  {
                    id: 'manual_audio',
                    title: 'Local Recording + Manual Text',
                    desc: 'Works completely offline; type or pick phrases manually.',
                  },
                ] as Array<{ id: SpeechProviderId; title: string; desc: string }>
              ).map((opt) => (
                <label
                  key={opt.id}
                  className={`flex items-start gap-2.5 rounded-xl border-[1.5px] p-2.5 cursor-pointer transition ${
                    prefs.speechProvider === opt.id
                      ? 'border-accent-teal bg-[#E6F4F0]'
                      : 'border-ink/35 bg-paper hover:bg-surface'
                  }`}
                >
                  <input
                    type="radio"
                    name="speech-provider"
                    checked={prefs.speechProvider === opt.id}
                    onChange={() => onUpdatePrefs({ speechProvider: opt.id })}
                    className="mt-0.5 accent-accent-teal"
                  />
                  <div>
                    <div className="font-semibold text-ink">{opt.title}</div>
                    <div className="text-[11px] text-ink-muted">{opt.desc}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-ink/15 text-xs">
            <div className="rounded-xl border border-ink/35 bg-paper px-3.5 py-2.5 space-y-1">
              <label htmlFor="stt-mode-select" className="block font-semibold text-ink">
                Transcript script style
              </label>
              <select
                id="stt-mode-select"
                value={prefs.sttMode}
                onChange={(e) =>
                  onUpdatePrefs({
                    sttMode: e.target.value === 'codemix' ? 'codemix' : 'transcribe',
                  })
                }
                className="w-full rounded-lg border border-ink/40 bg-surface px-2.5 py-1.5 text-xs text-ink"
              >
                <option value="transcribe">Native script (Default)</option>
                <option value="codemix">Code-mixed (Native + English words)</option>
              </select>
            </div>

            <label className="flex items-center justify-between rounded-xl border border-ink/35 bg-paper px-3.5 py-2.5 cursor-pointer hover:bg-surface transition">
              <span className="font-medium text-ink">Allow live cloud speech recognition</span>
              <input
                type="checkbox"
                checked={prefs.allowCloudSpeech}
                onChange={(e) => onUpdatePrefs({ allowCloudSpeech: e.target.checked })}
                className="h-4 w-4 accent-accent-royal"
              />
            </label>

            <label className="flex items-center justify-between rounded-xl border border-ink/35 bg-paper px-3.5 py-2.5 cursor-pointer hover:bg-surface transition">
              <span className="font-medium text-ink">Allow natural cloud voice output</span>
              <input
                type="checkbox"
                aria-label="Allow cloud speech synthesis"
                checked={prefs.allowCloudTts}
                onChange={(e) => onUpdatePrefs({ allowCloudTts: e.target.checked })}
                className="h-4 w-4 accent-accent-royal"
              />
            </label>
          </div>
        </section>

        {/* Right Card: Privacy & Offline Behavior */}
        <section className="frosh-card frosh-card-alt p-5 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                  Local First
                </div>
                <h2 className="text-lg font-extrabold tracking-tight text-ink">
                  Privacy &amp; Offline Mode
                </h2>
              </div>
              <span
                className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                  isOffline
                    ? 'border-accent-saffron bg-[#FDECEC] text-[#991B1B]'
                    : 'border-accent-teal bg-[#E6F4F0] text-[#0B534B]'
                }`}
              >
                {isOffline ? 'Offline' : 'Ready'}
              </span>
            </div>

            <div className="space-y-2.5 text-xs">
              <label className="flex items-center justify-between rounded-xl border border-ink/35 bg-paper px-3.5 py-3 cursor-pointer hover:bg-surface transition">
                <div className="pr-3">
                  <div className="font-semibold text-ink">Save voice recordings on device</div>
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    Keep spoken audio clips inside local browser storage.
                  </p>
                </div>
                <input
                  type="checkbox"
                  aria-label="Save Raw Audio Locally in IndexedDB"
                  checked={prefs.saveAudioLocally}
                  onChange={(e) => onUpdatePrefs({ saveAudioLocally: e.target.checked })}
                  className="h-4 w-4 accent-accent-royal"
                />
              </label>

              <label className="flex items-center justify-between rounded-xl border border-ink/35 bg-paper px-3.5 py-3 cursor-pointer hover:bg-surface transition">
                <div className="pr-3">
                  <div className="font-semibold text-ink">Allow cloud translation</div>
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    {sarvamConfigured
                      ? 'Enables live translation for any custom sentence when online.'
                      : 'Needs cloud key; offline demo phrases stay active.'}
                  </p>
                </div>
                <input
                  type="checkbox"
                  aria-label="Allow Sarvam Cloud Translation"
                  checked={prefs.allowCloudTranslation}
                  onChange={(e) => onUpdatePrefs({ allowCloudTranslation: e.target.checked })}
                  className="h-4 w-4 accent-accent-royal"
                />
              </label>

              <label className="flex items-center justify-between rounded-xl border border-ink/35 bg-paper px-3.5 py-3 cursor-pointer hover:bg-surface transition">
                <div className="pr-3">
                  <div className="font-semibold text-ink">Simulate Offline Mode</div>
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    Test offline phrasebooks and sync queue without disconnecting Wi-Fi.
                  </p>
                </div>
                <input
                  type="checkbox"
                  aria-label="Simulate Offline Mode"
                  checked={prefs.simulateOffline}
                  onChange={(e) => onUpdatePrefs({ simulateOffline: e.target.checked })}
                  className="h-4 w-4 accent-accent-saffron"
                />
              </label>

              <label className="flex items-center justify-between rounded-xl border border-ink/35 bg-paper px-3.5 py-3 cursor-pointer hover:bg-surface transition">
                <div className="pr-3">
                  <div className="font-semibold text-ink">Smart Civic Help routing</div>
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    Draft neighborhood issue reports automatically when spoken in Auto-route mode.
                  </p>
                </div>
                <input
                  type="checkbox"
                  aria-label="Allow Sarvam-105B voice-agent routing"
                  checked={prefs.allowCloudReasoning}
                  onChange={(e) => onUpdatePrefs({ allowCloudReasoning: e.target.checked })}
                  className="h-4 w-4 accent-accent-royal"
                />
              </label>
            </div>
          </div>

          <div className="rounded-xl border border-ink/30 bg-paper p-3.5 text-xs space-y-1">
            <div className="font-semibold text-ink">How offline vs online works</div>
            <ul className="list-disc list-inside text-[11px] text-ink-muted space-y-0.5">
              <li>Audio recording &amp; local history always stay on your device.</li>
              <li>Verified civic &amp; greeting phrases translate even with zero signal.</li>
              <li>Live speech recognition &amp; open-ended translation activate when online.</li>
            </ul>
          </div>
        </section>
      </div>

      {/* Frosh-Inspired Card 3 (Full Width): Offline Storage & Backups */}
      <section className="frosh-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-muted">
              Device Storage
            </div>
            <h2 className="text-lg font-extrabold tracking-tight text-ink">
              Offline Storage &amp; Backups
            </h2>
          </div>

          <div className="text-right font-mono text-xs text-ink-muted">
            <div className="font-semibold text-ink">
              {conversationCount} conversations · {complaintCount} drafts
            </div>
            <div>
              {audioCount} audio clip(s) · Cache {swActive ? 'Ready' : 'Loading'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink/35 bg-paper px-4 py-3">
          <span className="text-xs font-medium text-ink">
            Pending sync queue: <strong>{pendingItems.length}</strong> item(s)
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportBackup}
              className="csss-pill inline-flex items-center gap-1.5 bg-surface px-3.5 py-1.5 text-xs font-medium text-ink hover:bg-lavender"
            >
              <Icon icon={Download01Icon} className="h-3.5 w-3.5" />
              Export Backup
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="csss-pill inline-flex items-center gap-1.5 bg-surface px-3.5 py-1.5 text-xs font-medium text-ink hover:bg-lavender"
            >
              <Icon icon={Upload01Icon} className="h-3.5 w-3.5" />
              Import Backup
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={handleImportFile}
              className="hidden"
            />
            {pendingItems.length > 0 && (
              <button
                type="button"
                disabled={isOffline || syncing}
                onClick={() => setConfirmSyncPrompt(true)}
                className="csss-pill inline-flex items-center gap-1.5 bg-accent-royal px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-accent-royalHover disabled:opacity-40"
              >
                <Icon icon={RefreshIcon} className="h-3.5 w-3.5" />
                {isOffline
                  ? 'Offline — Reconnect to Sync'
                  : syncing
                    ? 'Syncing...'
                    : `Synchronise ${pendingItems.length} Record(s)`}
              </button>
            )}
          </div>
        </div>

        {importStatus && (
          <div className="rounded-xl border border-accent-teal/60 bg-[#E6F4F0] px-3.5 py-2 text-xs text-[#0B534B]">
            {importStatus}
          </div>
        )}

        {confirmSyncPrompt && (
          <div className="rounded-xl border border-amber-700/50 bg-amber-100/80 p-3.5 space-y-2 text-xs">
            <p className="font-medium text-amber-950">
              Send {pendingItems.length} queued record(s) to the prototype server (/api/sync/batch)?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleConfirmSync}
                className="rounded-full bg-ink px-3.5 py-1 font-medium text-cream"
              >
                Approve &amp; Sync Now
              </button>
              <button
                type="button"
                onClick={() => setConfirmSyncPrompt(false)}
                className="rounded-full border border-ink/40 bg-surface px-3.5 py-1 text-ink-muted"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {syncSummary && (
          <div className="rounded-xl border border-ink/35 bg-paper p-3 space-y-1.5 text-xs">
            <div className="font-semibold text-ink">
              Sync report: {syncSummary.succeeded} succeeded, {syncSummary.failed} failed
            </div>
            {syncSummary.details.map((d) => (
              <div key={d.id} className="flex items-center gap-1.5">
                <Icon
                  icon={d.ok ? CheckmarkCircle02Icon : CancelCircleIcon}
                  className={`h-3.5 w-3.5 ${d.ok ? 'text-[#0B534B]' : 'text-[#991B1B]'}`}
                />
                <span className="font-mono text-ink">{d.id}:</span>
                <span className="text-ink-muted">{d.message}</span>
              </div>
            ))}
          </div>
        )}

        {queue.length > 0 && (
          <div className="space-y-2">
            {queue.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-ink/35 bg-paper px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-mono font-semibold text-ink mr-2">{item.id}</span>
                  <span className="rounded-full border border-ink/30 bg-surface px-2 py-0.5 font-mono text-[10px] text-ink-muted mr-2">
                    {item.status}
                  </span>
                  <span className="text-ink-muted">
                    {String(item.payload.description ?? item.kind)}
                  </span>
                </div>
                <button
                  type="button"
                  aria-label={`Delete queued item ${item.id}`}
                  onClick={async () => {
                    await deleteSyncItem(item.id);
                    await loadStorageCounts();
                  }}
                  className="text-ink-subtle hover:text-accent-saffron"
                >
                  <Icon icon={Delete02Icon} className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-2.5 pt-2 text-xs">
          <button
            type="button"
            onClick={async () => {
              const count = await clearAllAudioBlobs();
              setDataActionMsg(`Deleted ${count} audio recording(s) while preserving text.`);
              await loadStorageCounts();
            }}
            className="rounded-full border border-ink/50 bg-paper px-3.5 py-1.5 font-medium text-ink hover:bg-surface transition"
          >
            Delete Saved Audio Only
          </button>

          <button
            type="button"
            onClick={() => {
              onResetPrefs();
              setDataActionMsg('Preferences reset to defaults.');
            }}
            className="rounded-full border border-ink/50 bg-paper px-3.5 py-1.5 font-medium text-ink hover:bg-surface transition"
          >
            Reset Preferences
          </button>

          {!confirmClearAll ? (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              className="rounded-full border border-accent-saffron/70 bg-[#FDECEC] px-3.5 py-1.5 font-medium text-[#991B1B] hover:bg-red-100 transition"
            >
              Delete All Local Data
            </button>
          ) : (
            <div className="inline-flex items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[#991B1B] font-medium">
                <Icon icon={Alert02Icon} className="h-3.5 w-3.5" /> Delete everything?
              </span>
              <button
                type="button"
                onClick={async () => {
                  await clearAllOfflineData();
                  setConfirmClearAll(false);
                  setDataActionMsg('All IndexedDB records deleted.');
                  await loadStorageCounts();
                }}
                className="rounded-full bg-accent-saffron px-3.5 py-1 font-medium text-white"
              >
                Confirm Wipe
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearAll(false)}
                className="rounded-full border border-ink/40 bg-paper px-3 py-1 text-ink-muted"
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        {dataActionMsg && <p className="text-xs font-medium text-[#0B534B]">{dataActionMsg}</p>}
      </section>

      {/* Interactive Provider Connections & Real Probe Diagnostics */}
      <ProviderDiagnosticsDashboard
        prefs={prefs}
        onUpdatePrefs={onUpdatePrefs}
        isOffline={isOffline}
        sarvamSpeechConfigured={sarvamSpeechConfigured}
        sarvamTtsConfigured={sarvamTtsConfigured}
        sarvamChatConfigured={sarvamChatConfigured}
        sttModel={sttModel}
        translateModel={translateModel}
        ttsModel={ttsModel}
        chatModel={chatModel}
        devices={devices}
        micPermissionStatus={micPermission}
        micRecordingState={recordingState}
        micAudioLevel={audioLevel}
        micRecordedAudio={recordedAudio}
        micError={micError}
        onRefreshDevices={async () => {
          await refreshDevices();
          await checkPermission();
        }}
        onStartMicTest={async () => {
          await startRecording({ deviceId: prefs.preferredInputDeviceId });
        }}
        onStopMicTest={() => {
          stopRecording();
        }}
      />
    </div>
  );
};
