import express, { Request, Response } from 'express';
import config from '../config';
import * as auth from '../auth';

const router = express.Router();

// Kick off the Google OAuth flow.
router.get('/google', (req: Request, res: Response) => {
  if (!config.google.clientId) {
    return res.status(500).send('Google OAuth is not configured.');
  }
  const { url, state } = auth.buildAuthorizationUrl();
  auth.setStateCookie(res, state);
  res.redirect(url);
});

// OAuth callback: validate state, exchange the code, apply access policy.
router.get('/google/callback', async (req: Request, res: Response) => {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const error = typeof req.query.error === 'string' ? req.query.error : '';
  const expectedState = req.cookies ? req.cookies[config.oauthStateCookieName] : null;
  auth.clearStateCookie(res);

  if (error) {
    return res.status(400).render('login', { error: `Google returned: ${error}`, user: null });
  }
  if (!code || !state || state !== expectedState) {
    return res.status(400).render('login', {
      error: 'Sign-in could not be completed (invalid state). Please try again.',
      user: null,
    });
  }

  try {
    const profile = await auth.exchangeCodeForProfile(code);
    const decision = auth.authorizeProfile(profile);
    if (!decision.allowed) {
      return res.status(403).render('login', { error: decision.reason, user: null });
    }
    const token = auth.createSessionToken(profile);
    auth.setSessionCookie(res, token);
    res.redirect('/');
  } catch (err) {
    console.error('OAuth callback error:', err);
    res.status(500).render('login', {
      error: 'Sign-in failed. Please try again.',
      user: null,
    });
  }
});

router.post('/logout', (req: Request, res: Response) => {
  auth.clearSessionCookie(res);
  res.redirect('/login');
});

// Allow GET logout too, for convenience from a link.
router.get('/logout', (req: Request, res: Response) => {
  auth.clearSessionCookie(res);
  res.redirect('/login');
});

export default router;
