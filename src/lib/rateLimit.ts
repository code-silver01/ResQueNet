interface Bucket {
  count: number;
  resetAt: number;
}

const globalForRate = globalThis as unknown as {
  __resqnetRateBuckets?: Map<string, Bucket>;
};

const buckets = (globalForRate.__resqnetRateBuckets ??= new Map<string, Bucket>());

/**
 * Simple sliding-window rate limiter.
 * Default allows 60 requests per 10 seconds per device/IP key (1s polling = 10 req/10s).
 */
export function checkRateLimit(key: string, maxRequests = 60, windowMs = 10_000): boolean {
  const now = Date.now();
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= maxRequests) {
    return false;
  }
  existing.count += 1;
  return true;
}
