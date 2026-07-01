'use strict';

const {
  S3Client,
  ListObjectsV2Command,
  DeleteObjectCommand,
  CopyObjectCommand,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const config = require('./config');

const client = new S3Client({ region: config.region });

const DELIMITER = '/';

/**
 * Normalise a folder prefix: no leading slash, exactly one trailing slash
 * (or empty string for the root).
 */
function normalizePrefix(prefix) {
  if (!prefix) return '';
  let p = String(prefix).replace(/^\/+/, '');
  if (p && !p.endsWith(DELIMITER)) p += DELIMITER;
  return p;
}

/** Reject keys that try to escape via traversal or absolute paths. */
function isSafeKey(key) {
  if (typeof key !== 'string' || key.length === 0) return false;
  if (key.length > 1024) return false;
  if (key.startsWith('/')) return false;
  const segments = key.split('/');
  return !segments.some((s) => s === '..' || s === '.');
}

/**
 * List the immediate folders and objects under a prefix, mimicking a single
 * directory level using the S3 delimiter.
 */
async function listDirectory(prefix) {
  const Prefix = normalizePrefix(prefix);
  const folders = [];
  const files = [];
  let ContinuationToken;

  do {
    const out = await client.send(
      new ListObjectsV2Command({
        Bucket: config.bucket,
        Prefix,
        Delimiter: DELIMITER,
        ContinuationToken,
      })
    );

    for (const cp of out.CommonPrefixes || []) {
      const full = cp.Prefix; // e.g. "photos/2024/"
      const name = full.slice(Prefix.length).replace(/\/$/, '');
      if (name) folders.push({ name, prefix: full });
    }

    for (const obj of out.Contents || []) {
      // Skip the folder placeholder object that represents the prefix itself.
      if (obj.Key === Prefix) continue;
      const name = obj.Key.slice(Prefix.length);
      if (!name) continue;
      files.push({
        key: obj.Key,
        name,
        size: obj.Size,
        lastModified: obj.LastModified,
      });
    }

    ContinuationToken = out.IsTruncated ? out.NextContinuationToken : undefined;
  } while (ContinuationToken);

  folders.sort((a, b) => a.name.localeCompare(b.name));
  files.sort((a, b) => a.name.localeCompare(b.name));

  return { prefix: Prefix, folders, files };
}

/**
 * List every folder (prefix) in the bucket, derived from all object keys.
 * Returns a sorted array of full prefixes, e.g. ["photos/", "photos/2024/"].
 * Used to populate the "move to folder" picker.
 */
async function listAllFolders() {
  const set = new Set();
  let ContinuationToken;

  do {
    const out = await client.send(
      new ListObjectsV2Command({ Bucket: config.bucket, ContinuationToken })
    );
    for (const obj of out.Contents || []) {
      const key = obj.Key;
      // Add every ancestor prefix of this key.
      let idx = key.indexOf(DELIMITER);
      while (idx !== -1) {
        set.add(key.slice(0, idx + 1));
        idx = key.indexOf(DELIMITER, idx + 1);
      }
    }
    ContinuationToken = out.IsTruncated ? out.NextContinuationToken : undefined;
  } while (ContinuationToken);

  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

/** Presigned PUT URL so the browser can upload directly to S3. */
async function presignUpload(key, contentType) {
  if (!isSafeKey(key)) throw new Error('Invalid object key');
  const command = new PutObjectCommand({
    Bucket: config.bucket,
    Key: key,
    ContentType: contentType || 'application/octet-stream',
  });
  return getSignedUrl(client, command, { expiresIn: config.presignExpirySeconds });
}

/** Presigned GET URL so the browser can download directly from S3. */
async function presignDownload(key) {
  if (!isSafeKey(key)) throw new Error('Invalid object key');
  const filename = key.split('/').pop();
  const command = new GetObjectCommand({
    Bucket: config.bucket,
    Key: key,
    ResponseContentDisposition: `attachment; filename="${filename.replace(/"/g, '')}"`,
  });
  return getSignedUrl(client, command, { expiresIn: config.presignExpirySeconds });
}

async function deleteObject(key) {
  if (!isSafeKey(key)) throw new Error('Invalid object key');
  await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
}

/** Move (rename) an object by copying then deleting the source. */
async function moveObject(sourceKey, destKey) {
  if (!isSafeKey(sourceKey) || !isSafeKey(destKey)) {
    throw new Error('Invalid object key');
  }
  if (sourceKey === destKey) return;
  await client.send(
    new CopyObjectCommand({
      Bucket: config.bucket,
      CopySource: `${config.bucket}/${encodeURIComponent(sourceKey).replace(/%2F/g, '/')}`,
      Key: destKey,
    })
  );
  await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: sourceKey }));
}

/**
 * Create a folder by writing a zero-byte placeholder object whose key ends
 * with a slash. S3 has no real folders; this makes empty folders visible.
 */
async function createFolder(prefix) {
  const key = normalizePrefix(prefix);
  if (!key || !isSafeKey(key)) throw new Error('Invalid folder name');
  await client.send(
    new PutObjectCommand({ Bucket: config.bucket, Key: key, Body: '' })
  );
  return key;
}

async function objectExists(key) {
  if (!isSafeKey(key)) return false;
  try {
    await client.send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }));
    return true;
  } catch (err) {
    return false;
  }
}

module.exports = {
  client,
  normalizePrefix,
  isSafeKey,
  listDirectory,
  listAllFolders,
  presignUpload,
  presignDownload,
  deleteObject,
  moveObject,
  createFolder,
  objectExists,
};
