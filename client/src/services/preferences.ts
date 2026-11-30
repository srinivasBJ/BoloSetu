import type { UserPreferences } from '../types/storage.ts';

const STORAGE_KEY = 'bolosetu.preferences.v1';

export const DEFAULT_PREFERENCES: UserPreferences = {
  preferredLanguage: 'te',
  bridgeLangA: 'te',
  bridgeLangB: 'hi',
  allowCloudTranslation: false,
  allowCloudSpeech: false,
  allowCloudTts: false,
  allowCloudReasoning: false,
  bridgeOrchestratorMode: 'interpreter',
  simulateOffline: false,
  autoPlayTts: true,
  autoSwitchSpeaker: true,
  autoDetectDirection: true,
  saveAudioLocally: true,
  sttMode: 'transcribe',
  speechProvider: 'sarvam_realtime',
  ttsProvider: 'sarvam_bulbul',
  voiceProfile: 'reference_v3',
  voiceSpeaker: 'auto',
  voicePace: 0.92,
};

export function loadPreferences(): UserPreferences {
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ??
      window.localStorage.getItem('bolsetu.preferences.v3') ??
      window.localStorage.getItem('bolsetu.preferences.v2');
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(prefs: UserPreferences): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetPreferences(): UserPreferences {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem('bolsetu.preferences.v3');
    window.localStorage.removeItem('bolsetu.preferences.v2');
  } catch {
    // ignore
  }
  return { ...DEFAULT_PREFERENCES };
}
