import path from 'path';
import express, { Application, Request, Response, NextFunction } from 'express';
import cookieParser from 'cookie-parser';

import config from './config';
import * as auth from './auth';
import authRoutes from './routes/authRoutes';
import apiRoutes from './routes/apiRoutes';

export function createApp(): Application {
  const app = express();

  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));

  // Behind API Gateway / a load balancer, trust the proxy so secure cookies
  // and protocol detection work correctly.
  app.set('trust proxy', true);

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));
  app.use(cookieParser());
  app.use('/static', express.static(path.join(__dirname, '..', 'public')));

  // Populate req.user for every request.
  app.use(auth.loadUser);

  // Health check (useful for monitoring / smoke tests).
  app.get('/health', (_req: Request, res: Response) => res.json({ ok: true }));

  // Login page.
  app.get('/login', (req: Request, res: Response) => {
    if (req.user) return res.redirect('/');
    res.render('login', { error: null, user: null });
  });

  app.use('/auth', authRoutes);

  // Everything below requires authentication.
  app.use('/api', auth.requireAuth, apiRoutes);

  app.get('/', auth.requireAuth, (req: Request, res: Response) => {
    res.render('index', {
      user: req.user,
      bucket: config.bucket,
    });
  });

  // 404
  app.use((req: Request, res: Response) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'Not found' });
    }
    res.status(404).send('Not found');
  });

  // Error handler.
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled error:', err);
    const message = err instanceof Error ? err.message : 'Internal server error';
    if (req.path.startsWith('/api/')) {
      return res.status(500).json({ error: message });
    }
    res.status(500).send('Internal server error');
  });

  return app;
}
