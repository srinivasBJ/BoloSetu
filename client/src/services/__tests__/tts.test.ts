import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  UNAVAILABLE_VOICE_MESSAGE,
  findVoicesForTargetLanguage,
  pauseSpeaking,
  resumeSpeaking,
  speakText,
  stopSpeaking,
} from '../tts.ts';

function makeVoice(name: string, lang: string): SpeechSynthesisVoice {
  return {
    name,
    lang,
    default: false,
    localService: true,
    voiceURI: name,
  } as SpeechSynthesisVoice;
}

describe('Target-Language TTS & Strict Fallback (Tests 10-13, 21)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('strictly filters matching target language voices and NEVER picks English for Indic targets', () => {
    const installed = [
      makeVoice('Samantha', 'en-US'),
      makeVoice('Rishi', 'en-IN'),
      makeVoice('Lekha', 'hi-IN'),
    ];

    expect(findVoicesForTargetLanguage(installed, 'te-IN')).toHaveLength(0);
    expect(findVoicesForTargetLanguage(installed, 'gu-IN')).toHaveLength(0);

    const hiVoices = findVoicesForTargetLanguage(installed, 'hi-IN');
    expect(hiVoices.map((v) => v.name)).toEqual(['Lekha']);

    const enVoices = findVoicesForTargetLanguage(installed, 'en-IN');
    expect(enVoices[0].name).toBe('Rishi');
  });

  it('awaits voiceschanged async load and reports exact unavailable voice message when missing', async () => {
    let voicesLoaded = false;
    const listeners = new Map<string, () => void>();
    const spoken: Array<{ lang: string; text: string }> = [];

    const mockSynth = {
      getVoices: () =>
        voicesLoaded ? [makeVoice('Samantha', 'en-US')] : [],
      addEventListener: (evt: string, cb: () => void) => listeners.set(evt, cb),
      removeEventListener: (evt: string) => listeners.delete(evt),
      speak: (u: { lang: string; text: string }) => spoken.push(u),
      cancel: () => {},
      pause: () => {},
      resume: () => {},
    };

    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        text: string;
        lang = '';
        voice = null;
        rate = 1;
        constructor(t: string) {
          this.text = t;
        }
      }
    );
    vi.stubGlobal('window', {
      speechSynthesis: mockSynth,
      setTimeout,
      clearTimeout,
    });

    const promise = speakText('నమస్కారం', 'te-IN', {
      sarvamTtsConfigured: false,
      allowCloudTts: false,
    });

    setTimeout(() => {
      voicesLoaded = true;
      listeners.get('voiceschanged')?.();
    }, 20);

    const res = await promise;
    expect(res.played).toBe(false);
    expect(res.provider).toBe('unavailable');
    expect(res.message).toBe(UNAVAILABLE_VOICE_MESSAGE);
    expect(spoken).toHaveLength(0);
  });

  it('uses Sarvam Bulbul v4-flash TTS endpoint when configured+consented and supports play/pause/resume/stop', async () => {
    const sampleWav = Buffer.from('RIFFdataWAVEfmt ').toString('base64');
    const mockFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        provider: 'sarvam_bulbul',
        model: 'bulbul:v4-flash',
        speaker: 'pooja_te_conversation',
        languageCode: 'te-IN',
        audioBase64: sampleWav,
        mimeType: 'audio/wav',
        success: true,
      }),
    }));

    const instances: Array<{ paused: boolean; playCount: number }> = [];
    class MockAudio {
      src: string;
      paused = false;
      playCount = 0;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(url: string) {
        this.src = url;
        instances.push(this);
      }
      async play() {
        this.paused = false;
        this.playCount += 1;
      }
      pause() {
        this.paused = true;
      }
    }

    vi.stubGlobal('fetch', mockFetch);
    vi.stubGlobal('Audio', MockAudio);
    vi.stubGlobal('URL', {
      createObjectURL: () => 'blob:mock-wav-v4',
      revokeObjectURL: () => {},
    });
    vi.stubGlobal('window', { setTimeout, clearTimeout });

    const res = await speakText('నమస్కారం', 'te-IN', {
      sarvamTtsConfigured: true,
      allowCloudTts: true,
      isOffline: false,
      preferredProvider: 'sarvam_bulbul',
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(instances[0]?.playCount).toBe(1);
    expect(res.played).toBe(true);
    expect(res.provider).toBe('sarvam_bulbul');
    expect(res.speaker).toBe('pooja_te_conversation');
    expect(res.voiceName).toContain('bulbul:v4-flash');

    pauseSpeaking();
    expect(instances[0]?.paused).toBe(true);
    resumeSpeaking();
    expect(instances[0]?.paused).toBe(false);
    stopSpeaking();
  });
});
