import { EventEmitter } from 'node:events';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type WebSocket from 'ws';
import { createApp } from '../src/app.js';
import { loadServerConfig } from '../src/config.js';
import { ProviderDiagnosticsRunner } from '../src/providers/providerDiagnosticsRunner.js';
import { SarvamBatchSpeechProvider } from '../src/providers/sarvamBatchSpeechProvider.js';
import { SarvamSpeechProvider } from '../src/providers/sarvamSpeechProvider.js';

function createMockBatchFetch(options: {
  containerType?: 'AWS' | 'Azure';
  transcript?: string;
  languageCode?: string;
  failStatus?: number;
}) {
  const calls: Array<{ url: string; method: string; headers?: HeadersInit; body?: unknown }> = [];
  let startCount = 0;

  const fetchFn: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method ?? 'GET';
    calls.push({ url, method, headers: init?.headers, body: init?.body });

    if (options.failStatus && url.endsWith('/speech-to-text/job/v1')) {
      return new Response(JSON.stringify({ error: { message: 'Invalid subscription key' } }), {
        status: options.failStatus,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.endsWith('/speech-to-text/job/v1') && method === 'POST') {
      return new Response(
        JSON.stringify({
          job_id: 'job-bs-39s-1',
          job_state: 'Accepted',
          storage_container_type: options.containerType ?? 'AWS',
        }),
        { status: 202, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.endsWith('/upload-files')) {
      return new Response(
        JSON.stringify({
          job_id: 'job-bs-39s-1',
          storage_container_type: options.containerType ?? 'AWS',
          upload_urls: {
            'civic-issue.webm': {
              file_url: 'https://storage.example.test/presigned/civic-issue.webm',
            },
            'civic-issue.wav': {
              file_url: 'https://storage.example.test/presigned/civic-issue.wav',
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('https://storage.example.test/presigned/')) {
      return new Response('', { status: 200 });
    }

    if (url.endsWith('/start')) {
      startCount += 1;
      return new Response(JSON.stringify({ job_state: 'Running' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.endsWith('/status')) {
      return new Response(
        JSON.stringify({
          job_id: 'job-bs-39s-1',
          job_state: 'Completed',
          storage_container_type: options.containerType ?? 'AWS',
          job_details: [
            {
              state: 'Success',
              outputs: [{ file_name: '0.json' }],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.endsWith('/download-files')) {
      return new Response(
        JSON.stringify({
          download_urls: {
            '0.json': { file_url: 'https://storage.example.test/out/0.json' },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('https://storage.example.test/out/')) {
      return new Response(
        JSON.stringify({
          transcript: options.transcript ?? 'વડોદરા માં Waghodia Road par pothole છે.',
          language_code: options.languageCode ?? 'gu-IN',
          language_probability: 0.96,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response('Not found', { status: 404 });
  };

  return { fetchFn, calls, getStartCount: () => startCount };
}

class MockDiagnosticWs extends EventEmitter {
  closedWith: { code?: number; reason?: string } | null = null;
  terminated = false;

  send() {
    // no-op
  }

  close(code?: number, reason?: string) {
    this.closedWith = { code, reason };
  }

  terminate() {
    this.terminated = true;
  }
}

describe('Civic 39s/60s REST Firewall, Batch STT & Interactive Diagnostics APIs (Tests A, C, D, K)', () => {
  const TEST_SECRET = 'mock-sarvam-unit-test-placeholder';

  it('Test A & C: blocks >30s REST transcription (39s / 60s) before upstream call and routes via Batch STT', async () => {
    let restFetchCalls = 0;
    const speechProvider = new SarvamSpeechProvider({
      apiKey: TEST_SECRET,
      model: 'saaras:v4',
      fetchFn: async () => {
        restFetchCalls += 1;
        return new Response('{}', { status: 200 });
      },
    });

    const mockBatch = createMockBatchFetch({
      containerType: 'AWS',
      transcript: 'Waghodia Road Ward 12 mein बड़ा pothole hai, water leakage bhi ho raha hai.',
      languageCode: 'hi-IN',
    });
    const batchSpeechProvider = new SarvamBatchSpeechProvider({
      apiKey: TEST_SECRET,
      model: 'saaras:v4',
      fetchFn: mockBatch.fetchFn,
    });

    const app = createApp({
      config: { ...loadServerConfig(), sarvamApiKey: TEST_SECRET },
      speechProvider,
      batchSpeechProvider,
    });

    const sampleAudio = Buffer.from('mock-webm-opus-39s-bytes').toString('base64');

    // Test A: 39s clip MUST be blocked on /api/speech/transcribe with 0 upstream calls
    const rest39 = await request(app).post('/api/speech/transcribe').send({
      audioBase64: sampleAudio,
      mimeType: 'audio/webm;codecs=opus',
      languageCode: 'unknown',
      mode: 'codemix',
      durationSec: 39,
      allowCloud: true,
    });
    expect(rest39.status).toBe(400);
    expect(rest39.body.success).toBe(false);
    expect(rest39.body.errorCode).toBe('DURATION_EXCEEDS_REST_LIMIT');
    expect(rest39.body.retryableWithBatch).toBe(true);
    expect(restFetchCalls).toBe(0);

    // Test C: 60s clip MUST also be blocked on /api/speech/transcribe
    const rest60 = await request(app).post('/api/speech/transcribe').send({
      audioBase64: sampleAudio,
      mimeType: 'audio/webm;codecs=opus',
      languageCode: 'auto',
      mode: 'codemix',
      durationSec: 60,
      allowCloud: true,
    });
    expect(rest60.status).toBe(400);
    expect(rest60.body.errorCode).toBe('DURATION_EXCEEDS_REST_LIMIT');
    expect(restFetchCalls).toBe(0);

    // Route 39s clip to Batch STT (/api/speech/batch) with idempotent clientRequestId
    const batchRes = await request(app).post('/api/speech/batch').send({
      audioBase64: sampleAudio,
      mimeType: 'audio/webm;codecs=opus',
      languageCode: 'unknown',
      mode: 'codemix',
      durationSec: 39,
      clientRequestId: 'req-civic-39s-1',
      allowCloud: true,
      waitMs: 500,
    });

    expect(batchRes.status).toBe(200);
    expect(batchRes.body.success).toBe(true);
    expect(batchRes.body.jobId).toBe('job-bs-39s-1');
    expect(batchRes.body.jobState).toBe('Completed');
    expect(batchRes.body.mode).toBe('codemix');
    expect(batchRes.body.transcript).toContain('Waghodia Road Ward 12');

    // Duplicate retry with same clientRequestId must deduplicate rather than start another job
    const dedupRes = await request(app).post('/api/speech/batch').send({
      audioBase64: sampleAudio,
      mimeType: 'audio/webm;codecs=opus',
      languageCode: 'unknown',
      mode: 'codemix',
      clientRequestId: 'req-civic-39s-1',
      allowCloud: true,
    });
    expect(dedupRes.status).toBe(200);
    expect(dedupRes.body.deduplicated).toBe(true);
    expect(mockBatch.getStartCount()).toBe(1);

    // Status polling enforces allowCloud=true
    const forbiddenPoll = await request(app).get('/api/speech/batch/job-bs-39s-1');
    expect(forbiddenPoll.status).toBe(403);

    const allowedPoll = await request(app).get(
      '/api/speech/batch/job-bs-39s-1?allowCloud=true'
    );
    expect(allowedPoll.status).toBe(200);
    expect(allowedPoll.body.jobState).toBe('Completed');
  });

  it('Batch STT sets x-ms-blob-type header for Azure storage and sanitizes 401 auth errors', async () => {
    const azureBatch = createMockBatchFetch({ containerType: 'Azure' });
    const azureProvider = new SarvamBatchSpeechProvider({
      apiKey: TEST_SECRET,
      fetchFn: azureBatch.fetchFn,
    });
    const res = await azureProvider.submitBatchJob({
      audioBuffer: Buffer.from('test-audio'),
      mimeType: 'audio/wav',
      languageCode: 'te-IN',
      mode: 'transcribe',
    });
    expect(res.success).toBe(true);
    const putCall = azureBatch.calls.find((c) => c.method === 'PUT');
    expect((putCall?.headers as Record<string, string>)['x-ms-blob-type']).toBe('BlockBlob');

    const failBatch = createMockBatchFetch({ failStatus: 401 });
    const failProvider = new SarvamBatchSpeechProvider({
      apiKey: TEST_SECRET,
      fetchFn: failBatch.fetchFn,
    });
    const failRes = await failProvider.submitBatchJob({
      audioBuffer: Buffer.from('test-audio'),
      mimeType: 'audio/webm',
      languageCode: 'unknown',
      mode: 'codemix',
    });
    expect(failRes.success).toBe(false);
    expect(JSON.stringify(failRes)).not.toContain(TEST_SECRET);
  });

  it('Test K: /api/diagnostics/probe performs real checks, reports honest stateless wording & errors', async () => {
    const config = { ...loadServerConfig(), sarvamApiKey: TEST_SECRET };
    const wsInstances: MockDiagnosticWs[] = [];

    const runner = new ProviderDiagnosticsRunner({
      config,
      createUpstreamWs: () => {
        const ws = new MockDiagnosticWs();
        wsInstances.push(ws);
        setTimeout(() => {
          ws.emit('open');
          ws.emit('message', Buffer.from(JSON.stringify({ event: 'session.begin' })));
        }, 10);
        return ws as unknown as WebSocket;
      },
      fetchFn: async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/speech-to-text/job/v1')) {
          return new Response(JSON.stringify({ job_id: 'job-probe-1', job_state: 'Accepted' }), {
            status: 202,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('{}', { status: 200 });
      },
    });

    const app = createApp({ config, diagnosticsRunner: runner });

    // 1. Realtime WS probe: genuine handshake + clean code 1000 close
    const wsProbe = await request(app)
      .post('/api/diagnostics/probe')
      .send({ provider: 'speech_realtime', allowCloud: true });
    expect(wsProbe.status).toBe(200);
    expect(wsProbe.body.state).toBe('last_test_passed');
    expect(wsProbe.body.statusLabel).toBe('Last handshake test passed');
    expect(wsProbe.body.stateless).toBe(false);
    expect(wsInstances[0]?.closedWith?.code).toBe(1000);

    // 2. Stateless REST probe: honest wording ("Last connection test passed", stateless: true)
    const batchProbe = await request(app)
      .post('/api/diagnostics/probe')
      .send({ provider: 'speech_rest_batch', allowCloud: true, runSample: false });
    expect(batchProbe.status).toBe(200);
    expect(batchProbe.body.stateless).toBe(true);
    expect(batchProbe.body.statusLabel).toMatch(/Last connection test passed|Reachable/i);
    expect(batchProbe.body.lastTestedAt).toBeTruthy();

    // 3. Consent disabled check
    const consentBlocked = await request(app)
      .post('/api/diagnostics/probe')
      .send({ provider: 'translation', allowCloud: false });
    expect(consentBlocked.status).toBe(200);
    expect(consentBlocked.body.state).toBe('consent_disabled');

    // 4. Auth 401 failure without secret leak
    const authFailRunner = new ProviderDiagnosticsRunner({
      config,
      createUpstreamWs: () => {
        const ws = new MockDiagnosticWs();
        setTimeout(() => {
          ws.emit('unexpected-response', {}, { statusCode: 401 });
        }, 10);
        return ws as unknown as WebSocket;
      },
    });
    const authFailRes = await authFailRunner.runProbe({
      provider: 'speech_realtime',
      allowCloud: true,
    });
    expect(authFailRes.state).toBe('auth_failed');
    expect(JSON.stringify(authFailRes)).not.toContain(TEST_SECRET);

    // 5. Missing key check
    const noKeyRunner = new ProviderDiagnosticsRunner({
      config: { ...config, sarvamApiKey: null },
    });
    const missingRes = await noKeyRunner.runProbe({ provider: 'tts', allowCloud: true });
    expect(missingRes.state).toBe('missing_credentials');
  });
});
