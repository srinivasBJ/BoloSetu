import type {
  RealtimeSttClientMessage,
  RealtimeSttServerMessage,
} from '@shared/types.js';

export interface RealtimeSttCallbacks {
  onReady?: (msg: Extract<RealtimeSttServerMessage, { type: 'session.ready' }>) => void;
  onPartial?: (transcript: string, detectedLanguage?: string) => void;
  onFinal?: (
    transcript: string,
    detectedLanguage?: string,
    languageProbability?: number
  ) => void;
  onVadChange?: (speaking: boolean) => void;
  onError?: (code: string, message: string, recoverable: boolean) => void;
  onClose?: (reason?: string) => void;
}

export interface RealtimeSttSessionOptions {
  languageCode: string;
  mode?: 'transcribe' | 'codemix';
  streamType?: 'fast' | 'balanced';
  endpointing?: 'vad' | 'manual';
  allowCloud: boolean;
  wsEndpoint?: string;
}

const MAX_CLIENT_BUFFERED_BYTES = 128 * 1024;

export function resolveRealtimeWsUrl(pathOrUrl: string = '/ws/speech'): string {
  if (pathOrUrl.startsWith('ws://') || pathOrUrl.startsWith('wss://')) {
    return pathOrUrl;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${pathOrUrl}`;
}

/**
 * Browser WebSocket client that streams raw 16 kHz linear16 PCM frames from
 * BolSetu's AudioWorklet to the Node.js /ws/speech Sarvam Saaras v4 proxy.
 */
export class RealtimeSttClient {
  private ws: WebSocket | null = null;
  private isReady = false;
  private closed = false;
  private pendingFrames: ArrayBuffer[] = [];

  connect(options: RealtimeSttSessionOptions, callbacks: RealtimeSttCallbacks): Promise<void> {
    if (!options.allowCloud) {
      callbacks.onError?.(
        'CLOUD_CONSENT_REQUIRED',
        'Cloud speech recognition requires explicit user permission.',
        false
      );
      return Promise.reject(new Error('Cloud speech permission not granted'));
    }

    const url = resolveRealtimeWsUrl(options.wsEndpoint ?? '/ws/speech');

    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(url);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      this.closed = false;
      this.isReady = false;

      ws.onopen = () => {
        const startFrame: RealtimeSttClientMessage = {
          type: 'start',
          languageCode: options.languageCode || 'auto',
          mode: options.mode ?? 'transcribe',
          streamType: options.streamType ?? 'balanced',
          sampleRate: 16000,
          encoding: 'linear16',
          endpointing: options.endpointing ?? 'vad',
          allowCloud: true,
        };
        ws.send(JSON.stringify(startFrame));
      };

      ws.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        let msg: RealtimeSttServerMessage;
        try {
          msg = JSON.parse(event.data) as RealtimeSttServerMessage;
        } catch {
          return;
        }

        if (msg.type === 'session.ready') {
          this.isReady = true;
          while (this.pendingFrames.length > 0 && ws.readyState === WebSocket.OPEN) {
            const frame = this.pendingFrames.shift();
            if (frame) ws.send(frame);
          }
          callbacks.onReady?.(msg);
          if (!settled) {
            settled = true;
            resolve();
          }
          return;
        }

        if (msg.type === 'transcript.partial') {
          callbacks.onPartial?.(msg.transcript, msg.detectedLanguage);
          return;
        }

        if (msg.type === 'transcript.final') {
          callbacks.onFinal?.(msg.transcript, msg.detectedLanguage, msg.languageProbability);
          return;
        }

        if (msg.type === 'vad.speech_start') {
          callbacks.onVadChange?.(true);
          return;
        }

        if (msg.type === 'vad.speech_end') {
          callbacks.onVadChange?.(false);
          return;
        }

        if (msg.type === 'error') {
          callbacks.onError?.(msg.code, msg.message, msg.recoverable);
          if (!settled && !msg.recoverable) {
            settled = true;
            reject(new Error(msg.message));
          }
          return;
        }

        if (msg.type === 'session.closed') {
          this.closed = true;
          callbacks.onClose?.(msg.reason);
        }
      };

      ws.onerror = () => {
        const errMsg = 'Unable to maintain WebSocket connection to /ws/speech.';
        callbacks.onError?.('WS_TRANSPORT_ERROR', errMsg, false);
        if (!settled) {
          settled = true;
          reject(new Error(errMsg));
        }
      };

      ws.onclose = (ev) => {
        this.isReady = false;
        if (!settled) {
          settled = true;
          reject(new Error(ev.reason || `WebSocket closed (${ev.code})`));
        }
        if (!this.closed) {
          this.closed = true;
          callbacks.onClose?.(ev.reason || `Closed (${ev.code})`);
        }
      };
    });
  }

  sendPcmFrame(pcmBuffer: ArrayBuffer): boolean {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    if (!this.isReady) {
      if (this.pendingFrames.length < 30) {
        this.pendingFrames.push(pcmBuffer);
      }
      return true;
    }
    if (this.ws.bufferedAmount > MAX_CLIENT_BUFFERED_BYTES) {
      return false;
    }
    this.ws.send(pcmBuffer);
    return true;
  }

  flush(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      const msg: RealtimeSttClientMessage = { type: 'flush' };
      this.ws.send(JSON.stringify(msg));
    }
  }

  endTurnGracefully(): void {
    this.pendingFrames = [];
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        const msg: RealtimeSttClientMessage = { type: 'stop' };
        this.ws.send(JSON.stringify(msg));
      } catch {
        // ignore
      }
    }
  }

  stop(): void {
    this.closed = true;
    this.pendingFrames = [];
    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN) {
        try {
          const msg: RealtimeSttClientMessage = { type: 'stop' };
          this.ws.send(JSON.stringify(msg));
        } catch {
          // ignore
        }
      }
      try {
        this.ws.close(1000, 'Client finished turn');
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
