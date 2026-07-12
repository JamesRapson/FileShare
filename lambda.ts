import serverlessHttp from 'serverless-http';
import { createApp } from './src/app';

const app = createApp();

// Wrap the Express app as a Lambda handler. Treat common binary types as
// binary so file-related responses are not corrupted. (Most file transfers go
// directly to S3 via presigned URLs, so payloads here are small.)
export const handler = serverlessHttp(app, {
  binary: ['application/octet-stream', 'image/*', 'application/pdf', 'application/zip'],
});
