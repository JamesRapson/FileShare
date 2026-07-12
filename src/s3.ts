import {
  S3Client,
  ListObjectsV2Command,
  DeleteObjectCommand,
  CopyObjectCommand,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import config from './config';

export const client = new S3Client({ region: config.region });

const DELIMITER = '/';

export interface FolderEntry {
  name: string;
  prefix: string;
}

export interface FileEntry {
  key: string;
  name: string;
  size?: number;
  lastModified?: Date;
}

export interface DirectoryListing {
  prefix: string;
  folders: FolderEntry[];
  files: FileEntry[];
}

/**
 * Normalise a folder prefix: no leading slash, exactly one trailing slash
 * (or empty string for the root).
 */
export function normalizePrefix(prefix: string | undefined | null): string {
  if (!prefix) return '';
  let p = String(prefix).replace(/^\/+/, '');
  if (p && !p.endsWith(DELIMITER)) p += DELIMITER;
  return p;
}

/** Reject keys that try to escape via traversal or absolute paths. */
export function isSafeKey(key: unknown): key is string {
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
export async function listDirectory(prefix: string): Promise<DirectoryListing> {
  const Prefix = normalizePrefix(prefix);
  const folders: FolderEntry[] = [];
  const files: FileEntry[] = [];
  let ContinuationToken: string | undefined;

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
      if (!full) continue;
      const name = full.slice(Prefix.length).replace(/\/$/, '');
      if (name) folders.push({ name, prefix: full });
    }

    for (const obj of out.Contents || []) {
      const key = obj.Key;
      // Skip the folder placeholder object that represents the prefix itself.
      if (!key || key === Prefix) continue;
      const name = key.slice(Prefix.length);
      if (!name) continue;
      files.push({
        key,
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
export async function listAllFolders(): Promise<string[]> {
  const set = new Set<string>();
  let ContinuationToken: string | undefined;

  do {
    const out = await client.send(
      new ListObjectsV2Command({ Bucket: config.bucket, ContinuationToken })
    );
    for (const obj of out.Contents || []) {
      const key = obj.Key;
      if (!key) continue;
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
export async function presignUpload(key: string, contentType?: string): Promise<string> {
  if (!isSafeKey(key)) throw new Error('Invalid object key');
  const command = new PutObjectCommand({
    Bucket: config.bucket,
    Key: key,
    ContentType: contentType || 'application/octet-stream',
  });
  return getSignedUrl(client, command, { expiresIn: config.presignExpirySeconds });
}

/** Presigned GET URL so the browser can download directly from S3. */
export async function presignDownload(key: string): Promise<string> {
  if (!isSafeKey(key)) throw new Error('Invalid object key');
  const filename = key.split('/').pop() || 'download';
  const command = new GetObjectCommand({
    Bucket: config.bucket,
    Key: key,
    ResponseContentDisposition: `attachment; filename="${filename.replace(/"/g, '')}"`,
  });
  return getSignedUrl(client, command, { expiresIn: config.presignExpirySeconds });
}

export async function deleteObject(key: string): Promise<void> {
  if (!isSafeKey(key)) throw new Error('Invalid object key');
  await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
}

/** Move (rename) an object by copying then deleting the source. */
export async function moveObject(sourceKey: string, destKey: string): Promise<void> {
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
export async function createFolder(prefix: string): Promise<string> {
  const key = normalizePrefix(prefix);
  if (!key || !isSafeKey(key)) throw new Error('Invalid folder name');
  await client.send(new PutObjectCommand({ Bucket: config.bucket, Key: key, Body: '' }));
  return key;
}

export async function objectExists(key: string): Promise<boolean> {
  if (!isSafeKey(key)) return false;
  try {
    await client.send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }));
    return true;
  } catch {
    return false;
  }
}
