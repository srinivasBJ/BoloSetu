import 'dotenv/config';
import http from 'node:http';
import { createApp } from './app.js';
import { loadServerConfig } from './config.js';
import { attachRealtimeSttProxy } from './providers/sarvamRealtimeSttProxy.js';

const config = loadServerConfig();
const app = createApp({ config });
const server = http.createServer(app);

attachRealtimeSttProxy(server, { config });

server.listen(config.port, '0.0.0.0', () => {
  console.log(`[BoloSetu] Server listening on http://localhost:${config.port}`);
  console.log(
    `[BoloSetu] Speech/Translation mode: ${
      config.sarvamApiKey
        ? 'LocalDemo + Sarvam AI Realtime/REST/Bulbul (optional)'
        : 'LocalDemo only (no API keys required)'
    }`
  );
});
