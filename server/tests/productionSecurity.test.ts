import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import type { ServerConfig } from '../src/config.js';
import { attachRealtimeSttProxy } from '../src/providers/sarvamRealtimeSttProxy.js';
import { SarvamTranslationProvider } from '../src/providers/sarvamTranslationProvider.js';

function createTestConfig(sarvamApiKey: string | null = 'test-secret-key-98765'): ServerConfig {
  return {
    port: 0,
    version: '0.2.0',
    sarvamApiKey,
    sarvamTranslateModel: 'mayura:v1',
    sarvamSttModel: 'saaras:v4',
    sarvamTtsModel: 'bulbul:v4-flash',
    sarvamChatModel: 'sarvam-105b-conversations',
  };
}

async function startHttpServer(app: ReturnType<typeof createApp>) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind test HTTP server');
  }
  return {
    server,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('Production Security, Rate Limiting & Timeout Hardening', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('sets security headers, disables x-powered-by, and never leaks SARVAM_API_KEY in public endpoints', async () => {
    const config = createTestConfig('super-secret-sarvam-key-xyz');
    const app = createApp({ config, disableRateLimit: true });
    const srv = await startHttpServer(app);
    cleanups.push(srv.close);

    const healthRes = await fetch(`${srv.baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(healthRes.headers.get('x-frame-options')).toBe('DENY');
    expect(healthRes.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(healthRes.headers.get('x-powered-by')).toBeNull();

    const healthBody = await healthRes.text();
    const configBody = await (await fetch(`${srv.baseUrl}/api/config`)).text();
    expect(healthBody).not.toContain('super-secret-sarvam-key-xyz');
    expect(configBody).not.toContain('super-secret-sarvam-key-xyz');
  });

  it('enforces cloud consent checks and input payload size / MIME / ID boundaries', async () => {
    const config = createTestConfig();
    const app = createApp({ config, disableRateLimit: true });
    const srv = await startHttpServer(app);
    cleanups.push(srv.close);

    // 1. Oversized (>2MB) non-audio JSON body rejected with HTTP 413
    const hugeTranslate = await fetch(`${srv.baseUrl}/api/translate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        text: 'a'.repeat(2_300_000),
        sourceLanguage: 'en',
        targetLanguage: 'hi',
      }),
    });
    expect(hugeTranslate.status).toBe(413);

    // 2. Rejects unsupported MIME type on REST STT and invalid batch jobId
    const badMimeRes = await fetch(`${srv.baseUrl}/api/speech/transcribe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        allowCloud: true,
        audioBase64: Buffer.from('hello').toString('base64'),
        mimeType: 'application/x-msdownload',
      }),
    });
    expect(badMimeRes.status).toBe(400);

    const badJobRes = await fetch(`${srv.baseUrl}/api/speech/batch/job$invalid!?allowCloud=true`);
    expect(badJobRes.status).toBe(400);

    // 3. Rejects oversized TTS (>2500 chars) and Orchestrate (>2000 chars)
    const longTts = await fetch(`${srv.baseUrl}/api/tts/speak`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        allowCloud: true,
        text: 'a'.repeat(2501),
        targetLanguage: 'hi',
      }),
    });
    expect(longTts.status).toBe(400);

    const longOrch = await fetch(`${srv.baseUrl}/api/orchestrate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        text: 'a'.repeat(2001),
        targetLanguage: 'hi',
      }),
    });
    expect(longOrch.status).toBe(400);

    // 4. Rejects missing cloud consent cleanly with 403
    const noConsentTts = await fetch(`${srv.baseUrl}/api/tts/speak`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        allowCloud: false,
        text: 'Hello',
        targetLanguage: 'hi',
      }),
    });
    expect(noConsentTts.status).toBe(403);
  });

  it('rate limits paid diagnostic sample probes (HTTP 429) without blocking health checks', async () => {
    const config = createTestConfig(null);
    const app = createApp({ config });
    const srv = await startHttpServer(app);
    cleanups.push(srv.close);

    let lastStatus = 200;
    let sawRateLimit = false;
    for (let i = 0; i < 18; i += 1) {
      const r = await fetch(`${srv.baseUrl}/api/diagnostics/probe`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'tts', runSample: true }),
      });
      lastStatus = r.status;
      if (r.status === 429) {
        sawRateLimit = true;
        expect(r.headers.get('retry-after')).toBeTruthy();
        break;
      }
    }
    expect(sawRateLimit).toBe(true);
    expect(lastStatus).toBe(429);

    // Health check stays responsive even when sample probe bucket is exhausted
    const health = await fetch(`${srv.baseUrl}/api/health`);
    expect(health.status).toBe(200);
  });

  it('times out stalled SarvamTranslationProvider upstream requests and redacts secret keys', async () => {
    const secret = 'sarvam-secret-timeout-key';
    const provider = new SarvamTranslationProvider({
      apiKey: secret,
      fetchFn: (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error(`Aborted request for ${secret}`);
            err.name = 'AbortError';
            reject(err);
          });
        }),
    });

    const result = await provider.translate('Hello world', 'en', 'hi', 40);
    expect(result.translated).toBe(false);
    expect(result.error).toContain('timed out');
    expect(result.error).not.toContain(secret);
  });

  it('enforces WebSocket handshake timeout and max concurrent client caps in realtime STT proxy', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200);
      res.end('ok');
    });
    const proxy = attachRealtimeSttProxy(server, {
      config: createTestConfig(null),
      maxConcurrentClients: 1,
      handshakeTimeoutMs: 120,
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(async () => {
      await proxy.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const ws1 = new WebSocket(`ws://127.0.0.1:${port}/ws/speech`);
    const ws1Messages: Array<{ type?: string; code?: string }> = [];
    await new Promise<void>((resolve) => {
      ws1.on('open', () => resolve());
      ws1.on('message', (d) => {
        ws1Messages.push(JSON.parse(String(d)));
      });
    });

    // Second concurrent client hits maxConcurrentClients = 1
    const ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws/speech`);
    const ws2Error = await new Promise<{ type?: string; code?: string }>((resolve) => {
      ws2.on('message', (d) => resolve(JSON.parse(String(d))));
    });
    expect(ws2Error.code).toBe('TOO_MANY_CONNECTIONS');

    // First client never sends 'start' -> closes on handshake timeout
    await new Promise<void>((resolve) => {
      ws1.on('close', () => resolve());
    });
    expect(ws1Messages.some((m) => m.code === 'HANDSHAKE_TIMEOUT')).toBe(true);
  });
});
