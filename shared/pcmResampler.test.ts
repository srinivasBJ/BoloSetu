import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PCM16_FRAME_SAMPLES,
  PcmFrameChunker,
  TARGET_PCM_SAMPLE_RATE,
  calculateRmsLevel,
  downmixToMono,
  float32ToLinear16,
  int16ArrayToUint8Array,
  resampleLinear,
} from './pcmResampler.js';

describe('Phase-Continuous PCM 16 kHz Linear16 Audio Pipeline (Test Case 15)', () => {
  it('resamples continuous 128-sample AudioWorklet blocks at 48 kHz -> exact 16 kHz mono 100 ms linear16 frames', () => {
    // 1.000 second of 48 kHz audio delivered as 375 blocks of 128 samples each (48,000 samples)
    const chunker48k = new PcmFrameChunker({
      inputSampleRate: 48000,
      outputSampleRate: TARGET_PCM_SAMPLE_RATE,
      frameDurationMs: 100,
    });

    const frames: Int16Array[] = [];
    for (let blockIdx = 0; blockIdx < 375; blockIdx += 1) {
      const block = new Float32Array(128);
      for (let i = 0; i < 128; i += 1) {
        const globalIdx = blockIdx * 128 + i;
        block[i] = Math.sin((2 * Math.PI * 440 * globalIdx) / 48000) * 0.5;
      }
      frames.push(...chunker48k.pushFloat32(block));
    }
    const tail = chunker48k.flush();

    const totalSamples =
      frames.reduce((sum, f) => sum + f.length, 0) + (tail ? tail.length : 0);

    // 48,000 samples @ 48 kHz MUST produce exact 16,000 samples @ 16 kHz = 10 frames of 1600 samples (3200 bytes)
    expect(totalSamples).toBe(16000);
    expect(frames.length).toBe(10);
    expect(tail).toBeNull();
    expect(frames[0].length).toBe(DEFAULT_PCM16_FRAME_SAMPLES);
    expect(int16ArrayToUint8Array(frames[0]).byteLength).toBe(3200);

    // 44.1 kHz continuous stream accuracy: 1.000 s (44,100 samples in 128-sample blocks + final block) -> ~16,000 samples
    const chunker44k = new PcmFrameChunker({
      inputSampleRate: 44100,
      outputSampleRate: TARGET_PCM_SAMPLE_RATE,
      frameDurationMs: 100,
    });
    let samples44kOut = 0;
    let remaining = 44100;
    while (remaining > 0) {
      const len = Math.min(128, remaining);
      remaining -= len;
      const out = chunker44k.pushFloat32(new Float32Array(len).fill(0.25));
      for (const f of out) samples44kOut += f.length;
    }
    const tail44 = chunker44k.flush();
    if (tail44) samples44kOut += tail44.length;
    expect(samples44kOut).toBeGreaterThanOrEqual(15998);
    expect(samples44kOut).toBeLessThanOrEqual(16002);

    // Stereo -> mono downmix
    const ch0 = new Float32Array([0.5, -0.5]);
    const ch1 = new Float32Array([0.1, 0.5]);
    const mono = downmixToMono([ch0, ch1]);
    expect(mono[0]).toBeCloseTo(0.3, 5);
    expect(mono[1]).toBeCloseTo(0.0, 5);
  });

  it('clamps Float32 extremes accurately to Int16, rejects invalid rates, and computes RMS amplitude', () => {
    const extremes = new Float32Array([-1.5, -1, 0, 1, 1.5]);
    const pcm = float32ToLinear16(extremes);
    expect(Array.from(pcm)).toEqual([-32768, -32768, 0, 32767, 32767]);

    expect(() => resampleLinear(new Float32Array([0.1]), 0, 16000)).toThrow(RangeError);
    expect(() => resampleLinear(new Float32Array([0.1]), 48000, -16000)).toThrow(RangeError);

    expect(calculateRmsLevel(new Float32Array(0))).toBe(0);
    expect(calculateRmsLevel(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5, 5);
  });
});
