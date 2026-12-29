import { getRedisStore } from '../config/redis.js';
import { tooMany } from '../utils/AppError.js';

export function rateLimit({ scope, max, windowSeconds, keyFn }) {
  return async (req, res, next) => {
    try {
      const store = getRedisStore();
      const rawKey = keyFn ? keyFn(req) : req.ip || req.socket?.remoteAddress || 'unknown';
      const redisKey = `rl:${scope}:${String(rawKey).slice(0, 120)}`;
      const { count, ttlSeconds } = await store.incrWithExpiry(redisKey, windowSeconds);

      res.setHeader('X-RateLimit-Limit', String(max));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - count)));

      if (count > max) {
        res.setHeader('Retry-After', String(ttlSeconds));
        return next(tooMany(`Rate limit exceeded for ${scope}. Try again in ${ttlSeconds}s.`));
      }
      return next();
    } catch (err) {
      // Fail open only if cache hiccups? Better to surface log & continue cautiously for non-auth
      return next(err);
    }
  };
}
