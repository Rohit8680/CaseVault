import Redis from 'ioredis';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

/**
 * Unified cache/token/lock store.
 * - Production: MUST use real Redis (`ioredis`) via REDIS_URL.
 * - Dev/Test: Supports explicit REDIS_MODE=memory fallback so local Windows setups
 *   without Docker/Redis still exercise single-use GETDEL, SET NX locks & rate limits.
 */
class MemoryRedisAdapter {
  constructor() {
    this.store = new Map(); // key -> { value, expiresAt }
  }

  _purgeIfExpired(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt && entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return null;
    }
    return entry;
  }

  async setEx(key, ttlSeconds, value) {
    this.store.set(key, { value: String(value), expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async getDel(key) {
    const entry = this._purgeIfExpired(key);
    if (!entry) return null;
    this.store.delete(key);
    return entry.value;
  }

  async setLock(key, value, ttlMs) {
    if (this._purgeIfExpired(key)) return false;
    this.store.set(key, { value: String(value), expiresAt: Date.now() + ttlMs });
    return true;
  }

  async releaseLock(key, value) {
    const entry = this._purgeIfExpired(key);
    if (entry && entry.value === String(value)) {
      this.store.delete(key);
    }
  }

  async incrWithExpiry(key, windowSeconds) {
    const existing = this._purgeIfExpired(key);
    if (!existing) {
      const expiresAt = Date.now() + windowSeconds * 1000;
      this.store.set(key, { value: '1', expiresAt });
      return { count: 1, ttlSeconds: windowSeconds };
    }
    const next = Number(existing.value) + 1;
    existing.value = String(next);
    const ttlSeconds = Math.max(1, Math.ceil((existing.expiresAt - Date.now()) / 1000));
    return { count: next, ttlSeconds };
  }

  async ping() {
    return 'PONG';
  }

  async quit() {
    this.store.clear();
  }
}

class IoRedisAdapter {
  constructor(url) {
    this.client = new Redis(url, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
    });
    this.client.on('error', (err) => {
      logger.error('Redis error', { error: err.message });
    });
  }

  async setEx(key, ttlSeconds, value) {
    await this.client.set(key, String(value), 'EX', ttlSeconds);
  }

  async getDel(key) {
    return this.client.getdel(key);
  }

  async setLock(key, value, ttlMs) {
    const res = await this.client.set(key, String(value), 'PX', ttlMs, 'NX');
    return res === 'OK';
  }

  async releaseLock(key, value) {
    // Atomic check-and-delete Lua script so we never release another worker's lock
    const script = `
      if redis.call("GET", KEYS[1]) == ARGV[1] then
        return redis.call("DEL", KEYS[1])
      else
        return 0
      end
    `;
    await this.client.eval(script, 1, key, String(value));
  }

  async incrWithExpiry(key, windowSeconds) {
    const script = `
      local count = redis.call("INCR", KEYS[1])
      if count == 1 then
        redis.call("EXPIRE", KEYS[1], tonumber(ARGV[1]))
      end
      local ttl = redis.call("TTL", KEYS[1])
      return { count, ttl }
    `;
    const [count, ttl] = await this.client.eval(script, 1, key, String(windowSeconds));
    return { count: Number(count), ttlSeconds: Math.max(1, Number(ttl)) };
  }

  async ping() {
    return this.client.ping();
  }

  async quit() {
    await this.client.quit();
  }
}

let storeInstance = null;

export function getRedisStore() {
  if (storeInstance) return storeInstance;
  if (env.REDIS_MODE === 'memory') {
    logger.warn('REDIS_MODE=memory active (dev/test only — single-process memory store).');
    storeInstance = new MemoryRedisAdapter();
  } else {
    storeInstance = new IoRedisAdapter(env.REDIS_URL);
  }
  return storeInstance;
}

export async function closeRedis() {
  if (storeInstance) {
    await storeInstance.quit();
    storeInstance = null;
  }
}
