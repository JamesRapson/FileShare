import express, { Request, Response, NextFunction, RequestHandler } from 'express';
import * as s3 from '../s3';

const router = express.Router();

// Wrap async handlers so rejected promises become Express errors.
type AsyncHandler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;
const wrap = (fn: AsyncHandler): RequestHandler => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

// List folders + objects at a path (prefix).
router.get(
  '/list',
  wrap(async (req, res) => {
    const prefix = typeof req.query.prefix === 'string' ? req.query.prefix : '';
    const result = await s3.listDirectory(prefix);
    res.json(result);
  })
);

// List every folder (prefix) in the bucket, for the move-to-folder picker.
router.get(
  '/folders',
  wrap(async (_req, res) => {
    const folders = await s3.listAllFolders();
    res.json({ folders });
  })
);

// Get a presigned URL to upload a file at the given key.
router.post(
  '/presign-upload',
  wrap(async (req, res) => {
    const { key, contentType } = req.body || {};
    if (!s3.isSafeKey(key)) {
      return res.status(400).json({ error: 'Invalid object key' });
    }
    const url = await s3.presignUpload(key, contentType);
    res.json({ url, key });
  })
);

// Get a presigned URL to download an object.
router.get(
  '/presign-download',
  wrap(async (req, res) => {
    const key = req.query.key;
    if (!s3.isSafeKey(key)) {
      return res.status(400).json({ error: 'Invalid object key' });
    }
    const url = await s3.presignDownload(key);
    res.json({ url });
  })
);

// Delete an object.
router.delete(
  '/object',
  wrap(async (req, res) => {
    const key = req.query.key;
    if (!s3.isSafeKey(key)) {
      return res.status(400).json({ error: 'Invalid object key' });
    }
    await s3.deleteObject(key);
    res.json({ ok: true });
  })
);

// Move / rename an object.
router.post(
  '/move',
  wrap(async (req, res) => {
    const { sourceKey, destKey } = req.body || {};
    if (!s3.isSafeKey(sourceKey) || !s3.isSafeKey(destKey)) {
      return res.status(400).json({ error: 'Invalid object key' });
    }
    if (await s3.objectExists(destKey)) {
      return res.status(409).json({ error: 'An object already exists at the destination' });
    }
    await s3.moveObject(sourceKey, destKey);
    res.json({ ok: true, sourceKey, destKey });
  })
);

// Create a folder (zero-byte placeholder object).
router.post(
  '/folder',
  wrap(async (req, res) => {
    const { prefix } = req.body || {};
    const key = await s3.createFolder(prefix);
    res.json({ ok: true, prefix: key });
  })
);

export default router;
