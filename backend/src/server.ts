import { createApp } from './app.js';
import { env } from './env.js';
import { prisma } from './db.js';

const server = createApp().listen(env.port, () => console.log(`Farm API listening on port ${env.port}`));
// Phones on slow networks keep connections open; keep them a little longer than a proxy would, so they are not cut mid-request.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

// On a redeploy Docker sends SIGTERM: finish the requests in progress, then close the database cleanly.
let stopping = false;
function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`${signal} received, finishing open requests`);
  server.close(() => { prisma.$disconnect().finally(() => process.exit(0)); });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (e) => console.error('Unhandled rejection', e));
