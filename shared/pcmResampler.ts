/**
 * Pure TypeScript 16 kHz mono Linear16 PCM resampling & chunking utilities.
 * Shared across client capture tests and any server/client PCM processing.
 */

export const TARGET_PCM_SAMPLE_RATE = 16000;
export const DEFAULT_FRAME_DURATION_MS = 100;
export const DEFAULT_PCM16_FRAME_SAMPLES =
  (TARGET_PCM_SAMPLE_RATE * DEFAULT_FRAME_DURATION_MS) / 1000; // 1600 samples = 3200 bytes

/**
 * Downmix multi-channel planar Float32 audio into mono Float32.
 */
export function downmixToMono(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return new Float32Array(channels[0]);
  const length = channels[0].length;
  const mono = new Float32Array(length);
  const scale = 1 / channels.length;
  for (let i = 0; i < length; i += 1) {
    let sum = 0;
    for (let ch = 0; ch < channels.length; ch += 1) {
      sum += channels[ch][i] ?? 0;
    }
    mono[i] = sum * scale;
  }
  return mono;
}

/**
 * Single-buffer linear-interpolation resampler from an arbitrary input sample rate
 * (e.g. 48000 / 44100 Hz) to 16000 Hz mono.
 */
export function resampleLinear(
  samples: Float32Array,
  inputSampleRate: number,
  outputSampleRate: number = TARGET_PCM_SAMPLE_RATE
): Float32Array {
  if (samples.length === 0) return new Float32Array(0);
  if (!Number.isFinite(inputSampleRate) || inputSampleRate <= 0) {
    throw new RangeError(`Invalid inputSampleRate: ${inputSampleRate}`);
  }
  if (!Number.isFinite(outputSampleRate) || outputSampleRate <= 0) {
    throw new RangeError(`Invalid outputSampleRate: ${outputSampleRate}`);
  }
  if (inputSampleRate === outputSampleRate) {
    return new Float32Array(samples);
  }

  const ratio = inputSampleRate / outputSampleRate;
  const outputLength = Math.max(1, Math.round(samples.length / ratio));
  const output = new Float32Array(outputLength);
  const lastIndex = samples.length - 1;

  for (let i = 0; i < outputLength; i += 1) {
    const srcPos = i * ratio;
    const lower = Math.floor(srcPos);
    const upper = Math.min(lower + 1, lastIndex);
    const frac = srcPos - lower;
    const s0 = samples[Math.min(lower, lastIndex)];
    const s1 = samples[upper];
    output[i] = s0 + (s1 - s0) * frac;
  }

  return output;
}

/**
 * Convert normalized [-1, 1] Float32 samples into signed little-endian linear16 PCM (Int16Array).
 */
export function float32ToLinear16(samples: Float32Array): Int16Array {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    pcm[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return pcm;
}

/**
 * Compute normalized RMS amplitude in [0, 1] for microphone energy meters.
 */
export function calculateRmsLevel(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const v = samples[i];
    sumSq += v * v;
  }
  return Math.min(1, Math.sqrt(sumSq / samples.length));
}

/**
 * Phase-continuous stateful frame accumulator converting sequential input Float32 blocks
 * (e.g. 128-sample Web Audio render quanta at 48 kHz or 44.1 kHz) into fixed ~100 ms Int16
 * frames at 16 kHz (1600 samples / 3200 bytes each) with zero sample-rate drift or block clicks.
 */
export class PcmFrameChunker {
  private readonly inputSampleRate: number;
  private readonly outputSampleRate: number;
  private readonly ratio: number;
  private readonly frameSamples: number;
  private pendingSamples: number[] = [];
  private srcPhase = 0;
  private prevSample = 0;
  private hasPrevSample = false;

  constructor(options?: {
    inputSampleRate?: number;
    outputSampleRate?: number;
    frameDurationMs?: number;
  }) {
    this.inputSampleRate = options?.inputSampleRate ?? TARGET_PCM_SAMPLE_RATE;
    this.outputSampleRate = options?.outputSampleRate ?? TARGET_PCM_SAMPLE_RATE;
    if (!Number.isFinite(this.inputSampleRate) || this.inputSampleRate <= 0) {
      throw new RangeError(`Invalid inputSampleRate: ${this.inputSampleRate}`);
    }
    if (!Number.isFinite(this.outputSampleRate) || this.outputSampleRate <= 0) {
      throw new RangeError(`Invalid outputSampleRate: ${this.outputSampleRate}`);
    }
    this.ratio = this.inputSampleRate / this.outputSampleRate;
    const durationMs = options?.frameDurationMs ?? DEFAULT_FRAME_DURATION_MS;
    this.frameSamples = Math.max(
      160,
      Math.round((this.outputSampleRate * durationMs) / 1000)
    );
  }

  pushFloat32(samples: Float32Array): Int16Array[] {
    if (samples.length === 0) return [];

    if (this.inputSampleRate === this.outputSampleRate) {
      const pcm = float32ToLinear16(samples);
      for (let i = 0; i < pcm.length; i += 1) {
        this.pendingSamples.push(pcm[i]);
      }
    } else {
      if (!this.hasPrevSample) {
        this.prevSample = samples[0];
        this.hasPrevSample = true;
      }

      // Position convention: index -1 refers to this.prevSample, indices [0..N-1] refer to samples[i]
      const len = samples.length;
      let cursor = this.srcPhase;
      while (cursor < len) {
        const lower = Math.floor(cursor);
        const upper = lower + 1;
        const frac = cursor - lower;
        const s0 = lower < 0 ? this.prevSample : samples[lower];
        const s1 = upper < 0 ? this.prevSample : upper < len ? samples[upper] : samples[len - 1];
        const interpolated = s0 + (s1 - s0) * frac;
        const clamped = Math.max(-1, Math.min(1, interpolated));
        this.pendingSamples.push(
          clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff)
        );
        cursor += this.ratio;
      }
      this.srcPhase = cursor - len;
      this.prevSample = samples[len - 1];
    }

    const frames: Int16Array[] = [];
    while (this.pendingSamples.length >= this.frameSamples) {
      const slice = this.pendingSamples.splice(0, this.frameSamples);
      frames.push(Int16Array.from(slice));
    }
    return frames;
  }

  flush(): Int16Array | null {
    if (this.pendingSamples.length === 0) return null;
    const tail = Int16Array.from(this.pendingSamples);
    this.pendingSamples = [];
    return tail;
  }
}

export function int16ArrayToUint8Array(pcm: Int16Array): Uint8Array {
  return new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
}
