import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket, { WebSocketServer } from 'ws';
import { createApp } from '../src/app.js';
import { loadServerConfig } from '../src/config.js';
import {
  attachRealtimeSttProxy,
  buildSarvamRealtimeUrl,
} from '../src/providers/sarvamRealtimeSttProxy.js';

async function startProxyTestHarness(options?: {
  apiKey?: string | null;
  withMockUpstream?: boolean;
  mockPartialText?: string;
  mockFinalText?: string;
  mockDetectedLang?: string;
}) {
  const serversToClose: Array<() => Promise<void>> = [];

  let mockUpstreamPort = 0;
  let capturedUpstreamHeaders: http.IncomingHttpHeaders = {};
  let capturedUpstreamUrl = '';
  const receivedUpstreamMessages: Array<Record<string, unknown>> = [];
  let activeUpstreamClient: WebSocket | null = null;

  if (options?.withMockUpstream) {
    const upstreamWss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    await new Promise<void>((resolve) => upstreamWss.once('listening', resolve));
    const addr = upstreamWss.address();
    if (!addr || typeof addr === 'string') throw new Error('Upstream WS failed');
    mockUpstreamPort = addr.port;

    upstreamWss.on('connection', (ws, req) => {
      activeUpstreamClient = ws;
      capturedUpstreamHeaders = req.headers;
      capturedUpstreamUrl = req.url ?? '';

      // Sarvam official session.begin wire event
      ws.send(
        JSON.stringify({
          event: 'session.begin',
          request_id: 'req-rt-1',
          config: { model: 'saaras:v4' },
        })
      );

      ws.on('message', (raw) => {
        try {
          const parsed = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
          receivedUpstreamMessages.push(parsed);

          if (
            parsed.event === 'audio_input' &&
            receivedUpstreamMessages.filter((m) => m.event === 'audio_input').length === 1
          ) {
            ws.send(
              JSON.stringify({
                event: 'vad.speech_start',
                utterance_idx: 0,
                confidence: 0.92,
              })
            );
            // Official Sarvam v4 wire format: `text` and `language` at top level!
            ws.send(
              JSON.stringify({
                event: 'transcript.partial',
                utterance_idx: 0,
                text: options.mockPartialText ?? 'మా వీధిలో నీటి...',
                language: options.mockDetectedLang ?? 'te-IN',
              })
            );
          }
          if (parsed.event === 'flush' || parsed.event === 'end') {
            ws.send(
              JSON.stringify({
                event: 'transcript.final',
                utterance_idx: 0,
                text: options.mockFinalText ?? 'మా వీధిలో నీటి పైపు లీక్ అవుతోంది.',
                language: options.mockDetectedLang ?? 'te-IN',
                language_confidence: 0.98,
              })
            );
          }
        } catch {
          // ignore
        }
      });
    });

    serversToClose.push(
      () =>
        new Promise<void>((resolve) => {
          upstreamWss.close(() => resolve());
        })
    );
  }

  const config = loadServerConfig({
    PORT: '0',
    SARVAM_API_KEY: options?.apiKey ?? undefined,
    SARVAM_STT_MODEL: 'saaras:v4',
  });
  const app = createApp({ config });
  const httpServer = http.createServer(app);
  const proxy = attachRealtimeSttProxy(httpServer, {
    config,
    upstreamEndpoint: mockUpstreamPort
      ? `ws://127.0.0.1:${mockUpstreamPort}/speech-to-text-realtime/ws`
      : undefined,
    keepaliveIntervalMs: 60000,
  });

  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const proxyAddr = httpServer.address();
  if (!proxyAddr || typeof proxyAddr === 'string') throw new Error('Proxy server failed');
  const wsUrl = `ws://127.0.0.1:${proxyAddr.port}/ws/speech`;

  serversToClose.push(async () => {
    await proxy.close();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  });

  return {
    wsUrl,
    getCapturedHeaders: () => capturedUpstreamHeaders,
    getCapturedUrl: () => capturedUpstreamUrl,
    getUpstreamMessages: () => receivedUpstreamMessages,
    getActiveUpstreamClient: () => activeUpstreamClient,
    closeAll: async () => {
      for (const fn of serversToClose.reverse()) {
        await fn();
      }
    },
  };
}

describe('Sarvam Saaras v4 Realtime WebSocket Proxy (Test Cases 1-5, 16-18)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('enforces official /speech-to-text-realtime/ws params (saaras:v4, transcribe, linear16, 16000 Hz, te/hi/gu/en/auto)', () => {
    for (const [input, expected] of [
      ['te', 'te-IN'],
      ['hi', 'hi-IN'],
      ['gu', 'gu-IN'],
      ['en', 'en-IN'],
      ['auto', 'auto'],
    ]) {
      const u = new URL(
        buildSarvamRealtimeUrl({
          model: 'saaras:v4',
          languageCode: input,
        })
      );
      expect(u.origin + u.pathname).toBe('wss://api.sarvam.ai/speech-to-text-realtime/ws');
      expect(u.searchParams.get('model')).toBe('saaras:v4');
      expect(u.searchParams.get('mode')).toBe('transcribe');
      expect(u.searchParams.get('language_code')).toBe(expected);
      expect(u.searchParams.get('encoding')).toBe('linear16');
      expect(u.searchParams.get('sample_rate')).toBe('16000');
      expect(u.searchParams.get('endpointing')).toBe('vad');
    }
  });

  it('enforces cloud consent & reports missing SARVAM_API_KEY without leaking credentials', async () => {
    const hConsent = await startProxyTestHarness({ apiKey: 'sk-test-secret' });
    cleanups.push(hConsent.closeAll);

    const ws1 = new WebSocket(hConsent.wsUrl);
    const msgs1: Array<{ type: string; code?: string }> = [];
    await new Promise<void>((resolve) => {
      ws1.on('open', () => {
        ws1.send(JSON.stringify({ type: 'start', languageCode: 'te-IN', allowCloud: false }));
      });
      ws1.on('message', (raw) => msgs1.push(JSON.parse(raw.toString('utf8'))));
      ws1.on('close', () => resolve());
    });
    expect(msgs1.some((m) => m.type === 'error' && m.code === 'CLOUD_CONSENT_REQUIRED')).toBe(true);

    const hMissing = await startProxyTestHarness({ apiKey: null });
    cleanups.push(hMissing.closeAll);
    const ws2 = new WebSocket(hMissing.wsUrl);
    const msgs2: Array<{ type: string; code?: string; message?: string }> = [];
    await new Promise<void>((resolve) => {
      ws2.on('open', () => {
        ws2.send(JSON.stringify({ type: 'start', languageCode: 'hi-IN', allowCloud: true }));
      });
      ws2.on('message', (raw) => msgs2.push(JSON.parse(raw.toString('utf8'))));
      ws2.on('close', () => resolve());
    });
    const err = msgs2.find((m) => m.type === 'error');
    expect(err?.code).toBe('API_KEY_MISSING');
    expect(err?.message).toContain('SARVAM_API_KEY');
  });

  it('Test 16 & 17: proxies binary 16 kHz PCM -> audio_input and relays Sarvam v4 text + language + language_confidence events', async () => {
    const harness = await startProxyTestHarness({
      apiKey: 'secret-proxy-key-99',
      withMockUpstream: true,
      mockPartialText: 'ગાંધી નગર વોર્ડ...',
      mockFinalText: 'ગાંધી નગર વોર્ડ 12 પાસે પાણીની પાઇપ લીક થઈ રહી છે.',
      mockDetectedLang: 'gu-IN',
    });
    cleanups.push(harness.closeAll);

    const ws = new WebSocket(harness.wsUrl);
    const serverEvents: Array<Record<string, unknown>> = [];

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WS relay timed out')), 4000);
      ws.on('open', () => {
        ws.send(
          JSON.stringify({
            type: 'start',
            languageCode: 'auto',
            mode: 'transcribe',
            allowCloud: true,
          })
        );
      });
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
        serverEvents.push(msg);

        if (msg.type === 'session.ready') {
          ws.send(Buffer.alloc(3200, 1), { binary: true });
        } else if (msg.type === 'transcript.partial') {
          ws.send(JSON.stringify({ type: 'flush' }));
        } else if (msg.type === 'transcript.final') {
          clearTimeout(timer);
          ws.close();
          resolve();
        }
      });
      ws.on('error', reject);
    });

    expect(harness.getCapturedHeaders()['api-subscription-key']).toBe('secret-proxy-key-99');
    expect(harness.getCapturedUrl()).toContain('mode=transcribe');
    expect(harness.getCapturedUrl()).toContain('language_code=auto');

    const partial = serverEvents.find((m) => m.type === 'transcript.partial');
    const finalEvt = serverEvents.find((m) => m.type === 'transcript.final');
    const vadStart = serverEvents.find((m) => m.type === 'vad.speech_start');
    expect(vadStart).toBeDefined();
    expect(partial?.transcript).toBe('ગાંધી નગર વોર્ડ...');
    expect(finalEvt?.transcript).toBe('ગાંધી નગર વોર્ડ 12 પાસે પાણીની પાઇપ લીક થઈ રહી છે.');
    expect(finalEvt?.detectedLanguage).toBe('gu-IN');
    expect(finalEvt?.languageProbability).toBe(0.98);
  });

  it('Test 18: handles WebSocket upstream disconnect and chunk splitting cleanly without leaking key', async () => {
    const harness = await startProxyTestHarness({
      apiKey: 'secret-proxy-key-split',
      withMockUpstream: true,
    });
    cleanups.push(harness.closeAll);

    const ws = new WebSocket(harness.wsUrl);
    const events: Array<Record<string, unknown>> = [];

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Split/close test timed out')), 4000);
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'start', languageCode: 'te-IN', allowCloud: true }));
      });
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
        events.push(msg);

        if (msg.type === 'session.ready') {
          ws.send(Buffer.alloc(9600, 2), { binary: true });
          setTimeout(() => {
            harness.getActiveUpstreamClient()?.close(1011, 'Upstream reset');
          }, 80);
        } else if (msg.type === 'error' && msg.code === 'UPSTREAM_DISCONNECTED') {
          clearTimeout(timer);
          resolve();
        }
      });
      ws.on('error', reject);
    });

    const audioChunks = harness.getUpstreamMessages().filter((m) => m.event === 'audio_input');
    expect(audioChunks.length).toBe(3);
    expect(JSON.stringify(events)).not.toContain('secret-proxy-key-split');
  });
});
