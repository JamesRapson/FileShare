import { randomBytes } from 'crypto';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction, CookieOptions } from 'express';
import config from './config';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

export interface GoogleProfile {
  email: string;
  name: string;
  picture: string;
  emailVerified: boolean;
  hd: string;
}

export interface SessionUser {
  email: string;
  name: string;
  picture: string;
}

export interface AuthDecision {
  allowed: boolean;
  reason?: string;
}

/**
 * Build the Google authorization URL and the random `state` value that must
 * be echoed back on the callback to protect against CSRF.
 */
export function buildAuthorizationUrl(): { url: string; state: string } {
  const state = randomBytes(16).toString('hex');
  const params = new URLSearchParams({
    client_id: config.google.clientId,
    redirect_uri: config.redirectUri(),
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'online',
    prompt: 'select_account',
    state,
  });
  if (config.allowedDomain) {
    // Hint Google to restrict to a hosted domain (still re-verified server side).
    params.set('hd', config.allowedDomain);
  }
  return { url: `${GOOGLE_AUTH_URL}?${params.toString()}`, state };
}

/**
 * Exchange an authorization code for tokens, then decode the id_token to get
 * the user's profile.
 */
export async function exchangeCodeForProfile(code: string): Promise<GoogleProfile> {
  const body = new URLSearchParams({
    code,
    client_id: config.google.clientId,
    client_secret: config.google.clientSecret,
    redirect_uri: config.redirectUri(),
    grant_type: 'authorization_code',
  });

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Token exchange failed (${res.status}): ${text}`);
  }

  const tokens = (await res.json()) as { id_token?: string };
  if (!tokens.id_token) {
    throw new Error('No id_token returned from Google');
  }

  // The id_token is a signed JWT from Google. We decode (not cryptographically
  // verify) it here because it was just received over TLS directly from
  // Google's token endpoint in exchange for our client secret.
  const claims = jwt.decode(tokens.id_token) as Record<string, unknown> | null;
  if (!claims || !claims.email) {
    throw new Error('id_token did not contain an email claim');
  }

  return {
    email: String(claims.email).toLowerCase(),
    name: (claims.name as string) || String(claims.email),
    picture: (claims.picture as string) || '',
    emailVerified: claims.email_verified === true,
    hd: claims.hd ? String(claims.hd).toLowerCase() : '',
  };
}

/**
 * Apply the configured access-control policy to a Google profile.
 */
export function authorizeProfile(profile: GoogleProfile): AuthDecision {
  if (!profile.emailVerified) {
    return { allowed: false, reason: 'Your Google email address is not verified.' };
  }
  if (config.allowedEmails.length > 0) {
    if (!config.allowedEmails.includes(profile.email)) {
      return { allowed: false, reason: 'This account is not on the allow-list.' };
    }
    return { allowed: true };
  }
  if (config.allowedDomain) {
    const domainFromEmail = profile.email.split('@')[1] || '';
    if (profile.hd !== config.allowedDomain && domainFromEmail !== config.allowedDomain) {
      return { allowed: false, reason: `Only ${config.allowedDomain} accounts may sign in.` };
    }
    return { allowed: true };
  }
  return { allowed: true };
}

/** Create the signed session JWT stored in the auth cookie. */
export function createSessionToken(profile: SessionUser): string {
  return jwt.sign(
    { email: profile.email, name: profile.name, picture: profile.picture },
    config.sessionSecret,
    { expiresIn: config.sessionTtlSeconds }
  );
}

/** Verify a session token and return the user, or null if invalid/expired. */
export function verifySessionToken(token: string | undefined | null): SessionUser | null {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.sessionSecret) as Record<string, unknown>;
    return {
      email: String(payload.email),
      name: String(payload.name),
      picture: String(payload.picture || ''),
    };
  } catch {
    return null;
  }
}

const cookieBaseOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: config.isProduction,
  sameSite: 'lax',
  path: '/',
});

/**
 * Express middleware: populates req.user from the session cookie if present
 * and valid. Does not block the request.
 */
export function loadUser(req: Request, _res: Response, next: NextFunction): void {
  const token = req.cookies ? req.cookies[config.sessionCookieName] : null;
  req.user = verifySessionToken(token);
  next();
}

/** Express middleware that requires an authenticated user. */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (req.user) return next();
  // Use originalUrl: when this middleware is mounted under /api, req.path is
  // stripped of the mount prefix (e.g. "/list"), so it can't be used here.
  if (req.originalUrl.split('?')[0].startsWith('/api/')) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  res.redirect('/login');
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(config.sessionCookieName, token, {
    ...cookieBaseOptions(),
    maxAge: config.sessionTtlSeconds * 1000,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(config.sessionCookieName, cookieBaseOptions());
}

export function setStateCookie(res: Response, state: string): void {
  res.cookie(config.oauthStateCookieName, state, {
    ...cookieBaseOptions(),
    maxAge: 10 * 60 * 1000, // 10 minutes
  });
}

export function clearStateCookie(res: Response): void {
  res.clearCookie(config.oauthStateCookieName, cookieBaseOptions());
}
