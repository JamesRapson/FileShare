'use strict';

/**
 * Centralised configuration, sourced from environment variables.
 *
 * In local development these are loaded from a .env file (see local.js).
 * In Lambda they are provided by Terraform as function environment variables.
 */

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const config = {
  // AWS / S3
  region: process.env.AWS_REGION || 'us-east-1',
  bucket: process.env.S3_BUCKET || '',

  // How long presigned URLs remain valid (seconds)
  presignExpirySeconds: parseInt(process.env.PRESIGN_EXPIRY_SECONDS || '900', 10),

  // Google OAuth
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  },

  // Public base URL of the deployed app, used to build the OAuth redirect URI.
  // e.g. https://abc123.execute-api.us-east-1.amazonaws.com
  baseUrl: process.env.BASE_URL || '',

  // Session signing secret for the JWT stored in the auth cookie.
  sessionSecret: process.env.SESSION_SECRET || 'dev-insecure-secret-change-me',

  // Session lifetime (seconds). Default 12 hours.
  sessionTtlSeconds: parseInt(process.env.SESSION_TTL_SECONDS || '43200', 10),

  // Access control. If ALLOWED_DOMAIN is set, only Google accounts in that
  // hosted domain may sign in. If ALLOWED_EMAILS (comma separated) is set,
  // only those exact addresses may sign in. If neither is set, any Google
  // account with a verified email may sign in.
  allowedDomain: (process.env.ALLOWED_DOMAIN || '').trim().toLowerCase(),
  allowedEmails: (process.env.ALLOWED_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),

  // Cookie name for the session.
  sessionCookieName: 'fsapp_session',
  // Cookie name for the transient OAuth state value.
  oauthStateCookieName: 'fsapp_oauth_state',

  isProduction: process.env.NODE_ENV === 'production',
};

config.redirectUri = () =>
  `${config.baseUrl.replace(/\/$/, '')}/auth/google/callback`;

config.required = required;

module.exports = config;
