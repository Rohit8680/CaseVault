import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

const KEY_REGEX = /^[a-z0-9/_-]{8,120}\.pdf$/;

function assertSafeKey(storageKey) {
  if (!KEY_REGEX.test(storageKey) || storageKey.includes('..')) {
    throw new AppError(400, 'INVALID_STORAGE_KEY', 'Unsafe storage object key rejected.');
  }
}

export function generateRandomPdfKey(prefix = 'docs') {
  const safePrefix = prefix.replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'docs';
  return `${safePrefix}/${crypto.randomUUID()}.pdf`;
}

class LocalStorageAdapter {
  constructor(baseDir) {
    this.baseDir = path.resolve(baseDir);
  }

  _resolve(storageKey) {
    assertSafeKey(storageKey);
    const fullPath = path.resolve(this.baseDir, storageKey);
    if (!fullPath.startsWith(this.baseDir + path.sep)) {
      throw new AppError(400, 'INVALID_STORAGE_KEY', 'Path traversal attempt blocked.');
    }
    return fullPath;
  }

  async put(storageKey, buffer) {
    const fullPath = this._resolve(storageKey);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, buffer);
    return { storageKey, provider: 'LOCAL' };
  }

  async getBuffer(storageKey) {
    const fullPath = this._resolve(storageKey);
    return fs.readFile(fullPath);
  }

  getReadStream(storageKey) {
    const fullPath = this._resolve(storageKey);
    return createReadStream(fullPath);
  }

  async deleteIfExists(storageKey) {
    const fullPath = this._resolve(storageKey);
    try {
      await fs.unlink(fullPath);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }
}

// Placeholder S3-compatible interface for production cloud buckets (swap AWS SDK / R2 client here)
class S3StorageAdapter {
  async put() {
    throw new AppError(501, 'S3_NOT_CONFIGURED', 'Configure S3/R2 SDK adapter for STORAGE_PROVIDER=s3.');
  }
  async getBuffer() {
    throw new AppError(501, 'S3_NOT_CONFIGURED', 'Configure S3/R2 SDK adapter for STORAGE_PROVIDER=s3.');
  }
  getReadStream() {
    throw new AppError(501, 'S3_NOT_CONFIGURED', 'Configure S3/R2 SDK adapter for STORAGE_PROVIDER=s3.');
  }
  async deleteIfExists() {
    throw new AppError(501, 'S3_NOT_CONFIGURED', 'Configure S3/R2 SDK adapter for STORAGE_PROVIDER=s3.');
  }
}

export const storage =
  env.STORAGE_PROVIDER === 's3' ? new S3StorageAdapter() : new LocalStorageAdapter(env.LOCAL_STORAGE_DIR);
