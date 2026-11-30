import WebSocket from 'ws';
import type {
  ProviderDiagnosticProbeResult,
  ProviderProbeId,
  VoiceProfileId,
} from '../../../shared/types.js';
import type { ServerConfig } from '../config.js';
import { buildSarvamRealtimeUrl } from './sarvamRealtimeSttProxy.js';
import { SarvamChatProvider } from './sarvamChatProvider.js';
import { SarvamSpeechProvider } from './sarvamSpeechProvider.js';
import { SarvamTranslationProvider } from './sarvamTranslationProvider.js';
import type { UnifiedVoiceProvider } from './voiceProvider.js';

export interface DiagnosticsRunnerDeps {
  config: ServerConfig;
  fetchFn?: typeof fetch;
  createUpstreamWs?: (url: string, headers: Record<string, string>) => WebSocket;
  translationProvider?: SarvamTranslationProvider;
  speechProvider?: SarvamSpeechProvider;
  voiceProvider?: UnifiedVoiceProvider;
  chatProvider?: SarvamChatProvider;
}

export interface DiagnosticProbeRequest {
  provider: ProviderProbeId;
  allowCloud?: boolean;
  runSample?: boolean;
  languageCode?: string;
  voiceProfile?: VoiceProfileId;
  speaker?: string;
  pace?: number;
}

function createSilentWavBuffer(durationMs: number = 450, sampleRate: number = 16000): Buffer {
  const numSamples = Math.max(1600, Math.floor((sampleRate * durationMs) / 1000));
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

function classifyFailureState(errText: string): {
  state: 'auth_failed' | 'network_failed' | 'upstream_unavailable' | 'last_test_failed';
  statusLabel: string;
  remediation: string;
} {
  if (/401|403|unauthori|invalid api|subscription key|auth/i.test(errText)) {
    return {
      state: 'auth_failed',
      statusLabel: 'Authentication failed',
      remediation: 'Check SARVAM_API_KEY in your server .env file, restart the server, and retry.',
    };
  }
  if (/enotfound|econnrefused|network|fetch failed|timed out|abort|socket|dns/i.test(errText)) {
    return {
      state: 'network_failed',
      statusLabel: 'Network failure',
      remediation: 'Verify server outbound internet connectivity and DNS resolution to api.sarvam.ai.',
    };
  }
  if (/500|502|503|504|upstream|unavailable|429/i.test(errText)) {
    return {
      state: 'upstream_unavailable',
      statusLabel: 'Upstream unavailable',
      remediation: 'Sarvam upstream returned an error or rate limit. Wait a moment and retry.',
    };
  }
  return {
    state: 'last_test_failed',
    statusLabel: 'Last test failed',
    remediation: 'Review configuration and retry the connection probe.',
  };
}

/**
 * Executes genuine backend diagnostic probes for each configured provider
 * without exposing API keys or fabricating connection status.
 */
export class ProviderDiagnosticsRunner {
  private readonly deps: DiagnosticsRunnerDeps;

  constructor(deps: DiagnosticsRunnerDeps) {
    this.deps = deps;
  }

  private sanitize(text: string): string {
    const key = this.deps.config.sarvamApiKey;
    return key ? text.replaceAll(key, '[REDACTED]') : text;
  }

  async runProbe(
    req: DiagnosticProbeRequest
  ): Promise<ProviderDiagnosticProbeResult & { audioBase64?: string; mimeType?: string }> {
    const now = new Date().toISOString();
    const apiKey = this.deps.config.sarvamApiKey;

    if (!apiKey) {
      return {
        providerId: req.provider,
        state: 'missing_credentials',
        statusLabel: 'Missing credentials',
        stateless: req.provider !== 'speech_realtime',
        lastTestedAt: now,
        message: 'SARVAM_API_KEY is not set in the server environment.',
        remediation: 'Set SARVAM_API_KEY in .env, restart the backend container, and re-run diagnostics.',
      };
    }

    if (req.allowCloud === false) {
      return {
        providerId: req.provider,
        state: 'consent_disabled',
        statusLabel: 'Consent disabled',
        stateless: req.provider !== 'speech_realtime',
        lastTestedAt: now,
        message: 'Cloud permission toggle for this capability is disabled in Settings.',
        remediation: 'Enable cloud permission in Settings (Privacy / Speech / Voice) to run upstream tests.',
      };
    }

    if (req.provider === 'speech_realtime') {
      return this.probeRealtimeWs(req, apiKey);
    }
    if (req.provider === 'speech_rest_batch') {
      return this.probeRestAndBatchStt(req, apiKey);
    }
    if (req.provider === 'translation') {
      return this.probeTranslation(req, apiKey);
    }
    if (req.provider === 'tts') {
      return this.probeTts(req);
    }
    return this.probeOrchestrator(req);
  }

  private async probeRealtimeWs(
    req: DiagnosticProbeRequest,
    apiKey: string
  ): Promise<ProviderDiagnosticProbeResult> {
    const startedAt = Date.now();
    const model = this.deps.config.sarvamSttModel || 'saaras:v4';
    const upstreamUrl = buildSarvamRealtimeUrl({
      model,
      mode: 'codemix',
      languageCode: 'auto',
      streamType: 'balanced',
      endpointing: 'vad',
    });

    return new Promise((resolve) => {
      let settled = false;
      let handshakeOk = false;

      const finish = (res: ProviderDiagnosticProbeResult) => {
        if (settled) return;
        settled = true;
        resolve(res);
      };

      const timeout = setTimeout(() => {
        try {
          ws.terminate();
        } catch {
          // ignore
        }
        finish({
          providerId: 'speech_realtime',
          state: 'network_failed',
          statusLabel: 'Handshake timed out',
          stateless: false,
          lastTestedAt: new Date().toISOString(),
          latencyMs: Date.now() - startedAt,
          model,
          message: 'Timed out waiting for Sarvam Realtime WebSocket handshake (session.begin).',
          remediation: 'Check outbound WebSocket (wss://api.sarvam.ai) connectivity and retry.',
        });
      }, 8000);

      let ws: WebSocket;
      try {
        const headers = { 'Api-Subscription-Key': apiKey };
        ws = this.deps.createUpstreamWs
          ? this.deps.createUpstreamWs(upstreamUrl, headers)
          : new WebSocket(upstreamUrl, { headers });
      } catch (err) {
        clearTimeout(timeout);
        const msg = this.sanitize(err instanceof Error ? err.message : 'WS creation error');
        const cls = classifyFailureState(msg);
        finish({
          providerId: 'speech_realtime',
          state: cls.state,
          statusLabel: cls.statusLabel,
          stateless: false,
          lastTestedAt: new Date().toISOString(),
          latencyMs: Date.now() - startedAt,
          model,
          message: msg,
          remediation: cls.remediation,
        });
        return;
      }

      ws.on('open', () => {
        if (req.runSample) {
          const samplePcm = createSilentWavBuffer(300, 16000).subarray(44);
          ws.send(
            JSON.stringify({
              event: 'audio_input',
              audio: samplePcm.toString('base64'),
            })
          );
          ws.send(JSON.stringify({ event: 'flush' }));
        }
      });

      ws.on('message', (raw) => {
        const txt = raw.toString();
        if (txt.includes('session.begin') || txt.includes('data') || txt.includes('transcript')) {
          handshakeOk = true;
          clearTimeout(timeout);
          try {
            ws.close(1000, 'Diagnostic handshake complete');
          } catch {
            // ignore
          }
          finish({
            providerId: 'speech_realtime',
            state: 'last_test_passed',
            statusLabel: 'Last handshake test passed',
            stateless: false,
            lastTestedAt: new Date().toISOString(),
            latencyMs: Date.now() - startedAt,
            model,
            sampleExecuted: Boolean(req.runSample),
            paidApiCallDisclosed: Boolean(req.runSample),
            message: req.runSample
              ? `Realtime WebSocket handshake succeeded (${model}, auto+codemix), transmitted controlled 300ms sample frame, and closed cleanly (code 1000).`
              : `Realtime WebSocket handshake succeeded (${model}, auto+codemix) and closed cleanly (code 1000).`,
            remediation: 'Ready for live microphone streaming in Voice Bridge and Civic Help.',
          });
        } else if (txt.includes('error')) {
          clearTimeout(timeout);
          const safe = this.sanitize(txt);
          const cls = classifyFailureState(safe);
          try {
            ws.close(1000, 'Closing after error');
          } catch {
            // ignore
          }
          finish({
            providerId: 'speech_realtime',
            state: cls.state,
            statusLabel: cls.statusLabel,
            stateless: false,
            lastTestedAt: new Date().toISOString(),
            latencyMs: Date.now() - startedAt,
            model,
            message: `Upstream realtime error: ${safe}`,
            remediation: cls.remediation,
          });
        }
      });

      ws.on('unexpected-response', (_httpReq, httpRes) => {
        clearTimeout(timeout);
        const statusCode = httpRes.statusCode ?? 500;
        const msg = `Sarvam Realtime WebSocket rejected handshake with HTTP ${statusCode}.`;
        const cls = classifyFailureState(`HTTP ${statusCode}`);
        finish({
          providerId: 'speech_realtime',
          state: cls.state,
          statusLabel: cls.statusLabel,
          stateless: false,
          lastTestedAt: new Date().toISOString(),
          latencyMs: Date.now() - startedAt,
          model,
          message: msg,
          remediation: cls.remediation,
        });
      });

      ws.on('error', (err) => {
        if (handshakeOk) return;
        clearTimeout(timeout);
        const safe = this.sanitize(err.message);
        const cls = classifyFailureState(safe);
        finish({
          providerId: 'speech_realtime',
          state: cls.state,
          statusLabel: cls.statusLabel,
          stateless: false,
          lastTestedAt: new Date().toISOString(),
          latencyMs: Date.now() - startedAt,
          model,
          message: `Realtime WebSocket error: ${safe}`,
          remediation: cls.remediation,
        });
      });

      ws.on('close', (code) => {
        if (handshakeOk || settled) return;
        clearTimeout(timeout);
        finish({
          providerId: 'speech_realtime',
          state: 'upstream_unavailable',
          statusLabel: `Closed (${code})`,
          stateless: false,
          lastTestedAt: new Date().toISOString(),
          latencyMs: Date.now() - startedAt,
          model,
          message: `WebSocket closed unexpectedly before session.begin (code ${code}).`,
          remediation: 'Verify SARVAM_API_KEY permissions and retry WebSocket handshake.',
        });
      });
    });
  }

  private async probeRestAndBatchStt(
    req: DiagnosticProbeRequest,
    apiKey: string
  ): Promise<ProviderDiagnosticProbeResult> {
    const startedAt = Date.now();
    const model = this.deps.config.sarvamSttModel || 'saaras:v4';
    const fetchFn = this.deps.fetchFn ?? fetch;

    if (req.runSample && this.deps.speechProvider) {
      const wav = createSilentWavBuffer(450, 16000);
      const res = await this.deps.speechProvider.transcribeAudio({
        audioBuffer: wav,
        mimeType: 'audio/wav',
        languageCode: 'en-IN',
        mode: 'transcribe',
        durationSec: 0.5,
      });
      const latencyMs = Date.now() - startedAt;
      // Note: empty/no intelligible speech on a silent test WAV STILL proves upstream auth & endpoint responded!
      if (res.success || res.incomplete) {
        return {
          providerId: 'speech_rest_batch',
          state: 'last_test_passed',
          statusLabel: 'Last connection test passed',
          stateless: true,
          lastTestedAt: new Date().toISOString(),
          latencyMs,
          model,
          sampleExecuted: true,
          paidApiCallDisclosed: true,
          sampleOutput: res.transcript || '(Silent 0.5s WAV acknowledged cleanly by Saaras v4 REST)',
          message: `Stateless REST STT responded in ${latencyMs}ms using ${model}. Batch STT (>=30s) uses /api/speech/batch.`,
          remediation: 'REST fallback (<=30s) and Batch routing (>30s) are ready.',
        };
      }
      const cls = classifyFailureState(res.error ?? '');
      return {
        providerId: 'speech_rest_batch',
        state: cls.state,
        statusLabel: cls.statusLabel,
        stateless: true,
        lastTestedAt: new Date().toISOString(),
        latencyMs,
        model,
        sampleExecuted: true,
        paidApiCallDisclosed: true,
        message: this.sanitize(res.error ?? 'REST STT sample check failed.'),
        remediation: cls.remediation,
      };
    }

    // Lightweight batch-job init auth check without uploading/billable transcription
    try {
      const response = await fetchFn('https://api.sarvam.ai/speech-to-text/job/v1', {
        method: 'POST',
        headers: {
          'api-subscription-key': apiKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          job_parameters: {
            model,
            mode: 'codemix',
            language_code: 'unknown',
          },
        }),
      });
      const body = (await response.json().catch(() => ({}))) as { job_id?: string; message?: string };
      const latencyMs = Date.now() - startedAt;

      if (response.ok && body.job_id) {
        return {
          providerId: 'speech_rest_batch',
          state: 'last_test_passed',
          statusLabel: 'Last connection test passed',
          stateless: true,
          lastTestedAt: new Date().toISOString(),
          latencyMs,
          model,
          sampleExecuted: false,
          paidApiCallDisclosed: false,
          message: `Stateless Batch STT auth & endpoint verified (${model}, codemix). Note: REST/Batch endpoints are stateless and do not hold persistent connections.`,
          remediation: 'Short clips <=30s route to REST; >30s recordings route to Batch automatically.',
        };
      }

      const cls = classifyFailureState(`HTTP ${response.status} ${body.message ?? ''}`);
      return {
        providerId: 'speech_rest_batch',
        state: cls.state,
        statusLabel: cls.statusLabel,
        stateless: true,
        lastTestedAt: new Date().toISOString(),
        latencyMs,
        model,
        message: this.sanitize(`Upstream returned HTTP ${response.status}${body.message ? `: ${body.message}` : ''}.`),
        remediation: cls.remediation,
      };
    } catch (err) {
      const msg = this.sanitize(err instanceof Error ? err.message : 'Network error');
      const cls = classifyFailureState(msg);
      return {
        providerId: 'speech_rest_batch',
        state: cls.state,
        statusLabel: cls.statusLabel,
        stateless: true,
        lastTestedAt: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
        model,
        message: `Unable to reach Sarvam STT endpoints: ${msg}`,
        remediation: cls.remediation,
      };
    }
  }

  private async probeTranslation(
    req: DiagnosticProbeRequest,
    _apiKey: string
  ): Promise<ProviderDiagnosticProbeResult> {
    const startedAt = Date.now();
    const model = this.deps.config.sarvamTranslateModel || 'mayura:v1';
    const provider = this.deps.translationProvider;

    if (!provider) {
      return {
        providerId: 'translation',
        state: 'last_test_failed',
        statusLabel: 'Provider unavailable',
        stateless: true,
        lastTestedAt: new Date().toISOString(),
        model,
        message: 'Translation provider instance not wired on backend.',
        remediation: 'Restart backend server and retry.',
      };
    }

    const res = await provider.translate('Hello', 'en-IN', 'hi-IN');
    const latencyMs = Date.now() - startedAt;

    if (res.translated && !res.error) {
      return {
        providerId: 'translation',
        state: 'last_test_passed',
        statusLabel: 'Last connection test passed',
        stateless: true,
        lastTestedAt: new Date().toISOString(),
        latencyMs,
        model,
        sampleExecuted: Boolean(req.runSample),
        paidApiCallDisclosed: true,
        sampleOutput: `"Hello" → "${res.translatedText}"`,
        message: `Stateless Sarvam ${model} endpoint responded cleanly in ${latencyMs}ms ("Hello" → "${res.translatedText}").`,
        remediation: 'Ready for multilingual translation across Bridge and Civic Help.',
      };
    }

    const cls = classifyFailureState(res.error ?? 'Translation probe failed');
    return {
      providerId: 'translation',
      state: cls.state,
      statusLabel: cls.statusLabel,
      stateless: true,
      lastTestedAt: new Date().toISOString(),
      latencyMs,
      model,
      sampleExecuted: Boolean(req.runSample),
      paidApiCallDisclosed: true,
      message: this.sanitize(res.error ?? 'Translation API probe failed.'),
      remediation: cls.remediation,
    };
  }

  private async probeTts(
    req: DiagnosticProbeRequest
  ): Promise<ProviderDiagnosticProbeResult & { audioBase64?: string; mimeType?: string }> {
    const startedAt = Date.now();
    const voiceProvider = this.deps.voiceProvider;
    const targetLang = req.languageCode ?? 'hi-IN';

    if (!voiceProvider) {
      return {
        providerId: 'tts',
        state: 'last_test_failed',
        statusLabel: 'Provider unavailable',
        stateless: true,
        lastTestedAt: new Date().toISOString(),
        message: 'Unified voice provider not wired on backend.',
        remediation: 'Restart backend server and retry.',
      };
    }

    const samples: Record<string, string> = {
      'hi-IN': 'नमस्ते, बोलोसेतु तैयार है।',
      'te-IN': 'నమస్కారం, బోలోసేతు సిద్ధంగా ఉంది.',
      'gu-IN': 'નમસ્તે, બોલોસેતુ તૈયાર છે.',
      'en-IN': 'BoloSetu voice test ready.',
    };
    const bcpKey =
      targetLang.startsWith('te')
        ? 'te-IN'
        : targetLang.startsWith('gu')
          ? 'gu-IN'
          : targetLang.startsWith('en')
            ? 'en-IN'
            : 'hi-IN';

    const res = await voiceProvider.synthesize({
      text: samples[bcpKey],
      targetLanguage: bcpKey,
      voiceProfile: req.voiceProfile ?? 'reference_v3',
      speaker: req.speaker,
      pace: req.pace ?? 0.92,
    });
    const latencyMs = Date.now() - startedAt;

    if (res.success && res.audioBase64) {
      return {
        providerId: 'tts',
        state: 'last_test_passed',
        statusLabel: 'Last connection test passed',
        stateless: true,
        lastTestedAt: new Date().toISOString(),
        latencyMs,
        model: res.model,
        sampleExecuted: true,
        paidApiCallDisclosed: true,
        sampleOutput: `${res.languageCode} · ${res.model} (${res.speaker} @ ${res.pace ?? 0.92}x)`,
        message: `Last connection test passed (${res.languageCode}, ${res.model}, speaker ${res.speaker}) in ${latencyMs}ms. Stateless HTTP API.`,
        remediation: 'Audio generated cleanly and ready for playback.',
        audioBase64: res.audioBase64,
        mimeType: res.mimeType ?? 'audio/wav',
      };
    }

    const cls = classifyFailureState(res.error ?? 'TTS probe failed');
    return {
      providerId: 'tts',
      state: cls.state,
      statusLabel: cls.statusLabel,
      stateless: true,
      lastTestedAt: new Date().toISOString(),
      latencyMs,
      model: res.model,
      sampleExecuted: true,
      paidApiCallDisclosed: true,
      message: this.sanitize(res.error ?? 'TTS check failed.'),
      remediation: cls.remediation,
    };
  }

  private async probeOrchestrator(
    req: DiagnosticProbeRequest
  ): Promise<ProviderDiagnosticProbeResult> {
    const startedAt = Date.now();
    const model = this.deps.config.sarvamChatModel || 'sarvam-105b-conversations';
    const chat = this.deps.chatProvider;

    if (!chat) {
      return {
        providerId: 'orchestrator',
        state: 'last_test_failed',
        statusLabel: 'Provider unavailable',
        stateless: true,
        lastTestedAt: new Date().toISOString(),
        model,
        message: 'Chat orchestrator provider not wired on backend.',
        remediation: 'Restart backend server and retry.',
      };
    }

    const res = await chat.classifyAndRespond({
      utterance: req.runSample ? 'Hello, please confirm routing check.' : 'Hello, ping check.',
      sourceLanguage: 'en-IN',
      targetLanguage: 'hi-IN',
      timeoutMs: 12000,
    });
    const latencyMs = Date.now() - startedAt;

    if (res.success) {
      return {
        providerId: 'orchestrator',
        state: 'last_test_passed',
        statusLabel: 'Last connection test passed',
        stateless: true,
        lastTestedAt: new Date().toISOString(),
        latencyMs,
        model: res.model,
        sampleExecuted: Boolean(req.runSample),
        paidApiCallDisclosed: true,
        sampleOutput:
          res.toolCalls[0]?.name
            ? `Tool: ${res.toolCalls[0].name}`
            : res.content || 'Responded cleanly',
        message: `Stateless ${res.model} orchestrator endpoint responded in ${latencyMs}ms.`,
        remediation: 'Ready when Auto-route Civic Help is intentionally enabled.',
      };
    }

    const cls = classifyFailureState(res.error ?? 'Orchestrator probe failed');
    return {
      providerId: 'orchestrator',
      state: cls.state,
      statusLabel: cls.statusLabel,
      stateless: true,
      lastTestedAt: new Date().toISOString(),
      latencyMs,
      model: res.model,
      sampleExecuted: Boolean(req.runSample),
      paidApiCallDisclosed: true,
      message: this.sanitize(res.error ?? 'Orchestrator probe failed.'),
      remediation: cls.remediation,
    };
  }
}
