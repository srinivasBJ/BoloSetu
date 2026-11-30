import { afterEach, describe, expect, it, vi } from 'vitest';
import { toBcp47LanguageCode, normalizeLanguageCode } from '@shared/languages.js';
import { validateAudioBlobPlayable } from '../../audio/validateAudioBlob.ts';
import { normalizeMicrophoneError } from '../../hooks/useAudioRecorder.ts';
import { startBrowserLiveRecognition } from '../speechRecognition.ts';

describe('Microphone Denial, Empty/Unplayable Blob Rejection & Browser Speech Language Enforcement (Tests 19-21)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('Test 19: normalizes microphone hardware and permission errors cleanly', () => {
    const denied = new Error('Permission denied');
    denied.name = 'NotAllowedError';
    expect(normalizeMicrophoneError(denied)).toContain('permission was denied');

    const noMic = new Error('No mic');
    noMic.name = 'NotFoundError';
    expect(normalizeMicrophoneError(noMic)).toContain('No working microphone');

    const busy = new Error('Device in use');
    busy.name = 'NotReadableError';
    expect(normalizeMicrophoneError(busy)).toContain('busy');

    const insecure = new Error('TLS required');
    insecure.name = 'SecurityError';
    expect(normalizeMicrophoneError(insecure)).toContain('secure context');
  });

  it('Test 20 & Test 21: rejects 0-byte, tiny header-only, and zero-sample decoded blobs while accepting playable audio', async () => {
    const emptyRes = await validateAudioBlobPlayable(new Blob([], { type: 'audio/webm' }), 1.0);
    expect(emptyRes.valid).toBe(false);
    expect(emptyRes.error).toContain('0 bytes');

    const tinyRes = await validateAudioBlobPlayable(
      new Blob([new Uint8Array(64)], { type: 'audio/webm' }),
      0.5
    );
    expect(tinyRes.valid).toBe(false);
    expect(tinyRes.error).toContain('too short');

    // Mock AudioContext.decodeAudioData returning 0 samples vs valid 2.4s buffer
    let mockDuration = 0;
    let mockLength = 0;
    class MockAudioCtx {
      async decodeAudioData() {
        return { duration: mockDuration, length: mockLength };
      }
      async close() {}
    }
    vi.stubGlobal('window', { AudioContext: MockAudioCtx });

    const silentDecoded = await validateAudioBlobPlayable(
      new Blob([new Uint8Array(1024)], { type: 'audio/webm' }),
      1.0
    );
    expect(silentDecoded.valid).toBe(false);
    expect(silentDecoded.error).toContain('0 playable samples');

    mockDuration = 2.4;
    mockLength = 38400;
    const playable = await validateAudioBlobPlayable(
      new Blob([new Uint8Array(2048)], { type: 'audio/webm' }),
      2.0
    );
    expect(playable.valid).toBe(true);
    expect(playable.durationSec).toBe(2.4);
  });

  it('normalizes te-IN / hi-IN / gu-IN / en-IN / auto language codes cleanly', () => {
    expect(normalizeLanguageCode('te-IN')).toBe('te');
    expect(normalizeLanguageCode('AUTO')).toBe('auto');
    expect(toBcp47LanguageCode('te')).toBe('te-IN');
    expect(toBcp47LanguageCode('hi')).toBe('hi-IN');
    expect(toBcp47LanguageCode('gu')).toBe('gu-IN');
    expect(toBcp47LanguageCode('en')).toBe('en-IN');
    expect(toBcp47LanguageCode('auto')).toBe('auto');
  });

  it('browser SpeechRecognition uses explicit language (never coerces auto silently to en-IN)', () => {
    let capturedLang = '';
    class MockSpeechRecognition {
      lang = '';
      interimResults = false;
      continuous = false;
      onresult = null;
      onerror = null;
      onend = null;
      start() {
        capturedLang = this.lang;
      }
      stop() {}
      abort() {}
    }

    vi.stubGlobal('window', { SpeechRecognition: MockSpeechRecognition });

    const autoErrors: string[] = [];
    let autoEnded = false;
    startBrowserLiveRecognition('auto', {
      onInterimTranscript: () => {},
      onFinalTranscript: () => {},
      onError: (msg) => autoErrors.push(msg),
      onEnd: () => {
        autoEnded = true;
      },
    });
    expect(autoEnded).toBe(true);
    expect(autoErrors[0]).toContain('explicit language');

    startBrowserLiveRecognition('te', {
      onInterimTranscript: () => {},
      onFinalTranscript: () => {},
      onError: () => {},
      onEnd: () => {},
    });
    expect(capturedLang).toBe('te-IN');
  });
});
