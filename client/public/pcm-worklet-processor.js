/**
 * BoloSetu AudioWorkletProcessor
 * Captures raw microphone Float32 render quanta, downmixes to mono,
 * resamples phase-continuously across arbitrary device sample rates (e.g. 48000 / 44100 Hz)
 * to 16000 Hz signed little-endian linear16 PCM, and emits ~100 ms frames (1600 samples = 3200 bytes).
 */
class BolSetuPcmProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super(options);
    const procOpts = (options && options.processorOptions) || {};
    this.targetSampleRate = procOpts.targetSampleRate || 16000;
    this.frameSamples = procOpts.frameSamples || 1600; // 100 ms @ 16 kHz
    this.ring = [];
    this.srcPhase = 0;
    this.prevSample = 0;
    this.hasPrevSample = false;
    this.lastRms = 0;
    this.stopped = false;

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'flush') {
        this.flushTail();
      } else if (msg.type === 'stop') {
        this.flushTail();
        this.stopped = true;
      }
    };
  }

  downmixMono(inputs) {
    if (!inputs || inputs.length === 0) return null;
    const channels = inputs[0];
    if (!channels || channels.length === 0 || !channels[0]) return null;
    const length = channels[0].length;
    if (channels.length === 1) return channels[0];
    const mono = new Float32Array(length);
    const scale = 1 / channels.length;
    for (let i = 0; i < length; i += 1) {
      let sum = 0;
      for (let ch = 0; ch < channels.length; ch += 1) {
        sum += channels[ch] ? channels[ch][i] || 0 : 0;
      }
      mono[i] = sum * scale;
    }
    return mono;
  }

  pushResampledLinear16(mono) {
    const srcRate = sampleRate; // AudioWorkletGlobalScope.sampleRate
    const dstRate = this.targetSampleRate;
    const len = mono.length;

    if (srcRate === dstRate) {
      for (let i = 0; i < len; i += 1) {
        const s = Math.max(-1, Math.min(1, mono[i]));
        this.ring.push(s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff));
      }
      return;
    }

    if (!this.hasPrevSample) {
      this.prevSample = mono[0];
      this.hasPrevSample = true;
    }

    const ratio = srcRate / dstRate;
    let cursor = this.srcPhase;
    while (cursor < len) {
      const lower = Math.floor(cursor);
      const upper = lower + 1;
      const frac = cursor - lower;
      const s0 = lower < 0 ? this.prevSample : mono[lower];
      const s1 = upper < 0 ? this.prevSample : upper < len ? mono[upper] : mono[len - 1];
      const interpolated = s0 + (s1 - s0) * frac;
      const s = Math.max(-1, Math.min(1, interpolated));
      this.ring.push(s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff));
      cursor += ratio;
    }
    this.srcPhase = cursor - len;
    this.prevSample = mono[len - 1];
  }

  emitFrame(sampleCount) {
    const pcm = new Int16Array(sampleCount);
    const slice = this.ring.splice(0, sampleCount);
    for (let i = 0; i < sampleCount; i += 1) {
      pcm[i] = slice[i];
    }
    this.port.postMessage(
      {
        type: 'pcm',
        pcmBuffer: pcm.buffer,
        sampleCount,
        sampleRate: this.targetSampleRate,
        rms: this.lastRms || 0,
      },
      [pcm.buffer]
    );
  }

  flushTail() {
    if (this.ring.length > 0) {
      this.emitFrame(this.ring.length);
    }
  }

  process(inputs) {
    if (this.stopped) return false;
    const mono = this.downmixMono(inputs);
    if (!mono || mono.length === 0) return true;

    let sumSq = 0;
    for (let i = 0; i < mono.length; i += 1) {
      const v = mono[i];
      sumSq += v * v;
    }
    this.lastRms = Math.min(1, Math.sqrt(sumSq / mono.length));

    this.pushResampledLinear16(mono);

    while (this.ring.length >= this.frameSamples) {
      this.emitFrame(this.frameSamples);
    }

    return true;
  }
}

registerProcessor('bolsetu-pcm-processor', BolSetuPcmProcessor);
