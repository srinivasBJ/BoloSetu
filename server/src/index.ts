import 'dotenv/config';
import http from 'node:http';
import { createApp } from './app.js';
import { loadServerConfig } from './config.js';
import { attachRealtimeSttProxy } from './providers/sarvamRealtimeSttProxy.js';

const config = loadServerConfig();
const app = createApp({ config });
const server = http.createServer(app);

const realtimeProxy = attachRealtimeSttProxy(server, { config });

server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.requestTimeout = 90_000;

server.listen(config.port, '0.0.0.0', () => {
  console.log(`[BoloSetu] Server listening on http://0.0.0.0:${config.port}`);
  console.log(
    `[BoloSetu] Speech/Translation mode: ${
      config.sarvamApiKey
        ? 'LocalDemo + Sarvam AI Realtime/REST/Bulbul (optional)'
        : 'LocalDemo only (no API keys required)'
    }`
  );
});

let shuttingDown = false;
function handleShutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[BoloSetu] Received ${signal}; closing HTTP and WebSocket connections...`);

  const forceTimer = setTimeout(() => {
    console.warn('[BoloSetu] Shutdown timed out; forcing exit.');
    process.exit(1);
  }, 10_000);
  forceTimer.unref();

  realtimeProxy
    .close()
    .catch(() => {})
    .finally(() => {
      server.close((err) => {
        clearTimeout(forceTimer);
        if (err) {
          console.error('[BoloSetu] Error during server shutdown:', err);
          process.exit(1);
        }
        process.exit(0);
      });
    });
}

process.on('SIGTERM', () => handleShutdown('SIGTERM'));
process.on('SIGINT', () => handleShutdown('SIGINT'));
