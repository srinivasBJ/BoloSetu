import React, { useEffect, useState } from 'react';
import {
  AiTranslateIcon,
  ClipboardIcon,
  RefreshIcon,
  Settings02Icon,
  WifiOff01Icon,
} from '@hugeicons/core-free-icons';
import type { IconSvgElement } from '@hugeicons/react';
import { StatusPill } from './components/StatusPill.tsx';
import { Magnet } from './components/react-bits/Magnet.tsx';
import { ShinyText } from './components/react-bits/ShinyText.tsx';
import { Icon } from './components/ui/Icon.tsx';
import { useConnectivity } from './hooks/useConnectivity.ts';
import { CivicHelpPage } from './pages/CivicHelpPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { VoiceBridgePage } from './pages/VoiceBridgePage.tsx';
import { fetchPublicConfig } from './services/apiClient.ts';
import {
  loadPreferences,
  resetPreferences,
  savePreferences,
} from './services/preferences.ts';
import type { UserPreferences } from './types/storage.ts';

export type NavDestination = 'bridge' | 'civic' | 'settings';

const NAV_ITEMS: Array<{
  id: NavDestination;
  label: string;
  icon: IconSvgElement;
}> = [
  { id: 'bridge', label: 'Voice Bridge', icon: AiTranslateIcon },
  { id: 'civic', label: 'Civic Help', icon: ClipboardIcon },
  { id: 'settings', label: 'Settings', icon: Settings02Icon },
];

export const App: React.FC = () => {
  // Application opens directly into Voice Bridge
  const [activeTab, setActiveTab] = useState<NavDestination>('bridge');
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPreferences());
  const [sarvamConfigured, setSarvamConfigured] = useState<boolean>(false);
  const [sarvamSpeechConfigured, setSarvamSpeechConfigured] = useState<boolean>(false);
  const [sarvamTtsConfigured, setSarvamTtsConfigured] = useState<boolean>(false);
  const [sarvamChatConfigured, setSarvamChatConfigured] = useState<boolean>(false);
  const [sttModel, setSttModel] = useState<string>('saaras:v4');
  const [translateModel, setTranslateModel] = useState<string>('mayura:v1');
  const [ttsModel, setTtsModel] = useState<string>('bulbul:v4-flash');
  const [chatModel, setChatModel] = useState<string>('sarvam-105b-conversations');
  const [ttsSpeakers, setTtsSpeakers] = useState<Record<string, string>>({});

  const {
    isOffline,
    statusBadge,
    pendingCount,
    reconnectedNotice,
    dismissReconnectedNotice,
    syncing,
    refreshQueue,
    executeUserApprovedSync,
  } = useConnectivity(prefs.simulateOffline);

  useEffect(() => {
    fetchPublicConfig()
      .then((cfg) => {
        setSarvamConfigured(cfg.providers.sarvam.configured);
        setSarvamSpeechConfigured(cfg.providers.sarvamSpeech?.configured ?? false);
        setSarvamTtsConfigured(cfg.providers.sarvamTts?.configured ?? false);
        setSarvamChatConfigured(cfg.providers.sarvamChat?.configured ?? false);
        if (cfg.providers.sarvamSpeech?.model) setSttModel(cfg.providers.sarvamSpeech.model);
        if (cfg.providers.sarvam.model) setTranslateModel(cfg.providers.sarvam.model);
        if (cfg.providers.sarvamTts?.model) setTtsModel(cfg.providers.sarvamTts.model);
        if (cfg.providers.sarvamChat?.model) setChatModel(cfg.providers.sarvamChat.model);
        if (cfg.providers.sarvamTts?.speakers) setTtsSpeakers(cfg.providers.sarvamTts.speakers);
      })
      .catch(() => {
        setSarvamConfigured(false);
        setSarvamSpeechConfigured(false);
        setSarvamTtsConfigured(false);
        setSarvamChatConfigured(false);
      });
  }, []);

  const updatePrefs = (next: Partial<UserPreferences>) => {
    setPrefs((prev) => {
      const updated = { ...prev, ...next };
      savePreferences(updated);
      return updated;
    });
  };

  const handleResetPrefs = () => {
    const defaults = resetPreferences();
    setPrefs(defaults);
  };

  return (
    <div className="min-h-screen bg-paper text-ink flex flex-col">
      <a
        href="#main-content"
        className="visually-hidden focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-full focus:border-[1.5px] focus:border-ink focus:bg-paper focus:px-4 focus:py-2 focus:text-xs focus:font-semibold"
      >
        Skip to content
      </a>

      {/* Editorial CSSS-Inspired Sticky Top Bar (#FDFCF2 cream + pill nav) */}
      <header className="sticky top-0 z-30 border-b-[1.5px] border-ink/85 bg-paper/95 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* Clean Editorial Brand Wordmark Pill */}
          <div className="inline-flex items-center gap-2 rounded-full border-[1.5px] border-ink bg-surface px-3.5 py-1 shadow-crisp-sm shrink-0">
            <span
              className="h-6 w-6 rounded-full bg-accent-royal text-white flex items-center justify-center font-bold text-xs shrink-0"
              aria-hidden="true"
            >
              ब
            </span>
            <ShinyText text="BOLOSETU" className="font-mono text-xs tracking-wider" />
          </div>

          {/* 3 Primary Pill Navigation Destinations (Desktop) */}
          <nav className="hidden md:flex items-center gap-2 shrink-0" aria-label="Primary">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <Magnet key={item.id} strength={0.18} disabled={active}>
                  <button
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setActiveTab(item.id)}
                    className={`csss-pill whitespace-nowrap inline-flex items-center gap-1.5 px-4 py-1.5 font-mono text-xs font-medium uppercase tracking-wider ${
                      active
                        ? 'bg-ink text-cream'
                        : 'bg-paper text-ink hover:bg-lavender'
                    }`}
                  >
                    <Icon icon={item.icon} className="h-3.5 w-3.5" />
                    <span>{item.label}</span>
                    {item.id === 'settings' && pendingCount > 0 && (
                      <span
                        className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                          active ? 'bg-lavender text-ink' : 'bg-amber-200 text-amber-950'
                        }`}
                      >
                        {pendingCount}
                      </span>
                    )}
                  </button>
                </Magnet>
              );
            })}
          </nav>

          {/* Right Status + Offline Test Toggle */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => updatePrefs({ simulateOffline: !prefs.simulateOffline })}
              aria-pressed={prefs.simulateOffline}
              className={`hidden sm:inline-flex whitespace-nowrap items-center gap-1.5 rounded-full border-[1.5px] px-3 py-1 font-mono text-[11px] font-medium uppercase tracking-wide transition ${
                prefs.simulateOffline
                  ? 'border-accent-saffron bg-[#FDECEC] text-[#991B1B]'
                  : 'border-ink/70 bg-paper text-ink-muted hover:bg-lavender hover:text-ink'
              }`}
            >
              <Icon icon={WifiOff01Icon} className="h-3 w-3" />
              {prefs.simulateOffline ? 'Simulated Offline' : 'Offline Test'}
            </button>
            <StatusPill
              status={statusBadge}
              pendingCount={pendingCount}
              simulatedOffline={prefs.simulateOffline}
            />
          </div>
        </div>
      </header>

      {/* Reconnection Banner */}
      {reconnectedNotice && pendingCount > 0 && !isOffline && (
        <div className="max-w-5xl w-full mx-auto px-4 sm:px-6 pt-4">
          <div className="rounded-xl border-[1.5px] border-ink bg-lavender px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-ink">
              <Icon icon={RefreshIcon} className="h-4 w-4 text-accent-royal shrink-0" />
              <span>
                Connection restored. You have <strong>{pendingCount}</strong> pending record(s).
                Sync only if you confirm.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className="rounded-full bg-accent-royal px-3.5 py-1 font-medium text-white hover:bg-accent-royalHover transition"
              >
                Review &amp; Sync
              </button>
              <button
                type="button"
                onClick={dismissReconnectedNotice}
                className="rounded-full border border-ink/60 bg-paper px-3 py-1 text-ink hover:bg-surface transition"
              >
                Later
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-10 outline-none"
      >
        {activeTab === 'bridge' && (
          <VoiceBridgePage
            prefs={prefs}
            onUpdatePrefs={updatePrefs}
            isOffline={isOffline}
            sarvamConfigured={sarvamConfigured}
            sarvamSpeechConfigured={sarvamSpeechConfigured}
            sarvamTtsConfigured={sarvamTtsConfigured}
            sarvamChatConfigured={sarvamChatConfigured}
            sttModel={sttModel}
            translateModel={translateModel}
            ttsModel={ttsModel}
            chatModel={chatModel}
            ttsSpeakers={ttsSpeakers}
            onQueueChanged={refreshQueue}
          />
        )}

        {activeTab === 'civic' && (
          <CivicHelpPage
            prefs={prefs}
            onUpdatePrefs={updatePrefs}
            isOffline={isOffline}
            sarvamSpeechConfigured={sarvamSpeechConfigured}
            sarvamTtsConfigured={sarvamTtsConfigured}
            onQueueChanged={refreshQueue}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsPage
            prefs={prefs}
            onUpdatePrefs={updatePrefs}
            onResetPrefs={handleResetPrefs}
            isOffline={isOffline}
            syncing={syncing}
            sarvamConfigured={sarvamConfigured}
            sarvamSpeechConfigured={sarvamSpeechConfigured}
            sarvamTtsConfigured={sarvamTtsConfigured}
            sarvamChatConfigured={sarvamChatConfigured}
            sttModel={sttModel}
            translateModel={translateModel}
            ttsModel={ttsModel}
            chatModel={chatModel}
            ttsSpeakers={ttsSpeakers}
            onExecuteSync={executeUserApprovedSync}
            onDataChanged={refreshQueue}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t-[1.5px] border-ink bg-paper/95 backdrop-blur-md grid grid-cols-3"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setActiveTab(item.id)}
              className={`relative flex flex-col items-center justify-center py-2.5 px-2 font-mono text-[11px] font-medium transition ${
                active ? 'bg-ink text-cream' : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Icon icon={item.icon} className="h-4 w-4 mb-0.5" />
              <span>{item.label}</span>
              {item.id === 'settings' && pendingCount > 0 && (
                <span className="absolute top-1.5 right-6 h-2 w-2 rounded-full bg-accent-saffron" />
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
};

export default App;
