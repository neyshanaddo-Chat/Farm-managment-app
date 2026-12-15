import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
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
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => { res.json({ ok: true }); });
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
