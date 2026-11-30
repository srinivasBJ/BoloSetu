import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveCivicAuthority } from '../../shared/authorityResolver.js';
import { getLanguageConfig, normalizeLanguageCode } from '../../shared/languages.js';
import type {
  GpsCoordinates,
  RoadOwnership,
  VoiceAgentEnvelope,
  VoiceProfileId,
} from '../../shared/types.js';
import { CivicComplaintAgent } from './agents/civicComplaintAgent.js';
import {
  buildPublicConfig,
  getSarvamChatStatus,
  getSarvamSpeechStatus,
  getSarvamStatus,
  getSarvamTtsStatus,
  loadServerConfig,
  type ServerConfig,
} from './config.js';
import { ProviderDiagnosticsRunner } from './providers/providerDiagnosticsRunner.js';
import { SarvamBatchSpeechProvider } from './providers/sarvamBatchSpeechProvider.js';
import { SarvamChatProvider } from './providers/sarvamChatProvider.js';
import { SarvamSpeechProvider } from './providers/sarvamSpeechProvider.js';
import { SarvamTranslationProvider } from './providers/sarvamTranslationProvider.js';
import { SarvamTtsProvider } from './providers/sarvamTtsProvider.js';
import { UnifiedVoiceProvider } from './providers/voiceProvider.js';
import { ConversationOrchestrator } from './services/conversationOrchestrator.js';
import { TranslationService } from './services/translationService.js';
import { createRateLimiter } from './middleware/rateLimiter.js';

const MAX_REST_AUDIO_BYTES = 15 * 1024 * 1024;
const MAX_BATCH_AUDIO_BYTES = 25 * 1024 * 1024;
const BATCH_JOB_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

function isAllowedAudioMime(mimeType: string): boolean {
  const base = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  return base.startsWith('audio/') || base === 'video/webm';
}

export interface AppDependencies {
  config?: ServerConfig;
  translationService?: TranslationService;
  speechProvider?: SarvamSpeechProvider;
  batchSpeechProvider?: SarvamBatchSpeechProvider;
  ttsProvider?: SarvamTtsProvider;
  diagnosticsRunner?: ProviderDiagnosticsRunner;
  civicAgent?: CivicComplaintAgent;
  orchestrator?: ConversationOrchestrator;
  staticDir?: string;
  disableRateLimit?: boolean;
}

function resolveDefaultStaticDir(): string {
  const currentFile = fileURLToPath(import.meta.url);
  const currentDir = path.dirname(currentFile);
  const candidates = [
    path.resolve(currentDir, '../../client/dist'),
    path.resolve(currentDir, '../../../../client/dist'),
    path.resolve(process.cwd(), 'client/dist'),
  ];
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) ?? candidates[2];
}

export function createApp(deps: AppDependencies = {}): Express {
  const config = deps.config ?? loadServerConfig();
  const translationService = deps.translationService ?? new TranslationService(config);
  const speechProvider =
    deps.speechProvider ??
    new SarvamSpeechProvider({
      apiKey: config.sarvamApiKey,
      model: config.sarvamSttModel,
    });
  const batchSpeechProvider =
    deps.batchSpeechProvider ??
    new SarvamBatchSpeechProvider({
      apiKey: config.sarvamApiKey,
      model: config.sarvamSttModel,
    });
  const ttsProvider =
    deps.ttsProvider ??
    new SarvamTtsProvider({
      apiKey: config.sarvamApiKey,
      model: config.sarvamTtsModel,
    });
  const voiceProvider = new UnifiedVoiceProvider(ttsProvider);
  const diagnosticsRunner =
    deps.diagnosticsRunner ??
    new ProviderDiagnosticsRunner({
      config,
      translationProvider: new SarvamTranslationProvider({
        apiKey: config.sarvamApiKey,
        model: config.sarvamTranslateModel,
      }),
      speechProvider,
      voiceProvider,
      chatProvider: new SarvamChatProvider({
        apiKey: config.sarvamApiKey,
        model: config.sarvamChatModel,
      }),
    });
  const civicAgent = deps.civicAgent ?? new CivicComplaintAgent();
  const orchestrator =
    deps.orchestrator ??
    new ConversationOrchestrator({
      config,
      translationService,
      civicAgent,
    });
  const staticDir = deps.staticDir ?? resolveDefaultStaticDir();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'microphone=(self), geolocation=(self), camera=()');
    next();
  });

  const passthroughMiddleware = (_req: Request, _res: Response, next: NextFunction) => next();
  const limit = (maxRequests: number, windowMs: number, name: string) =>
    deps.disableRateLimit
      ? passthroughMiddleware
      : createRateLimiter({ maxRequests, windowMs, name });

  const speechRestLimiter = limit(45, 60_000, 'speech transcription');
  const speechBatchPostLimiter = limit(30, 60_000, 'batch speech upload');
  const speechBatchPollLimiter = limit(120, 60_000, 'batch speech status');
  const diagnosticsLimiter = limit(45, 60_000, 'provider diagnostics');
  const diagnosticsSampleLimiter = limit(15, 60_000, 'live sample diagnostics');
  const ttsLimiter = limit(60, 60_000, 'text-to-speech');
  const translateLimiter = limit(90, 60_000, 'translation');
  const orchestrateLimiter = limit(60, 60_000, 'orchestration');

  const largeAudioJsonParser = express.json({ limit: '35mb' });
  app.use('/api/speech/transcribe', largeAudioJsonParser);
  app.use('/api/speech/batch', (req: Request, res: Response, next: NextFunction) =>
    req.method === 'POST' ? largeAudioJsonParser(req, res, next) : next()
  );
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const publicConfig = buildPublicConfig(config);
    res.json({
      status: 'ok',
      app: 'BoloSetu',
      tagline: publicConfig.tagline,
      version: config.version,
      timestamp: new Date().toISOString(),
      providers: {
        local_demo_translation: publicConfig.providers.localDemo,
        sarvam_translation: getSarvamStatus(config),
        sarvam_speech: getSarvamSpeechStatus(config),
        sarvam_tts: getSarvamTtsStatus(config),
        sarvam_chat: getSarvamChatStatus(config),
        civic_complaint_agent: {
          id: civicAgent.id,
          configured: true,
          mode: 'deterministic_rule_based',
          simulated: true,
        },
      },
      availability: {
        api: true,
        localTranslation: true,
        cloudTranslation: Boolean(config.sarvamApiKey),
        cloudSpeech: Boolean(config.sarvamApiKey),
        realtimeSpeech: Boolean(config.sarvamApiKey),
        cloudTts: Boolean(config.sarvamApiKey),
        cloudReasoning: Boolean(config.sarvamApiKey),
        civicAgent: true,
      },
    });
  });

  app.get('/api/config', (_req: Request, res: Response) => {
    res.json(buildPublicConfig(config));
  });

  app.post('/api/speech/transcribe', speechRestLimiter, async (req: Request, res: Response) => {
    try {
      const { audioBase64, mimeType, languageCode, mode, allowCloud, durationSec } = req.body ?? {};
      if (allowCloud !== true) {
        res.status(403).json({
          success: false,
          error: 'Cloud speech recognition requires explicit user permission.',
        });
        return;
      }
      if (typeof audioBase64 !== 'string' || !audioBase64.trim()) {
        res.status(400).json({
          success: false,
          error: 'Field "audioBase64" must be a non-empty base64 string.',
        });
        return;
      }
      const cleanMime = typeof mimeType === 'string' && mimeType.trim() ? mimeType : 'audio/webm';
      if (!isAllowedAudioMime(cleanMime)) {
        res.status(400).json({
          success: false,
          error: `Unsupported audio MIME type "${cleanMime}".`,
        });
        return;
      }

      const audioBuffer = Buffer.from(audioBase64, 'base64');
      if (audioBuffer.byteLength === 0) {
        res.status(400).json({
          success: false,
          error: 'Decoded audio buffer is empty (0 bytes).',
        });
        return;
      }
      if (audioBuffer.byteLength > MAX_REST_AUDIO_BYTES) {
        res.status(413).json({
          success: false,
          error: 'Audio payload exceeds 15 MB limit for REST speech transcription.',
        });
        return;
      }

      if (mode === 'translate') {
        res.status(400).json({
          success: false,
          error: 'Speech-to-English translation mode is disabled; use "transcribe" or "codemix".',
        });
        return;
      }

      const result = await speechProvider.transcribeAudio({
        audioBuffer,
        mimeType: cleanMime,
        languageCode: typeof languageCode === 'string' ? languageCode : 'auto',
        mode: mode === 'codemix' ? 'codemix' : 'transcribe',
        durationSec: typeof durationSec === 'number' && durationSec >= 0 ? durationSec : undefined,
      });

      if (result.errorCode === 'DURATION_EXCEEDS_REST_LIMIT') {
        res.status(400).json(result);
        return;
      }

      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected speech transcription error';
      res.status(500).json({ success: false, error: message });
    }
  });

  app.post('/api/speech/batch', speechBatchPostLimiter, async (req: Request, res: Response) => {
    try {
      const { audioBase64, mimeType, languageCode, mode, allowCloud, clientRequestId, waitMs } =
        req.body ?? {};
      if (allowCloud !== true) {
        res.status(403).json({
          success: false,
          error: 'Cloud batch speech recognition requires explicit user permission.',
        });
        return;
      }
      if (typeof audioBase64 !== 'string' || !audioBase64.trim()) {
        res.status(400).json({
          success: false,
          error: 'Field "audioBase64" must be a non-empty base64 string.',
        });
        return;
      }
      const cleanMime = typeof mimeType === 'string' && mimeType.trim() ? mimeType : 'audio/webm';
      if (!isAllowedAudioMime(cleanMime)) {
        res.status(400).json({
          success: false,
          error: `Unsupported audio MIME type "${cleanMime}".`,
        });
        return;
      }
      const audioBuffer = Buffer.from(audioBase64, 'base64');
      if (audioBuffer.byteLength === 0) {
        res.status(400).json({
          success: false,
          error: 'Decoded audio buffer is empty (0 bytes).',
        });
        return;
      }
      if (audioBuffer.byteLength > MAX_BATCH_AUDIO_BYTES) {
        res.status(413).json({
          success: false,
          error: 'Audio payload exceeds 25 MB limit for Batch speech transcription.',
        });
        return;
      }
      if (mode === 'translate') {
        res.status(400).json({
          success: false,
          error: 'Speech-to-English translation mode is disabled; use "transcribe" or "codemix".',
        });
        return;
      }

      const result = await batchSpeechProvider.submitBatchJob({
        audioBuffer,
        mimeType: cleanMime,
        languageCode: typeof languageCode === 'string' ? languageCode : 'auto',
        mode: mode === 'codemix' ? 'codemix' : 'transcribe',
        clientRequestId:
          typeof clientRequestId === 'string' && clientRequestId.length <= 128
            ? clientRequestId
            : undefined,
        waitMs: typeof waitMs === 'number' ? Math.min(20000, Math.max(0, waitMs)) : 9000,
      });

      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected batch STT error';
      res.status(500).json({ success: false, error: message });
    }
  });

  app.get('/api/speech/batch/:jobId', speechBatchPollLimiter, async (req: Request, res: Response) => {
    try {
      if (req.query.allowCloud !== 'true') {
        res.status(403).json({
          success: false,
          error: 'Cloud batch status lookup requires explicit user permission (allowCloud=true).',
        });
        return;
      }
      const jobId = String(req.params.jobId ?? '').trim();
      if (!jobId || !BATCH_JOB_ID_PATTERN.test(jobId)) {
        res.status(400).json({ success: false, error: 'Invalid or missing batch jobId.' });
        return;
      }
      const result = await batchSpeechProvider.getJobStatus(jobId);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected batch status error';
      res.status(500).json({ success: false, error: message });
    }
  });

  app.post(
    '/api/diagnostics/probe',
    diagnosticsLimiter,
    (req: Request, res: Response, next: NextFunction) => {
      if (req.body?.runSample === true) {
        diagnosticsSampleLimiter(req, res, next);
        return;
      }
      next();
    },
    async (req: Request, res: Response) => {
    try {
      const { provider, allowCloud, runSample, languageCode, voiceProfile, speaker, pace } =
        req.body ?? {};
      const validProviders = new Set([
        'speech_realtime',
        'speech_rest_batch',
        'translation',
        'tts',
        'orchestrator',
      ]);
      if (typeof provider !== 'string' || !validProviders.has(provider)) {
        res.status(400).json({
          error:
            'Field "provider" must be one of: speech_realtime, speech_rest_batch, translation, tts, orchestrator.',
        });
        return;
      }

      const result = await diagnosticsRunner.runProbe({
        provider: provider as
          | 'speech_realtime'
          | 'speech_rest_batch'
          | 'translation'
          | 'tts'
          | 'orchestrator',
        allowCloud: typeof allowCloud === 'boolean' ? allowCloud : undefined,
        runSample: runSample === true,
        languageCode: typeof languageCode === 'string' ? languageCode : undefined,
        voiceProfile:
          voiceProfile === 'reference_v3' || voiceProfile === 'sarvam_v4_flash'
            ? voiceProfile
            : undefined,
        speaker: typeof speaker === 'string' ? speaker : undefined,
        pace: typeof pace === 'number' ? pace : undefined,
      });

      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Diagnostic probe failed';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/tts/speak', ttsLimiter, async (req: Request, res: Response) => {
    try {
      const { text, targetLanguage, speaker, pace, model, voiceProfile, allowCloud } =
        req.body ?? {};
      if (allowCloud !== true) {
        res.status(403).json({
          success: false,
          error: 'Cloud text-to-speech requires explicit user permission.',
        });
        return;
      }
      if (typeof text !== 'string' || !text.trim()) {
        res.status(400).json({
          success: false,
          error: 'Field "text" must be a non-empty string.',
        });
        return;
      }
      if (text.trim().length > 2500) {
        res.status(400).json({
          success: false,
          error: 'Field "text" exceeds maximum length of 2500 characters.',
        });
        return;
      }
      if (typeof targetLanguage !== 'string' || !getLanguageConfig(targetLanguage)) {
        res.status(400).json({
          success: false,
          error: `Unsupported targetLanguage "${String(targetLanguage ?? '')}".`,
        });
        return;
      }

      const validProfile: VoiceProfileId | undefined =
        voiceProfile === 'reference_v3' || voiceProfile === 'sarvam_v4_flash'
          ? voiceProfile
          : undefined;
      const validModel: 'bulbul:v3' | 'bulbul:v4-flash' | undefined =
        model === 'bulbul:v3' || model === 'bulbul:v4-flash' ? model : undefined;

      const result = await voiceProvider.synthesize({
        text,
        targetLanguage,
        voiceProfile: validProfile,
        model: validModel,
        speaker: typeof speaker === 'string' ? speaker : undefined,
        pace: typeof pace === 'number' ? pace : undefined,
      });

      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected TTS synthesis error';
      res.status(500).json({ success: false, error: message });
    }
  });

  app.post('/api/translate', translateLimiter, async (req: Request, res: Response) => {
    try {
      const { text, sourceLanguage, targetLanguage, allowCloud, preferredProvider } = req.body ?? {};
      if (typeof text !== 'string' || !text.trim()) {
        res.status(400).json({
          error: 'Field "text" must be a non-empty string.',
        });
        return;
      }
      if (text.length > 2000) {
        res.status(400).json({
          error: 'Field "text" exceeds maximum length of 2000 characters.',
        });
        return;
      }
      if (typeof targetLanguage !== 'string' || !targetLanguage.trim()) {
        res.status(400).json({
          error: 'Field "targetLanguage" is required.',
        });
        return;
      }
      if (!getLanguageConfig(targetLanguage)) {
        res.status(400).json({
          error: `Unsupported targetLanguage "${targetLanguage}".`,
        });
        return;
      }
      const cleanSource =
        typeof sourceLanguage === 'string' && sourceLanguage.trim() ? sourceLanguage : 'auto';
      if (
        cleanSource.toLowerCase() !== 'auto' &&
        normalizeLanguageCode(cleanSource) === normalizeLanguageCode(targetLanguage)
      ) {
        res.status(400).json({
          error: 'Source and target languages cannot be identical.',
        });
        return;
      }

      const result = await translationService.translate({
        text,
        sourceLanguage: cleanSource,
        targetLanguage,
        allowCloud: allowCloud === true,
        preferredProvider:
          preferredProvider === 'local_demo' || preferredProvider === 'sarvam'
            ? preferredProvider
            : 'auto',
      });

      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected translation error';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/agent/complaint', async (req: Request, res: Response) => {
    try {
      const {
        transcript,
        language,
        location,
        landmark,
        street,
        area,
        ward,
        city,
        taluka,
        pincode,
        gps,
        roadOwnership,
        translatedDescription,
      } = req.body ?? {};
      if (typeof transcript !== 'string' || !transcript.trim()) {
        res.status(400).json({
          error: 'Field "transcript" must be a non-empty string.',
        });
        return;
      }
      if (transcript.length > 15_000) {
        res.status(400).json({
          error: 'Field "transcript" exceeds maximum length of 15000 characters.',
        });
        return;
      }

      const analysis = await civicAgent.analyzeComplaint({
        transcript,
        language: typeof language === 'string' ? language : undefined,
        location: typeof location === 'string' ? location : undefined,
        landmark: typeof landmark === 'string' ? landmark : undefined,
        street: typeof street === 'string' ? street : undefined,
        area: typeof area === 'string' ? area : undefined,
        ward: typeof ward === 'string' ? ward : undefined,
        city: typeof city === 'string' ? city : undefined,
        taluka: typeof taluka === 'string' ? taluka : undefined,
        pincode: typeof pincode === 'string' ? pincode : undefined,
        gps:
          gps && typeof gps.latitude === 'number' && typeof gps.longitude === 'number'
            ? (gps as GpsCoordinates)
            : undefined,
        roadOwnership: typeof roadOwnership === 'string' ? (roadOwnership as RoadOwnership) : undefined,
        translatedDescription:
          typeof translatedDescription === 'string' ? translatedDescription : undefined,
      });

      res.json(analysis);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected complaint agent error';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/civic/resolve-authority', (req: Request, res: Response) => {
    try {
      const body = req.body ?? {};
      const gps =
        body.gps &&
        typeof body.gps.latitude === 'number' &&
        typeof body.gps.longitude === 'number'
          ? (body.gps as GpsCoordinates)
          : undefined;
      const resolution = resolveCivicAuthority({
        description: typeof body.description === 'string' ? body.description : undefined,
        street: typeof body.street === 'string' ? body.street : undefined,
        landmark: typeof body.landmark === 'string' ? body.landmark : undefined,
        area: typeof body.area === 'string' ? body.area : undefined,
        ward: typeof body.ward === 'string' ? body.ward : undefined,
        city: typeof body.city === 'string' ? body.city : undefined,
        taluka: typeof body.taluka === 'string' ? body.taluka : undefined,
        pincode: typeof body.pincode === 'string' ? body.pincode : undefined,
        gps,
        roadOwnership: typeof body.roadOwnership === 'string' ? (body.roadOwnership as RoadOwnership) : undefined,
        category: typeof body.category === 'string' ? body.category : undefined,
        manualSelectedAuthorityId:
          typeof body.manualSelectedAuthorityId === 'string'
            ? body.manualSelectedAuthorityId
            : undefined,
      });
      res.json({ resolution });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Authority resolution failed';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/agent/envelope', async (req: Request, res: Response) => {
    try {
      const body = req.body as Partial<VoiceAgentEnvelope> | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'Invalid VoiceAgentEnvelope payload.' });
        return;
      }
      const queryText =
        typeof body.payload?.query === 'string'
          ? body.payload.query
          : typeof body.payload?.transcript === 'string'
            ? body.payload.transcript
            : '';

      const envelope: VoiceAgentEnvelope = {
        request_id:
          typeof body.request_id === 'string' && body.request_id.trim()
            ? body.request_id
            : `REQ-${Date.now()}`,
        sender: 'human_voice_interface',
        recipient: 'civic_service_agent',
        intent: body.intent ?? civicAgent.detectIntent(queryText),
        language: typeof body.language === 'string' && body.language.trim() ? body.language : 'en',
        payload: body.payload && typeof body.payload === 'object' ? body.payload : {},
        requires_confirmation: body.requires_confirmation ?? true,
      };

      const response = await civicAgent.processEnvelope(envelope);
      res.json(response);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected agent envelope error';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/orchestrate', orchestrateLimiter, async (req: Request, res: Response) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      const text = typeof body?.text === 'string' ? body.text.trim() : '';
      const targetLanguage =
        typeof body?.targetLanguage === 'string' ? body.targetLanguage.trim() : '';
      const sourceLanguage =
        typeof body?.sourceLanguage === 'string' && body.sourceLanguage.trim()
          ? body.sourceLanguage.trim()
          : 'auto';

      if (!text) {
        res.status(400).json({ error: 'Field "text" must be a non-empty string.' });
        return;
      }
      if (text.length > 2000) {
        res.status(400).json({ error: 'Field "text" exceeds maximum length of 2000 characters.' });
        return;
      }
      if (!targetLanguage) {
        res.status(400).json({ error: 'Field "targetLanguage" must be a non-empty string.' });
        return;
      }

      const rawMode = body?.mode;
      const mode =
        rawMode === 'interpreter' || rawMode === 'civic_help' || rawMode === 'auto'
          ? rawMode
          : 'auto';

      const result = await orchestrator.orchestrate({
        text,
        sourceLanguage,
        targetLanguage,
        mode,
        allowCloudTranslation: body?.allowCloudTranslation === true,
        allowCloudReasoning: body?.allowCloudReasoning === true,
        localComplaints: Array.isArray(body?.localComplaints)
          ? (body.localComplaints.slice(0, 25) as never[])
          : undefined,
      });

      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected orchestrator error';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/sync/batch', (req: Request, res: Response) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : null;
    if (!items) {
      res.status(400).json({ error: 'Field "items" must be an array.' });
      return;
    }
    if (items.length > 100) {
      res.status(400).json({ error: 'Field "items" exceeds maximum batch size of 100.' });
      return;
    }

    const results = items.map(
      (item: { id?: string; kind?: string; payload?: Record<string, unknown> }) => {
        if (!item || typeof item !== 'object' || !item.id) {
          return {
            id: item?.id ?? 'unknown',
            ok: false,
            error: 'Malformed queue item: missing id.',
          };
        }
        if (item.kind === 'complaint_submission') {
          const desc = String(item.payload?.description ?? '').trim();
          if (!desc) {
            return {
              id: item.id,
              ok: false,
              error: 'Complaint description cannot be empty during sync.',
            };
          }
          return {
            id: item.id,
            ok: true,
            simulated: true,
            reference: `SIM-ACK-${item.id.slice(-6).toUpperCase()}`,
            syncedAt: new Date().toISOString(),
            note: 'Simulated prototype sync completed. Not transmitted to a real government portal.',
          };
        }

        return {
          id: item.id,
          ok: true,
          simulated: true,
          syncedAt: new Date().toISOString(),
          note: 'Record acknowledged in local prototype sync.',
        };
      }
    );

    res.json({
      processed: results.length,
      results,
      simulated: true,
    });
  });

  if (fs.existsSync(path.join(staticDir, 'index.html'))) {
    app.use(express.static(staticDir));
    app.get('*', (req: Request, res: Response, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/ws/')) {
        next();
        return;
      }
      res.sendFile(path.join(staticDir, 'index.html'));
    });
  } else {
    app.get('/', (_req: Request, res: Response) => {
      res.status(200).send(
        '<!doctype html><html><body><h1>BoloSetu API Running</h1><p>Build the frontend with <code>npm run build:client</code> or run Vite dev server.</p></body></html>'
      );
    });
  }

  app.use(
    (
      err: Error & { status?: number; type?: string },
      req: Request,
      res: Response,
      _next: NextFunction
    ) => {
      if (err.type === 'entity.parse.failed') {
        res.status(400).json({ error: 'Malformed JSON request body.' });
        return;
      }
      if (err.type === 'entity.too.large' || err.status === 413) {
        res.status(413).json({
          success: false,
          error: 'Request payload exceeds maximum allowed size.',
        });
        return;
      }
      if (req.path.startsWith('/api/')) {
        res.status(err.status ?? 500).json({ error: err.message || 'Internal server error' });
        return;
      }
      res.status(err.status ?? 500).send('Internal server error');
    }
  );

  return app;
}
