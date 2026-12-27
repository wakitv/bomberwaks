import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import express from 'express';
import { PROTOCOL_VERSION } from '@bomberwaks/shared';
import { loadConfig } from './config';
import { log } from './logger';
import { Ranking } from './Ranking';
import { SocketServer } from './SocketServer';
import { UpstashStore } from './UpstashStore';

// Settings for this computer. A host such as Render provides its own.
if (existsSync('.env')) process.loadEnvFile('.env');
const config = loadConfig(process.env);

const app = express();
app.disable('x-powered-by');
const http = createServer(app);
const { database } = config;
if (!database) log.info('no database is set, so the leaderboard starts over whenever this server does');
const ranking = new Ranking(database && new UpstashStore(database.url, database.token));
const game = new SocketServer(http, config, ranking);

app.get('/health', (_request, response) => {
  response
    .set('Cache-Control', 'no-store')
    .set('Access-Control-Allow-Origin', '*')
    .json({ status: 'ok', protocol: PROTOCOL_VERSION, uptimeSeconds: Math.round(process.uptime()), leaderboard: ranking.state, ...game.stats });
});
app.get('/', (_request, response) => {
  response.type('text').send('The Bomberwaks game server is running. Open the game page to play.');
});

http.listen(config.port, () => {
  const address = http.address();
  log.info('server listening', {
    port: typeof address === 'object' && address ? address.port : config.port,
    origins: config.origins === '*' ? 'any (development)' : config.origins.join(' '),
  });
});

http.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EADDRINUSE') throw error;
  log.warn(`port ${config.port} is already in use, probably by another copy of this server`);
  process.exit(1);
});

let stopping = false;
async function shutDown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  log.info('shutting down', { signal });
  // Leave even if a connection refuses to close.
  setTimeout(() => process.exit(1), 8000).unref();
  await game.close();
  await ranking.close();
  process.exit(0);
}
process.on('SIGTERM', () => void shutDown('SIGTERM'));
process.on('SIGINT', () => void shutDown('SIGINT'));
