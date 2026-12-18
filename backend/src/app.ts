import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import { prisma } from './db.js';
import { env } from './env.js';
import { requireAuth } from './auth.js';
import { errorHandler } from './errors.js';
import { authRouter } from './routes/auth.js';
import { adminRouter } from './routes/admin.js';
import { usersRouter } from './routes/users.js';
import { farmsRouter } from './routes/farms.js';
import { speciesRouter } from './routes/species.js';
import { animalsRouter } from './routes/animals.js';
import { littersRouter } from './routes/litters.js';
import { deathsRouter } from './routes/deaths.js';
import { batchesRouter } from './routes/batches.js';
import { cropsRouter } from './routes/crops.js';
import { tasksRouter } from './routes/tasks.js';
import { statsRouter } from './routes/stats.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: env.corsOrigins.length ? env.corsOrigins : false }));
  // Lists of animals and jobs shrink several times over when compressed, which matters on rural mobile data.
  app.use(compression());
  app.use(express.json({ limit: '1mb' }));

  // Also checks the database, so a health check notices when the API is up but cannot reach its data.
  app.get('/api/health', async (_req, res) => {
    try { await prisma.$queryRaw`SELECT 1`; res.json({ ok: true }); } catch { res.status(503).json({ ok: false, error: 'Database unavailable' }); }
  });
  app.use('/api/auth', authRouter);
  app.use('/api', requireAuth);
  app.use('/api/admin', adminRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/farms', farmsRouter);
  app.use('/api/species', speciesRouter);
  app.use('/api/animals', animalsRouter);
  app.use('/api/litters', littersRouter);
  app.use('/api/deaths', deathsRouter);
  app.use('/api/batches', batchesRouter);
  app.use('/api/crops', cropsRouter);
  app.use('/api/tasks', tasksRouter);
  app.use('/api/stats', statsRouter);
  app.use('/api', (_req, res) => { res.status(404).json({ error: 'No such endpoint' }); });
  app.use(errorHandler);
  return app;
}
