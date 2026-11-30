import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadServerConfig } from '../src/config.js';
import { SarvamSpeechProvider } from '../src/providers/sarvamSpeechProvider.js';
import { SarvamTranslationProvider } from '../src/providers/sarvamTranslationProvider.js';
import { SarvamTtsProvider } from '../src/providers/sarvamTtsProvider.js';

describe('Sarvam Speech REST (Tests 1-4), Translation Pairs & Mismatch (Tests 6-9, 14), and Bulbul v4-flash TTS (Tests 10-12)', () => {
  it('Tests 1-4: /api/speech/transcribe preserves native scripts (te/hi/gu/en) in transcribe mode and rejects translate mode', async () => {
    const cases = [
      { lang: 'te', bcp: 'te-IN', text: 'మా వీధిలో నీటి పైపు లీక్ అవుతోంది.' },
      { lang: 'hi', bcp: 'hi-IN', text: 'हमारी गली में पानी का पाइप लीक हो रहा है।' },
      { lang: 'gu', bcp: 'gu-IN', text: 'અમારી શેરીમાં પાણીની પાઇપ લીક થઈ રહી છે.' },
      { lang: 'en', bcp: 'en-IN', text: 'There is a water pipeline leak in Ward 12.' },
    ];

    for (const c of cases) {
      let capturedMode: unknown;
      let capturedLang: unknown;
      const mockFetch = vi.fn(async (_url, init?: RequestInit) => {
        const fd = init?.body as FormData;
        capturedMode = fd.get('mode');
        capturedLang = fd.get('language_code');
        return {
          ok: true,
          status: 200,
          json: async () => ({ transcript: c.text, language_code: c.bcp }),
        };
      }) as unknown as typeof fetch;

      const app = createApp({
        config: loadServerConfig({ SARVAM_API_KEY: 'secret-stt-key' }),
        speechProvider: new SarvamSpeechProvider({ apiKey: 'secret-stt-key', fetchFn: mockFetch }),
      });

      const res = await request(app).post('/api/speech/transcribe').send({
        audioBase64: Buffer.from('audio-bytes').toString('base64'),
        mimeType: 'audio/webm',
        languageCode: c.lang,
        allowCloud: true,
      });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.transcript).toBe(c.text);
      expect(res.body.detectedLanguage).toBe(c.lang);
      expect(capturedMode).toBe('transcribe');
      expect(capturedLang).toBe(c.bcp);
    }

    const appReject = createApp({ config: loadServerConfig({ SARVAM_API_KEY: 'secret-stt-key' }) });
    const rejectTranslate = await request(appReject).post('/api/speech/transcribe').send({
      audioBase64: Buffer.from('audio-bytes').toString('base64'),
      mode: 'translate',
      allowCloud: true,
    });
    expect(rejectTranslate.status).toBe(400);
  });

  it('Tests 6-9 & 14: validates te->hi, hi->te, gu->hi, en->te translation pairs and rejects identical source/target mismatch', async () => {
    const app = createApp({ config: loadServerConfig({}) });

    // Mismatch: hi -> hi rejected with HTTP 400
    const mismatchRes = await request(app).post('/api/translate').send({
      text: 'नमस्ते',
      sourceLanguage: 'hi',
      targetLanguage: 'hi',
      allowCloud: false,
    });
    expect(mismatchRes.status).toBe(400);
    expect(mismatchRes.body.error).toContain('cannot be identical');

    const sarvam = new SarvamTranslationProvider({ apiKey: 'k' });
    const providerMismatch = await sarvam.translate('नमस्ते', 'hi-IN', 'hi-IN');
    expect(providerMismatch.translated).toBe(false);
    expect(providerMismatch.error).toContain('identical');

    const pairs = [
      {
        src: 'te',
        tgt: 'hi',
        text: 'మా వీధిలో నీటి పైపు లీక్ అవుతోంది.',
        expected: 'हमारी गली में पानी का पाइप लीक हो रहा है।',
      },
      {
        src: 'hi',
        tgt: 'te',
        text: 'हमारी गली में पानी का पाइप लीक हो रहा है।',
        expected: 'మా వీధిలో నీటి పైపు లీక్ అవుతోంది.',
      },
      {
        src: 'gu',
        tgt: 'hi',
        text: 'અમારી શેરીમાં પાણીની પાઇપ લીક થઈ રહી છે.',
        expected: 'हमारी गली में पानी का पाइप लीक हो रहा है।',
      },
      {
        src: 'en',
        tgt: 'te',
        text: 'There is a water pipe leaking in our street.',
        expected: 'మా వీధిలో నీటి పైపు లీక్ అవుతోంది.',
      },
    ];

    for (const pair of pairs) {
      const res = await request(app).post('/api/translate').send({
        text: pair.text,
        sourceLanguage: pair.src,
        targetLanguage: pair.tgt,
        allowCloud: false,
      });
      expect(res.status).toBe(200);
      expect(res.body.translated).toBe(true);
      expect(res.body.sourceLanguage).toBe(pair.src);
      expect(res.body.targetLanguage).toBe(pair.tgt);
      expect(res.body.translatedText).toBe(pair.expected);
    }
  });

  it('Tests 10-12: SarvamTtsProvider defaults to bulbul:v4-flash, uses language_code + valid personas for hi/te/gu/en, and rejects v3 names', async () => {
    const requests: Array<Record<string, unknown>> = [];
    const sampleWavBase64 = Buffer.from('RIFF....WAVEfmt ').toString('base64');

    const mockFetch = vi.fn(async (_url, init?: RequestInit) => {
      requests.push(JSON.parse(String(init?.body)));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          request_id: 'tts-req-v4',
          audios: [sampleWavBase64],
        }),
      };
    }) as unknown as typeof fetch;

    const cfg = loadServerConfig({ SARVAM_API_KEY: 'secret-tts-key-777' });
    expect(cfg.sarvamTtsModel).toBe('bulbul:v4-flash');

    const ttsProvider = new SarvamTtsProvider({
      apiKey: cfg.sarvamApiKey,
      model: cfg.sarvamTtsModel,
      fetchFn: mockFetch,
    });
    const app = createApp({ config: cfg, ttsProvider });

    // Reject mixing legacy bulbul:v3 short name on bulbul:v4-flash
    const badSpeaker = await ttsProvider.synthesize({
      text: 'नमस्ते',
      targetLanguage: 'hi-IN',
      speaker: 'shubh',
    });
    expect(badSpeaker.success).toBe(false);
    expect(badSpeaker.error).toContain('not valid for model bulbul:v4-flash');

    const targets = [
      { lang: 'hi', bcp: 'hi-IN', persona: 'kavya_hi_conversational', text: 'नमस्ते' },
      { lang: 'te', bcp: 'te-IN', persona: 'pooja_te_conversation', text: 'నమస్కారం' },
      { lang: 'gu', bcp: 'gu-IN', persona: 'pooja_gu_conversational', text: 'નમસ્તે' },
      { lang: 'en', bcp: 'en-IN', persona: 'simran_en_customer', text: 'Hello' },
    ];

    for (let i = 0; i < targets.length; i += 1) {
      const t = targets[i];
      const res = await request(app).post('/api/tts/speak').send({
        text: t.text,
        targetLanguage: t.lang,
        allowCloud: true,
      });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.model).toBe('bulbul:v4-flash');
      expect(res.body.languageCode).toBe(t.bcp);
      expect(res.body.speaker).toBe(t.persona);
      expect(res.body.audioBase64).toBe(sampleWavBase64);

      expect(requests[i].model).toBe('bulbul:v4-flash');
      expect(requests[i].language_code).toBe(t.bcp);
      expect(requests[i].speaker).toBe(t.persona);
      expect(requests[i].target_language_code).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toContain('secret-tts-key-777');
    }
  });

  it('POST /api/tts/speak enforces consent, validates language/text, and exposes clean status without leaking secrets', async () => {
    const appNoKey = createApp({ config: loadServerConfig({}) });

    const noConsent = await request(appNoKey).post('/api/tts/speak').send({
      text: 'नमस्ते',
      targetLanguage: 'hi-IN',
      allowCloud: false,
    });
    expect(noConsent.status).toBe(403);

    const badLang = await request(appNoKey).post('/api/tts/speak').send({
      text: 'Hello',
      targetLanguage: 'xx-XX',
      allowCloud: true,
    });
    expect(badLang.status).toBe(400);

    const missingKey = await request(appNoKey).post('/api/tts/speak').send({
      text: 'नमस्ते',
      targetLanguage: 'hi',
      allowCloud: true,
    });
    expect(missingKey.status).toBe(200);
    expect(missingKey.body.success).toBe(false);
    expect(missingKey.body.error).toContain('SARVAM_API_KEY');

    const appWithKey = createApp({
      config: loadServerConfig({ SARVAM_API_KEY: 'top-secret-key-001' }),
    });
    const healthRes = await request(appWithKey).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.availability.realtimeSpeech).toBe(true);
    expect(healthRes.body.availability.cloudTts).toBe(true);
    expect(healthRes.body.providers.sarvam_tts.model).toBe('bulbul:v4-flash');
    expect(healthRes.body.providers.sarvam_tts.speakers['te-IN']).toBe('pooja_te_conversation');
    expect(JSON.stringify(healthRes.body)).not.toContain('top-secret-key-001');

    const cfgRes = await request(appWithKey).get('/api/config');
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.realtimeSpeechEndpoint).toBe('/ws/speech');
    expect(cfgRes.body.providers.sarvam.model).toBe('mayura:v1');
    expect(JSON.stringify(cfgRes.body)).not.toContain('top-secret-key-001');
  });

  it('built client bundle does not expose SARVAM_API_KEY literals or subscription headers', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const assetsDir = path.resolve(process.cwd(), 'client/dist/assets');
    if (!fs.existsSync(assetsDir)) return;
    const files = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const content = fs.readFileSync(path.join(assetsDir, file), 'utf8');
      expect(content).not.toContain('api-subscription-key');
      expect(content).not.toContain('top-secret-key');
      expect(content).not.toContain('secret-tts-key');
    }
  });

  it('POST /api/tts/speak supports reference_v3 voiceProfile (bulbul:v3, 0.92x pace, Priya/Kavitha/Pooja/Aditya) via UnifiedVoiceProvider', async () => {
    const sampleWavBase64 = Buffer.from('RIFF....WAVEfmt ').toString('base64');
    const capturedBodies: Array<Record<string, unknown>> = [];

    const mockFetch = async (_url: string, init?: RequestInit): Promise<Response> => {
      capturedBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      return new Response(JSON.stringify({ audios: [sampleWavBase64] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const cfg = loadServerConfig({ SARVAM_API_KEY: 'secret-ref-v3-key' });
    const ttsProvider = new SarvamTtsProvider({
      apiKey: cfg.sarvamApiKey,
      model: cfg.sarvamTtsModel,
      fetchFn: mockFetch,
    });
    const app = createApp({ config: cfg, ttsProvider });

    const cases = [
      { lang: 'hi', bcp: 'hi-IN', speaker: 'priya', text: 'नमस्ते, बोलोसेतु में स्वागत है।' },
      { lang: 'te', bcp: 'te-IN', speaker: 'kavitha', text: 'నమస్కారం, బోలోసేతుకు స్వాగతం.' },
      { lang: 'gu', bcp: 'gu-IN', speaker: 'pooja', text: 'નમસ્તે, બોલોસેતુમાં સ્વાગત છે.' },
      { lang: 'en', bcp: 'en-IN', speaker: 'aditya', text: 'Welcome to BoloSetu.' },
    ];

    for (let i = 0; i < cases.length; i += 1) {
      const c = cases[i];
      const res = await request(app).post('/api/tts/speak').send({
        text: c.text,
        targetLanguage: c.lang,
        voiceProfile: 'reference_v3',
        allowCloud: true,
      });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.model).toBe('bulbul:v3');
      expect(res.body.voiceProfile).toBe('reference_v3');
      expect(res.body.speaker).toBe(c.speaker);
      expect(res.body.pace).toBe(0.92);
      expect(capturedBodies[i].model).toBe('bulbul:v3');
      expect(capturedBodies[i].language_code).toBe(c.bcp);
      expect(capturedBodies[i].speaker).toBe(c.speaker);
      expect(capturedBodies[i].pace).toBe(0.92);
      expect(capturedBodies[i].speech_sample_rate).toBe(22050);
      expect(capturedBodies[i].enable_preprocessing).toBe(true);
    }

    // Never allow an English v4-flash persona to be forced onto Hindi/Telugu/Gujarati
    const mismatched = await request(app).post('/api/tts/speak').send({
      text: 'नमस्ते',
      targetLanguage: 'hi-IN',
      voiceProfile: 'sarvam_v4_flash',
      speaker: 'simran_en_customer',
      allowCloud: true,
    });
    expect(mismatched.status).toBe(200);
    expect(mismatched.body.success).toBe(false);
    expect(mismatched.body.error).toContain('not valid for model bulbul:v4-flash and language hi-IN');
  });
});
