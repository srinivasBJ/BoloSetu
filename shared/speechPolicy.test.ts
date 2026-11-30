import { describe, expect, it } from 'vitest';
import {
  CIVIC_SPEECH_LANGUAGE_MODES,
  isDurationEligibleForSyncRest,
  MAX_SYNC_REST_DURATION_SEC,
  resolveSpeechLanguageModeSpec,
  selectPostCaptureSpeechRoute,
} from './speechPolicy.js';

describe('Shared Duration-Aware Speech Policy & Civic Language Modes', () => {
  it('enforces 30s hard limit for synchronous REST and routes >30s strictly to Batch STT', () => {
    expect(MAX_SYNC_REST_DURATION_SEC).toBe(30);

    expect(isDurationEligibleForSyncRest(10)).toBe(true);
    expect(isDurationEligibleForSyncRest(30)).toBe(true);
    expect(isDurationEligibleForSyncRest(30.1)).toBe(false);
    expect(isDurationEligibleForSyncRest(39)).toBe(false);
    expect(isDurationEligibleForSyncRest(60)).toBe(false);
    expect(isDurationEligibleForSyncRest(undefined)).toBe(true);

    expect(selectPostCaptureSpeechRoute({ durationSec: 10 })).toBe('rest');
    expect(selectPostCaptureSpeechRoute({ durationSec: 30 })).toBe('rest');
    expect(selectPostCaptureSpeechRoute({ durationSec: 39 })).toBe('batch');
    expect(selectPostCaptureSpeechRoute({ durationSec: 60 })).toBe('batch');
    expect(selectPostCaptureSpeechRoute({ durationSec: 12, preferBatch: true })).toBe('batch');
  });

  it('exposes 6 Civic Help speech language modes defaulting to auto_codemix', () => {
    expect(CIVIC_SPEECH_LANGUAGE_MODES).toHaveLength(6);
    expect(CIVIC_SPEECH_LANGUAGE_MODES[0].id).toBe('auto_codemix');

    const autoMix = resolveSpeechLanguageModeSpec('auto_codemix');
    expect(autoMix.wsLanguageCode).toBe('auto');
    expect(autoMix.restBatchLanguageCode).toBe('unknown');
    expect(autoMix.mode).toBe('codemix');
    expect(autoMix.codeMixSupported).toBe(true);

    const autoNative = resolveSpeechLanguageModeSpec('auto_transcribe');
    expect(autoNative.wsLanguageCode).toBe('auto');
    expect(autoNative.restBatchLanguageCode).toBe('unknown');
    expect(autoNative.mode).toBe('transcribe');

    expect(resolveSpeechLanguageModeSpec('te').restBatchLanguageCode).toBe('te-IN');
    expect(resolveSpeechLanguageModeSpec('hi').restBatchLanguageCode).toBe('hi-IN');
    expect(resolveSpeechLanguageModeSpec('gu').restBatchLanguageCode).toBe('gu-IN');
    expect(resolveSpeechLanguageModeSpec('en').restBatchLanguageCode).toBe('en-IN');
  });
});
