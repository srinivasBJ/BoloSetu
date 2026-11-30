import type { NextFunction, Request, Response } from 'express';

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  name?: string;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

/**
 * Lightweight dependency-free in-memory per-IP rate limiter for Express routes.
 * Intended to protect public endpoints and upstream AI quotas against burst abuse.
 */
export function createRateLimiter(options: RateLimiterOptions) {
  const windowMs = Math.max(1000, options.windowMs);
  const maxRequests = Math.max(1, options.maxRequests);
  const buckets = new Map<string, BucketEntry>();

  const pruneTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
      if (now >= entry.resetAt) {
        buckets.delete(key);
      }
    }
  }, Math.min(windowMs, 60_000));
  pruneTimer.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const current = buckets.get(clientIp);

    if (!current || now >= current.resetAt) {
      if (buckets.size >= 10_000) {
        // Bound memory under distributed IP floods by resetting stale map entries first
        for (const [key, entry] of buckets.entries()) {
          if (now >= entry.resetAt || buckets.size > 8000) {
            buckets.delete(key);
          }
        }
      }
      buckets.set(clientIp, { count: 1, resetAt: now + windowMs });
      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(maxRequests - 1));
      next();
      return;
    }

    current.count += 1;
    const remaining = Math.max(0, maxRequests - current.count);
    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (current.count > maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        success: false,
        error: `Rate limit exceeded${options.name ? ` for ${options.name}` : ''}. Please wait ${retryAfterSec}s and retry.`,
        retryAfterSec,
      });
      return;
    }

    next();
  };
}
