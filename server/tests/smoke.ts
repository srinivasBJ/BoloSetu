import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import { loadServerConfig } from '../src/config.js';
import { attachRealtimeSttProxy } from '../src/providers/sarvamRealtimeSttProxy.js';

async function runSmokeTest() {
  const config = loadServerConfig({ PORT: '0' });
  const app = createApp({ config });

  const server = http.createServer(app);
  const proxy = attachRealtimeSttProxy(server, { config });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  const addr = server.address();
  assert(addr && typeof addr === 'object', 'Server failed to bind port');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsUrl = `ws://127.0.0.1:${addr.port}/ws/speech`;

  try {
    // 1. HTML root check
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200, 'Expected HTTP 200 on /');
    const html = await htmlRes.text();
    assert(html.includes('BoloSetu'), 'Expected HTML to contain BoloSetu branding');

    // 2. API health check
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200, 'Expected HTTP 200 on /api/health');
    const health = (await healthRes.json()) as {
      status: string;
      app: string;
      providers: { sarvam_tts?: { id: string; model?: string } };
    };
    assert.equal(health.status, 'ok');
    assert.equal(health.app, 'BoloSetu');
    assert.equal(health.providers.sarvam_tts?.id, 'sarvam_bulbul');
    assert.equal(health.providers.sarvam_tts?.model, 'bulbul:v4-flash');

    // 3. API config check
    const cfgRes = await fetch(`${baseUrl}/api/config`);
    assert.equal(cfgRes.status, 200, 'Expected HTTP 200 on /api/config');

    // 4. End-to-end local translation check
    const trRes = await fetch(`${baseUrl}/api/translate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        text: 'మా వీధిలో నీటి పైపు లీక్ అవుతోంది.',
        sourceLanguage: 'te',
        targetLanguage: 'hi',
        allowCloud: false,
      }),
    });
    assert.equal(trRes.status, 200);
    const trBody = (await trRes.json()) as { translated: boolean; translatedText: string };
    assert.equal(trBody.translated, true);
    assert.equal(trBody.translatedText, 'हमारी गली में पानी का पाइप लीक हो रहा है।');

    // 5. Realtime STT WebSocket route /ws/speech upgrade check
    const ws = new WebSocket(wsUrl);
    const firstMsg = await new Promise<{ type: string; code?: string }>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('WS smoke timeout')), 3000);
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'start', languageCode: 'te-IN', allowCloud: true }));
      });
      ws.on('message', (raw) => {
        clearTimeout(t);
        resolve(JSON.parse(raw.toString('utf8')));
      });
      ws.on('error', reject);
    });
    assert.equal(firstMsg.type, 'error');
    assert.equal(firstMsg.code, 'API_KEY_MISSING');

    console.log(
      `[Smoke Test PASSED] Verified HTML, /api/health, /api/config, /api/translate, and /ws/speech on ${baseUrl}`
    );
  } finally {
    await proxy.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

runSmokeTest().catch((err) => {
  console.error('[Smoke Test FAILED]', err);
  process.exit(1);
});
