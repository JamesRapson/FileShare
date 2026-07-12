// Local development server. Loads .env (via dotenv/config, which must be the
// first import so env vars are set before config.ts reads them), then starts
// Express on a local port.
import 'dotenv/config';
import { createApp } from './src/app';
import config from './src/config';

const port = process.env.PORT || 3000;

if (!config.baseUrl) {
  process.env.BASE_URL = `http://localhost:${port}`;
}

const app = createApp();

app.listen(port, () => {
  console.log(`FileShare listening on http://localhost:${port}`);
  console.log(`  Bucket:   ${config.bucket || '(not set)'}`);
  console.log(`  Region:   ${config.region}`);
  console.log(`  BaseURL:  ${process.env.BASE_URL}`);
  if (!config.google.clientId) {
    console.log('  WARNING:  GOOGLE_CLIENT_ID not set — sign-in will not work.');
  }
});
