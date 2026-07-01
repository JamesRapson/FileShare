'use strict';

const serverlessHttp = require('serverless-http');
const { createApp } = require('./src/app');

const app = createApp();

// Wrap the Express app as a Lambda handler. Treat common binary types as
// binary so file-related responses are not corrupted. (Most file transfers go
// directly to S3 via presigned URLs, so payloads here are small.)
const handler = serverlessHttp(app, {
  binary: ['application/octet-stream', 'image/*', 'application/pdf', 'application/zip'],
});

module.exports.handler = handler;
