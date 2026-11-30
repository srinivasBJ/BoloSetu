import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { LocalDemoTranslationProvider } from '../../shared/localTranslation.js';
import { createApp } from '../src/app.js';
import { loadServerConfig } from '../src/config.js';
import { SarvamChatProvider } from '../src/providers/sarvamChatProvider.js';
import { ConversationOrchestrator } from '../src/services/conversationOrchestrator.js';

describe('ConversationOrchestrator & Sarvam-105B Tool Routing', () => {
  it('keeps normal greetings and two-way dialogue in interpreter capability without triggering Civic Help', async () => {
    const config = loadServerConfig({});
    const orchestrator = new ConversationOrchestrator({ config });

    const res = await orchestrator.orchestrate({
      text: 'నమస్కారం, నేను మీకు ఎలా సహాయం చేయగలను?',
      sourceLanguage: 'te',
      targetLanguage: 'hi',
      mode: 'auto',
      allowCloudTranslation: false,
      allowCloudReasoning: false,
    });

    expect(res.capability).toBe('interpreter');
    expect(res.intent).toBe('human_interpretation');
    expect(res.translation.translated).toBe(true);
    expect(res.translation.sourceLanguage).toBe('te');
    expect(res.translation.targetLanguage).toBe('hi');
    expect(res.civicAnalysis).toBeUndefined();
  });

  it('routes civic complaints in Auto mode deterministically to civic_help and builds simulated local draft', async () => {
    const config = loadServerConfig({});
    const orchestrator = new ConversationOrchestrator({ config });

    const res = await orchestrator.orchestrate({
      text: 'Streetlight not working near Gandhi Chowk Ward 12',
      sourceLanguage: 'en',
      targetLanguage: 'hi',
      mode: 'auto',
      allowCloudTranslation: false,
      allowCloudReasoning: false,
    });

    expect(res.capability).toBe('civic_help');
    expect(res.reasoningProvider).toBe('deterministic_router');
    expect(res.simulated).toBe(true);
    expect(res.civicAnalysis?.complaint.category).toBe('broken_streetlight');
    expect(res.civicAnalysis?.complaint.landmark).toContain('Gandhi Chowk');
    expect(res.assistantReplyOriginal).toContain('broken streetlight');
  });

  it('summarizes local complaint status in civic_help mode when checking status', async () => {
    const config = loadServerConfig({});
    const orchestrator = new ConversationOrchestrator({ config });

    const res = await orchestrator.orchestrate({
      text: 'What is the status of my complaint?',
      sourceLanguage: 'en',
      targetLanguage: 'te',
      mode: 'auto',
      localComplaints: [
        {
          complaint_id: 'BS-MOCK-777',
          category: 'water_leakage',
          description: 'Water pipe leaked',
          source_language: 'en',
          translated_description: 'Water pipe leaked',
          location: 'Ward 8',
          landmark: 'Clock Tower',
          priority: 'high',
          status: 'draft',
          confirmed_by_user: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
    });

    expect(res.capability).toBe('civic_help');
    expect(res.intent).toBe('check_complaint_status');
    expect(res.assistantReplyOriginal).toContain('BS-MOCK-777');
    expect(res.simulated).toBe(true);
  });

  it('uses Sarvam-105B Conversations tool calls when key and allowCloudReasoning are enabled', async () => {
    const mockFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        model: 'sarvam-105b-conversations',
        choices: [
          {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                {
                  id: 'call_1',
                  type: 'function',
                  function: {
                    name: 'route_civic_help',
                    arguments: JSON.stringify({
                      intent: 'create_complaint',
                      reply: 'Prepared water leakage draft near Ward 5.',
                    }),
                  },
                },
              ],
            },
          },
        ],
      }),
    })) as unknown as typeof fetch;

    const config = loadServerConfig({ SARVAM_API_KEY: 'test-key-not-secret' });
    const chatProvider = new SarvamChatProvider({
      apiKey: config.sarvamApiKey,
      model: 'sarvam-105b-conversations',
      fetchFn: mockFetch,
    });
    const orchestrator = new ConversationOrchestrator({ config, chatProvider });

    const res = await orchestrator.orchestrate({
      text: 'మా వార్డు 5 దగ్గర నీటి పైపు లీక్ అవుతోంది.',
      sourceLanguage: 'te',
      targetLanguage: 'hi',
      mode: 'auto',
      allowCloudReasoning: true,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [, init] = (mockFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(JSON.parse(String(init.body)).model).toBe('sarvam-105b-conversations');
    expect(res.capability).toBe('civic_help');
    expect(res.reasoningProvider).toBe('sarvam-105b-conversations');
    expect(res.assistantReplyOriginal).toContain('Ward 5');
  });

  it('never marks explicit same-language pairs (hi -> hi) as translated in LocalDemoTranslationProvider', async () => {
    const local = new LocalDemoTranslationProvider();
    const res = await local.translate('नमस्ते, मुझे मदद चाहिए।', 'hi', 'hi');
    expect(res.translated).toBe(false);
    expect(res.sourceLanguage).toBe('hi');
    expect(res.targetLanguage).toBe('hi');
    expect(res.error).toContain('identical');
  });

  it('exposes /api/orchestrate and sarvam_chat health metadata cleanly', async () => {
    const app = createApp({ config: loadServerConfig({}) });
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.providers.sarvam_chat.id).toBe('sarvam_chat');
    expect(healthRes.body.providers.sarvam_chat.model).toBe('sarvam-105b-conversations');

    const badRes = await request(app).post('/api/orchestrate').send({ text: '', targetLanguage: 'hi' });
    expect(badRes.status).toBe(400);

    const okRes = await request(app).post('/api/orchestrate').send({
      text: 'నమస్కారం, నాకు సహాయం కావాలి.',
      sourceLanguage: 'te',
      targetLanguage: 'hi',
      mode: 'interpreter',
    });
    expect(okRes.status).toBe(200);
    expect(okRes.body.capability).toBe('interpreter');
    expect(okRes.body.translation.translated).toBe(true);
  });
});
