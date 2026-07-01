'use strict';

const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');

const config = require('./config');
const auth = require('./auth');
const authRoutes = require('./routes/authRoutes');
const apiRoutes = require('./routes/apiRoutes');

function createApp() {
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
  app.get('/health', (req, res) => res.json({ ok: true }));

  // Login page.
  app.get('/login', (req, res) => {
    if (req.user) return res.redirect('/');
    res.render('login', { error: null, user: null });
  });

  app.use('/auth', authRoutes);

  // Everything below requires authentication.
  app.use('/api', auth.requireAuth, apiRoutes);

  app.get('/', auth.requireAuth, (req, res) => {
    res.render('index', {
      user: req.user,
      bucket: config.bucket,
    });
  });

  // 404
  app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'Not found' });
    }
    res.status(404).send('Not found');
  });

  // Error handler.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error('Unhandled error:', err);
    if (req.path.startsWith('/api/')) {
      return res.status(500).json({ error: err.message || 'Internal server error' });
    }
    res.status(500).send('Internal server error');
  });

  return app;
}

module.exports = { createApp };
