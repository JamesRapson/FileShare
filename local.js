'use strict';

// Local development server. Loads .env, then starts Express on a local port.
try {
  require('dotenv').config();
} catch (err) {
  // dotenv is a dev dependency; ignore if not installed.
}

const { createApp } = require('./src/app');
const config = require('./src/config');

const port = process.env.PORT || 3000;

if (!config.baseUrl) {
  process.env.BASE_URL = `http://localhost:${port}`;
}

const app = createApp();

app.listen(port, () => {
  console.log(`FileShareApp listening on http://localhost:${port}`);
  console.log(`  Bucket:   ${config.bucket || '(not set)'}`);
  console.log(`  Region:   ${config.region}`);
  console.log(`  BaseURL:  ${process.env.BASE_URL}`);
  if (!config.google.clientId) {
    console.log('  WARNING:  GOOGLE_CLIENT_ID not set — sign-in will not work.');
  }
});
