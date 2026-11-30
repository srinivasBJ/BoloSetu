import type http from 'node:http';
import type { Duplex } from 'node:stream';
import WebSocket, { WebSocketServer, type RawData } from 'ws';
import { toBcp47LanguageCode } from '../../../shared/languages.js';
import type {
  RealtimeSttClientMessage,
  RealtimeSttServerMessage,
} from '../../../shared/types.js';
import type { ServerConfig } from '../config.js';

export const DEFAULT_SARVAM_REALTIME_WS_URL =
  'wss://api.sarvam.ai/speech-to-text-realtime/ws';
export const REALTIME_STT_WS_PATH = '/ws/speech';
const MAX_PENDING_AUDIO_CHUNKS = 50; // ~5 seconds at 100 ms/frame
const SAFE_SUBCHUNK_BYTES = 3200; // 100 ms @ 16 kHz linear16 mono (well below 16000-byte fast-stream cap)
const DEFAULT_MAX_CONCURRENT_CLIENTS = 30;
const DEFAULT_HANDSHAKE_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_SESSION_DURATION_MS = 10 * 60 * 1000;

export interface RealtimeSttProxyDeps {
  config: ServerConfig;
  upstreamEndpoint?: string;
  createUpstreamWs?: (url: string, headers: Record<string, string>) => WebSocket;
  keepaliveIntervalMs?: number;
  maxConcurrentClients?: number;
  handshakeTimeoutMs?: number;
  maxSessionDurationMs?: number;
}

export function buildSarvamRealtimeUrl(options: {
  endpoint?: string;
  model: string;
  mode?: 'transcribe' | 'codemix';
  languageCode: string;
  streamType?: 'fast' | 'balanced';
  endpointing?: 'vad' | 'manual';
}): string {
  const base = options.endpoint ?? DEFAULT_SARVAM_REALTIME_WS_URL;
  const url = new URL(base);
  const lang =
    !options.languageCode || options.languageCode === 'auto' || options.languageCode === 'unknown'
      ? 'auto'
      : toBcp47LanguageCode(options.languageCode);

  url.searchParams.set('model', options.model || 'saaras:v4');
  // Never default to speech-to-English-translation mode
  url.searchParams.set('mode', options.mode === 'codemix' ? 'codemix' : 'transcribe');
  url.searchParams.set('language_code', lang);
  url.searchParams.set('stream_type', options.streamType === 'fast' ? 'fast' : 'balanced');
  url.searchParams.set('encoding', 'linear16');
  url.searchParams.set('sample_rate', '16000');
  url.searchParams.set('endpointing', options.endpointing === 'manual' ? 'manual' : 'vad');
  return url.toString();
}

function sendJson(ws: WebSocket, msg: RealtimeSttServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function parseRawString(raw: RawData): string {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) return Buffer.concat(raw).toString('utf8');
  if (Buffer.isBuffer(raw)) return raw.toString('utf8');
  return Buffer.from(raw).toString('utf8');
}

function rawDataToBuffer(raw: RawData): Buffer {
  if (Buffer.isBuffer(raw)) return raw;
  if (Array.isArray(raw)) return Buffer.concat(raw);
  if (raw instanceof ArrayBuffer) return Buffer.from(raw);
  return Buffer.from(String(raw));
}

function normalizeSarvamServerEvent(payload: unknown): RealtimeSttServerMessage | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  const evt =
    (typeof obj.event === 'string' ? obj.event : undefined) ??
    (typeof obj.type === 'string' ? obj.type : undefined) ??
    '';

  const nestedData =
    obj.data && typeof obj.data === 'object'
      ? (obj.data as Record<string, unknown>)
      : undefined;

  const transcript =
    typeof obj.text === 'string'
      ? obj.text
      : typeof nestedData?.text === 'string'
        ? nestedData.text
        : typeof nestedData?.transcript === 'string'
          ? nestedData.transcript
          : typeof obj.transcript === 'string'
            ? obj.transcript
            : undefined;

  const rawLang =
    typeof obj.language === 'string'
      ? obj.language
      : typeof nestedData?.language === 'string'
        ? nestedData.language
        : typeof nestedData?.language_code === 'string'
          ? nestedData.language_code
          : typeof obj.language_code === 'string'
            ? obj.language_code
            : undefined;

  const rawConfidence =
    obj.language_confidence ??
    nestedData?.language_confidence ??
    nestedData?.language_probability ??
    obj.language_probability;
  const prob =
    typeof rawConfidence === 'number'
      ? rawConfidence
      : typeof rawConfidence === 'string' && rawConfidence.trim() && Number.isFinite(Number(rawConfidence))
        ? Number(rawConfidence)
        : undefined;

  if (evt === 'session.begin' || evt === 'pong' || evt === 'config.updated' || evt === 'session.end') {
    return null;
  }

  if (evt === 'transcript.partial' || evt === 'partial') {
    if (transcript === undefined) return null;
    return {
      type: 'transcript.partial',
      transcript,
      detectedLanguage: rawLang,
    };
  }

  if (evt === 'transcript.final' || evt === 'final') {
    if (transcript === undefined) return null;
    return {
      type: 'transcript.final',
      transcript,
      detectedLanguage: rawLang,
      languageProbability: prob,
    };
  }

  if (evt === 'data' && transcript !== undefined) {
    const isPartial = nestedData?.is_final === false;
    return {
      type: isPartial ? 'transcript.partial' : 'transcript.final',
      transcript,
      detectedLanguage: rawLang,
      languageProbability: prob,
    };
  }

  if (evt === 'speech_start' || evt === 'vad.speech_start') {
    return { type: 'vad.speech_start' };
  }

  if (evt === 'speech_end' || evt === 'vad.speech_end') {
    return { type: 'vad.speech_end' };
  }

  if (evt === 'error') {
    const rawMsg =
      typeof obj.message === 'string'
        ? obj.message
        : typeof obj.error === 'string'
          ? obj.error
          : typeof nestedData?.message === 'string'
            ? nestedData.message
            : 'Sarvam realtime STT upstream error.';
    const code =
      typeof obj.code === 'string'
        ? obj.code
        : typeof nestedData?.code === 'string'
          ? nestedData.code
          : 'UPSTREAM_ERROR';
    const recoverable =
      typeof obj.is_fatal === 'boolean' ? !obj.is_fatal : code === 'chunk_too_large';
    return {
      type: 'error',
      code,
      message: rawMsg,
      recoverable,
    };
  }

  return null;
}

/**
 * Attaches a secure WebSocket proxy at /ws/speech on the existing Node HTTP server.
 * Accepts browser 16 kHz linear16 PCM frames and proxies them to Sarvam Saaras v4
 * Realtime WebSocket using backend-only api-subscription-key credentials.
 */
export function attachRealtimeSttProxy(
  server: http.Server,
  deps: RealtimeSttProxyDeps
): { wss: WebSocketServer; close: () => Promise<void> } {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  const keepaliveMs = deps.keepaliveIntervalMs ?? 25000;
  const maxConcurrentClients = deps.maxConcurrentClients ?? DEFAULT_MAX_CONCURRENT_CLIENTS;
  const handshakeTimeoutMs = deps.handshakeTimeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS;
  const maxSessionDurationMs = deps.maxSessionDurationMs ?? DEFAULT_MAX_SESSION_DURATION_MS;

  const handleUpgrade = (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    const reqUrl = new URL(req.url ?? '/', 'http://localhost');
    if (reqUrl.pathname !== REALTIME_STT_WS_PATH) {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (clientWs) => {
      if (wss.clients.size > maxConcurrentClients) {
        sendJson(clientWs, {
          type: 'error',
          code: 'TOO_MANY_CONNECTIONS',
          message: 'Too many active realtime speech sessions. Please retry shortly.',
          recoverable: true,
        });
        clientWs.close(1013, 'Server busy');
        return;
      }
      wss.emit('connection', clientWs, req);
    });
  };

  server.on('upgrade', handleUpgrade);

  wss.on('connection', (clientWs: WebSocket) => {
    let upstreamWs: WebSocket | null = null;
    let started = false;
    let closing = false;
    let pendingAudio: Buffer[] = [];
    let keepaliveTimer: ReturnType<typeof setInterval> | null = null;
    let stopGraceTimer: ReturnType<typeof setTimeout> | null = null;
    let handshakeTimer: ReturnType<typeof setTimeout> | null = null;
    let maxSessionTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = (reason?: string) => {
      if (closing) return;
      closing = true;
      if (handshakeTimer) {
        clearTimeout(handshakeTimer);
        handshakeTimer = null;
      }
      if (maxSessionTimer) {
        clearTimeout(maxSessionTimer);
        maxSessionTimer = null;
      }
      if (stopGraceTimer) {
        clearTimeout(stopGraceTimer);
        stopGraceTimer = null;
      }
      if (keepaliveTimer) {
        clearInterval(keepaliveTimer);
        keepaliveTimer = null;
      }
      pendingAudio = [];
      if (upstreamWs && upstreamWs.readyState <= WebSocket.OPEN) {
        try {
          upstreamWs.close(1000, reason ?? 'Client closed');
        } catch {
          upstreamWs.terminate();
        }
      }
      if (clientWs.readyState === WebSocket.OPEN) {
        sendJson(clientWs, { type: 'session.closed', reason });
        try {
          clientWs.close(1000, reason ?? 'Session ended');
        } catch {
          clientWs.terminate();
        }
      }
    };

    handshakeTimer = setTimeout(() => {
      if (!started && clientWs.readyState === WebSocket.OPEN) {
        sendJson(clientWs, {
          type: 'error',
          code: 'HANDSHAKE_TIMEOUT',
          message: 'Timed out waiting for realtime speech "start" frame.',
          recoverable: false,
        });
        cleanup('handshake_timeout');
      }
    }, handshakeTimeoutMs);
    handshakeTimer.unref();

    maxSessionTimer = setTimeout(() => {
      if (clientWs.readyState === WebSocket.OPEN) {
        sendJson(clientWs, {
          type: 'error',
          code: 'SESSION_MAX_DURATION',
          message: 'Realtime speech session reached the 10-minute safety duration limit.',
          recoverable: true,
        });
        cleanup('max_session_duration');
      }
    }, maxSessionDurationMs);
    maxSessionTimer.unref();

    const forwardPcmBuffer = (pcm: Buffer) => {
      if (pcm.byteLength === 0) return;

      // Split oversized buffers cleanly so Sarvam fast/balanced streams never throw chunk_too_large
      const chunks: Buffer[] = [];
      for (let off = 0; off < pcm.byteLength; off += SAFE_SUBCHUNK_BYTES) {
        chunks.push(pcm.subarray(off, Math.min(off + SAFE_SUBCHUNK_BYTES, pcm.byteLength)));
      }

      if (!upstreamWs || upstreamWs.readyState !== WebSocket.OPEN) {
        for (const chunk of chunks) {
          if (pendingAudio.length >= MAX_PENDING_AUDIO_CHUNKS) {
            pendingAudio.shift();
            sendJson(clientWs, {
              type: 'error',
              code: 'UPSTREAM_SLOW',
              message: 'Realtime speech buffer full while connecting upstream; dropping oldest audio frame.',
              recoverable: true,
            });
          }
          pendingAudio.push(chunk);
        }
        return;
      }

      for (const chunk of chunks) {
        if (upstreamWs.bufferedAmount > 256 * 1024) {
          sendJson(clientWs, {
            type: 'error',
            code: 'BACKPRESSURE',
            message: 'Realtime upstream socket backpressure detected; skipping frame.',
            recoverable: true,
          });
          return;
        }
        upstreamWs.send(
          JSON.stringify({
            event: 'audio_input',
            audio: chunk.toString('base64'),
          })
        );
      }
    };

    const startUpstreamSession = (startMsg: Extract<RealtimeSttClientMessage, { type: 'start' }>) => {
      if (startMsg.allowCloud !== true) {
        sendJson(clientWs, {
          type: 'error',
          code: 'CLOUD_CONSENT_REQUIRED',
          message: 'Cloud speech recognition requires explicit user permission.',
          recoverable: false,
        });
        clientWs.close(1008, 'Cloud speech consent required');
        return;
      }

      const apiKey = deps.config.sarvamApiKey;
      if (!apiKey) {
        sendJson(clientWs, {
          type: 'error',
          code: 'API_KEY_MISSING',
          message: 'SARVAM_API_KEY is not configured on the backend for realtime Sarvam Saaras v4 streaming.',
          recoverable: false,
        });
        clientWs.close(1011, 'SARVAM_API_KEY not configured');
        return;
      }

      started = true;
      if (handshakeTimer) {
        clearTimeout(handshakeTimer);
        handshakeTimer = null;
      }
      const mode: 'transcribe' | 'codemix' =
        startMsg.mode === 'codemix' ? 'codemix' : 'transcribe';
      const streamType: 'fast' | 'balanced' =
        startMsg.streamType === 'fast' ? 'fast' : 'balanced';
      const languageCode =
        !startMsg.languageCode || startMsg.languageCode === 'auto'
          ? 'auto'
          : toBcp47LanguageCode(startMsg.languageCode);

      const upstreamUrl = buildSarvamRealtimeUrl({
        endpoint: deps.upstreamEndpoint,
        model: deps.config.sarvamSttModel || 'saaras:v4',
        mode,
        languageCode,
        streamType,
        endpointing: startMsg.endpointing === 'manual' ? 'manual' : 'vad',
      });

      const headers = {
        'Api-Subscription-Key': apiKey,
      };

      try {
        upstreamWs = deps.createUpstreamWs
          ? deps.createUpstreamWs(upstreamUrl, headers)
          : new WebSocket(upstreamUrl, { headers });
      } catch (err) {
        sendJson(clientWs, {
          type: 'error',
          code: 'UPSTREAM_INIT_FAILED',
          message:
            err instanceof Error ? err.message : 'Unable to open Sarvam realtime WebSocket.',
          recoverable: false,
        });
        cleanup('upstream_init_failed');
        return;
      }

      upstreamWs.on('open', () => {
        sendJson(clientWs, {
          type: 'session.ready',
          provider: 'sarvam_saaras_realtime',
          model: deps.config.sarvamSttModel || 'saaras:v4',
          mode,
          languageCode,
          streamType,
        });

        while (pendingAudio.length > 0 && upstreamWs?.readyState === WebSocket.OPEN) {
          const chunk = pendingAudio.shift();
          if (chunk) {
            upstreamWs.send(
              JSON.stringify({
                event: 'audio_input',
                audio: chunk.toString('base64'),
              })
            );
          }
        }

        keepaliveTimer = setInterval(() => {
          if (upstreamWs?.readyState === WebSocket.OPEN) {
            upstreamWs.send(JSON.stringify({ event: 'ping' }));
            upstreamWs.ping();
          }
        }, keepaliveMs);
      });

      upstreamWs.on('message', (raw: RawData) => {
        try {
          const parsed = JSON.parse(parseRawString(raw)) as { event?: string };
          const mapped = normalizeSarvamServerEvent(parsed);
          if (mapped) {
            sendJson(clientWs, mapped);
          }
          if (parsed?.event === 'session.end') {
            cleanup('session_end');
          }
        } catch {
          // Ignore malformed upstream JSON frames cleanly
        }
      });

      upstreamWs.on('error', (err) => {
        const safeMsg = err.message.replace(apiKey, '[REDACTED]');
        sendJson(clientWs, {
          type: 'error',
          code: 'UPSTREAM_WS_ERROR',
          message: `Sarvam realtime speech error: ${safeMsg}`,
          recoverable: false,
        });
      });

      upstreamWs.on('close', (code, reasonBuf) => {
        const reason = reasonBuf?.toString('utf8') || `Upstream closed (${code})`;
        if (!closing && clientWs.readyState === WebSocket.OPEN) {
          if (code !== 1000 && code !== 1001) {
            sendJson(clientWs, {
              type: 'error',
              code: 'UPSTREAM_DISCONNECTED',
              message: `Realtime speech stream disconnected (${reason}).`,
              recoverable: false,
            });
          }
          cleanup(reason);
        }
      });
    };

    clientWs.on('message', (data: RawData, isBinary: boolean) => {
      if (isBinary) {
        if (!started) {
          sendJson(clientWs, {
            type: 'error',
            code: 'SESSION_NOT_STARTED',
            message: 'Send a "start" control frame before streaming binary PCM16 frames.',
            recoverable: false,
          });
          return;
        }
        forwardPcmBuffer(rawDataToBuffer(data));
        return;
      }

      let msg: RealtimeSttClientMessage;
      try {
        msg = JSON.parse(parseRawString(data)) as RealtimeSttClientMessage;
      } catch {
        sendJson(clientWs, {
          type: 'error',
          code: 'INVALID_JSON',
          message: 'Control message must be valid JSON.',
          recoverable: true,
        });
        return;
      }

      if (msg.type === 'start') {
        if (started) {
          sendJson(clientWs, {
            type: 'error',
            code: 'ALREADY_STARTED',
            message: 'Realtime speech session already started.',
            recoverable: true,
          });
          return;
        }
        startUpstreamSession(msg);
        return;
      }

      if (!started) {
        sendJson(clientWs, {
          type: 'error',
          code: 'SESSION_NOT_STARTED',
          message: 'Send a "start" control frame before streaming audio or commands.',
          recoverable: false,
        });
        return;
      }

      if (msg.type === 'audio' && typeof msg.audioBase64 === 'string') {
        forwardPcmBuffer(Buffer.from(msg.audioBase64, 'base64'));
      } else if (msg.type === 'flush') {
        if (upstreamWs?.readyState === WebSocket.OPEN) {
          upstreamWs.send(JSON.stringify({ event: 'flush' }));
        }
      } else if (msg.type === 'speech_start' || msg.type === 'speech_end') {
        if (upstreamWs?.readyState === WebSocket.OPEN) {
          upstreamWs.send(JSON.stringify({ event: msg.type }));
        }
      } else if (msg.type === 'stop') {
        if (upstreamWs?.readyState === WebSocket.OPEN) {
          upstreamWs.send(JSON.stringify({ event: 'end' }));
          if (!stopGraceTimer) {
            stopGraceTimer = setTimeout(() => cleanup('client_stopped'), 1800);
          }
        } else {
          cleanup('client_stopped');
        }
      }
    });

    clientWs.on('close', () => cleanup('client_disconnected'));
    clientWs.on('error', () => cleanup('client_error'));
  });

  return {
    wss,
    close: () =>
      new Promise<void>((resolve) => {
        server.off('upgrade', handleUpgrade);
        for (const client of wss.clients) {
          try {
            client.close(1001, 'Server shutting down');
          } catch {
            client.terminate();
          }
        }
        wss.close(() => resolve());
      }),
  };
}
