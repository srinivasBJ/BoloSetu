import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { buildPublicConfig, loadServerConfig } from '../src/config.js';
import { SarvamSpeechProvider } from '../src/providers/sarvamSpeechProvider.js';
import { SarvamTranslationProvider } from '../src/providers/sarvamTranslationProvider.js';
import { TranslationService } from '../src/services/translationService.js';
import { CivicComplaintAgent } from '../src/agents/civicComplaintAgent.js';

describe('Environment & Public Config', () => {
  it('loads defaults safely without API keys and never leaks secrets', () => {
    const cfg = loadServerConfig({});
    expect(cfg.port).toBe(3000);
    expect(cfg.sarvamApiKey).toBeNull();

    const secretCfg = loadServerConfig({ PORT: '4000', SARVAM_API_KEY: 'sk-super-secret-123' });
    expect(secretCfg.port).toBe(4000);
    expect(secretCfg.sarvamApiKey).toBe('sk-super-secret-123');

    const pub = buildPublicConfig(secretCfg);
    expect(pub.providers.sarvam.configured).toBe(true);
    expect(JSON.stringify(pub)).not.toContain('sk-super-secret-123');
  });
});

describe('API Endpoints & Error Handling', () => {
  it('GET /api/health returns service availability without secrets', async () => {
    const app = createApp({ config: loadServerConfig({}) });
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.app).toBe('BoloSetu');
    expect(res.body.availability.localTranslation).toBe(true);
    expect(res.body.availability.cloudTranslation).toBe(false);
    expect(res.body.availability.civicAgent).toBe(true);
  });

  it('GET /api/config returns public config only', async () => {
    const app = createApp({
      config: loadServerConfig({ SARVAM_API_KEY: 'secret-token-xyz' }),
    });
    const res = await request(app).get('/api/config');
    expect(res.status).toBe(200);
    expect(res.body.appName).toBe('BoloSetu');
    expect(res.body.languages.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(res.body)).not.toContain('secret-token-xyz');
  });

  it('POST /api/translate validates missing fields, unsupported languages, oversized input, and malformed JSON with HTTP 400', async () => {
    const app = createApp({ config: loadServerConfig({}) });
    const res1 = await request(app).post('/api/translate').send({ targetLanguage: 'hi' });
    expect(res1.status).toBe(400);

    const res2 = await request(app).post('/api/translate').send({ text: 'hello' });
    expect(res2.status).toBe(400);

    const res3 = await request(app).post('/api/translate').send({ text: 'hello', targetLanguage: 'xx' });
    expect(res3.status).toBe(400);

    const res4 = await request(app)
      .post('/api/translate')
      .send({ text: 'a'.repeat(2005), targetLanguage: 'hi' });
    expect(res4.status).toBe(400);

    const res5 = await request(app)
      .post('/api/translate')
      .set('Content-Type', 'application/json')
      .send('{"broken":');
    expect(res5.status).toBe(400);
    expect(res5.body.error).toContain('Malformed JSON');
  });

  it('POST /api/translate translates verified Telugu water complaint to Hindi locally', async () => {
    const app = createApp({ config: loadServerConfig({}) });
    const res = await request(app).post('/api/translate').send({
      text: 'మా వీధిలో నీటి పైపు లీక్ అవుతోంది.',
      sourceLanguage: 'te',
      targetLanguage: 'hi',
      allowCloud: false,
    });

    expect(res.status).toBe(200);
    expect(res.body.translated).toBe(true);
    expect(res.body.provider).toBe('local_demo');
    expect(res.body.translatedText).toBe('हमारी गली में पानी का पाइप लीक हो रहा है।');
  });

  it('POST /api/translate reports unsupported custom phrase honestly offline without fabrication', async () => {
    const app = createApp({ config: loadServerConfig({}) });
    const custom = 'Custom sentence with Ward 14 and phone 9876543210.';
    const res = await request(app).post('/api/translate').send({
      text: custom,
      sourceLanguage: 'en',
      targetLanguage: 'te',
      allowCloud: false,
    });

    expect(res.status).toBe(200);
    expect(res.body.translated).toBe(false);
    expect(res.body.translatedText).toBe(custom);
    expect(res.body.requiresConfirmation).toBe(true);
    expect(res.body.error).toContain('Unsupported offline phrase');
  });
});

describe('Translation Provider Selection & Sarvam Fallback', () => {
  it('uses SarvamTranslationProvider when configured, permitted, and phrase is not in local demo', async () => {
    const mockFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        request_id: 'req-123',
        translated_text: 'వార్డు 12 లో వీధి దీపం పనిచేయడం లేదు',
        source_language_code: 'en-IN',
      }),
    })) as unknown as typeof fetch;

    const cfg = loadServerConfig({ SARVAM_API_KEY: 'test-sarvam-key' });
    const sarvam = new SarvamTranslationProvider({
      apiKey: cfg.sarvamApiKey,
      fetchFn: mockFetch,
    });
    const service = new TranslationService(cfg, { sarvamProvider: sarvam });

    const res = await service.translate({
      text: 'Streetlight in Ward 12 is broken',
      sourceLanguage: 'en',
      targetLanguage: 'te',
      allowCloud: true,
    });

    expect(res.translated).toBe(true);
    expect(res.provider).toBe('sarvam');
    expect(res.translatedText).toContain('12');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('preserves original text and reports failure if Sarvam API returns 403', async () => {
    const mockFetch = vi.fn(async () => ({
      ok: false,
      status: 403,
      json: async () => ({ error: { message: 'Invalid subscription key' } }),
    })) as unknown as typeof fetch;

    const cfg = loadServerConfig({ SARVAM_API_KEY: 'bad-key' });
    const sarvam = new SarvamTranslationProvider({
      apiKey: cfg.sarvamApiKey,
      fetchFn: mockFetch,
    });
    const service = new TranslationService(cfg, { sarvamProvider: sarvam });

    const original = 'Please send technician to Block C.';
    const res = await service.translate({
      text: original,
      sourceLanguage: 'en',
      targetLanguage: 'hi',
      allowCloud: true,
    });

    expect(res.translated).toBe(false);
    expect(res.translatedText).toBe(original);
    expect(res.fallbackUsed).toBe(true);
    expect(res.error).toContain('Invalid subscription key');
  });
});

describe('Civic Complaint Agent & Voice Envelope', () => {
  it('classifies civic complaint categories and detects missing location/landmark', async () => {
    const agent = new CivicComplaintAgent();
    const res = await agent.analyzeComplaint({
      transcript: 'మా వీధిలో నీటి పైపు లీక్ అవుతోంది.',
      language: 'te',
    });

    expect(res.complaint.category).toBe('water_leakage');
    expect(res.complaint.status).toBe('draft');
    expect(res.complaint.confirmed_by_user).toBe(false);
    expect(res.missing_fields).toContain('location');
    expect(res.missing_fields).toContain('landmark');
    expect(res.follow_up_questions.length).toBeGreaterThanOrEqual(2);
  });

  it('extracts location and landmark when present and resolves missing fields', async () => {
    const agent = new CivicComplaintAgent();
    const res = await agent.analyzeComplaint({
      transcript: 'Broken streetlight in Gandhi Nagar Ward 12 opposite High School',
      language: 'en',
    });

    expect(res.complaint.category).toBe('broken_streetlight');
    expect(res.complaint.location).toContain('Ward 12');
    expect(res.complaint.landmark.toLowerCase()).toContain('opposite');
    expect(res.missing_fields).toEqual([]);
  });

  it('POST /api/agent/envelope handles status query with simulated label', async () => {
    const app = createApp({ config: loadServerConfig({}) });
    const res = await request(app).post('/api/agent/envelope').send({
      request_id: 'REQ-TEST-1',
      sender: 'human_voice_interface',
      recipient: 'civic_service_agent',
      intent: 'check_complaint_status',
      language: 'en',
      payload: {
        query: 'Check the status of my water complaint',
      },
      requires_confirmation: true,
    });

    expect(res.status).toBe(200);
    expect(res.body.simulated).toBe(true);
    expect(res.body.status).toBe('ok');
    expect(res.body.localized_message).toContain('BS-SIM-1042');
  });

  it('POST /api/sync/batch validates items and returns per-item results', async () => {
    const app = createApp({ config: loadServerConfig({}) });
    const res = await request(app)
      .post('/api/sync/batch')
      .send({
        items: [
          {
            id: 'SYNC-1',
            kind: 'complaint_submission',
            payload: { description: 'Water pipe leak' },
          },
          {
            id: 'SYNC-2',
            kind: 'complaint_submission',
            payload: { description: '' },
          },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body.results[0].ok).toBe(true);
    expect(res.body.results[0].simulated).toBe(true);
    expect(res.body.results[1].ok).toBe(false);
  });
});

describe('Sarvam Saaras v4 Speech Recognition Endpoint & Provider', () => {
  it('POST /api/speech/transcribe enforces user consent and rejects empty audio', async () => {
    const app = createApp({ config: loadServerConfig({}) });

    const noConsent = await request(app).post('/api/speech/transcribe').send({
      audioBase64: Buffer.from('test-bytes').toString('base64'),
      allowCloud: false,
    });
    expect(noConsent.status).toBe(403);

    const emptyAudio = await request(app).post('/api/speech/transcribe').send({
      audioBase64: '',
      allowCloud: true,
    });
    expect(emptyAudio.status).toBe(400);
  });

  it('SarvamSpeechProvider rejects 0-byte audio, handles missing key, and transcribes mocked Saaras v4 audio', async () => {
    const noKeyProvider = new SarvamSpeechProvider({ apiKey: null });
    const zeroBytes = await noKeyProvider.transcribeAudio({
      audioBuffer: Buffer.alloc(0),
      mimeType: 'audio/webm',
    });
    expect(zeroBytes.success).toBe(false);
    expect(zeroBytes.error).toContain('0 bytes');

    const missingKeyRes = await noKeyProvider.transcribeAudio({
      audioBuffer: Buffer.from('fake-webm-audio'),
      mimeType: 'audio/webm',
    });
    expect(missingKeyRes.success).toBe(false);
    expect(missingKeyRes.error).toContain('SARVAM_API_KEY');

    const mockFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        request_id: 'stt-1',
        transcript: 'మా వీధిలో Ward 12 water pipe leak అవుతోంది.',
        language_code: 'te-IN',
        language_probability: 0.96,
      }),
    })) as unknown as typeof fetch;

    const speechProvider = new SarvamSpeechProvider({
      apiKey: 'test-key',
      fetchFn: mockFetch,
    });

    const app = createApp({
      config: loadServerConfig({ SARVAM_API_KEY: 'test-key' }),
      speechProvider,
    });

    const res = await request(app).post('/api/speech/transcribe').send({
      audioBase64: Buffer.from('valid-audio-chunk').toString('base64'),
      mimeType: 'audio/webm;codecs=opus',
      languageCode: 'auto',
      mode: 'codemix',
      allowCloud: true,
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.model).toBe('saaras:v4');
    expect(res.body.detectedLanguage).toBe('te');
    expect(res.body.transcript).toContain('Ward 12');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('POST /api/civic/resolve-authority disambiguates Waghodia, refuses PIN-only blind routing, and routes Waghodia Road to VMC', async () => {
    const app = createApp({ config: loadServerConfig({}) });

    const ambiguousRes = await request(app).post('/api/civic/resolve-authority').send({
      description: 'There is a dangerous pothole near Street 3, Waghodia, Vadodara.',
      street: 'Street 3',
      area: 'Waghodia',
      city: 'Vadodara',
      category: 'road_pothole',
    });
    expect(ambiguousRes.status).toBe(200);
    expect(ambiguousRes.body.resolution.confidence).toBe('ambiguous');
    expect(ambiguousRes.body.resolution.needsConfirmation).toBe(true);

    const vmcRes = await request(app).post('/api/civic/resolve-authority').send({
      street: 'Waghodia Road',
      area: 'Waghodia Road',
      city: 'Vadodara',
      pincode: '390019',
      category: 'road_pothole',
    });
    expect(vmcRes.status).toBe(200);
    expect(vmcRes.body.resolution.primaryAuthority?.id).toBe('vmc');
    expect(vmcRes.body.resolution.confidence).toBe('high');

    const pinOnlyRes = await request(app).post('/api/civic/resolve-authority').send({
      pincode: '390019',
      category: 'road_pothole',
    });
    expect(pinOnlyRes.status).toBe(200);
    expect(pinOnlyRes.body.resolution.primaryAuthority).toBeNull();
    expect(pinOnlyRes.body.resolution.confidence).toBe('unresolved');
    expect(pinOnlyRes.body.resolution.needsConfirmation).toBe(true);
  });
});
