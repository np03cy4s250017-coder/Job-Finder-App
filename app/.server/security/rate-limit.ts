/**
 * In-process sliding-window rate limiting.
 *
 * This is correct for a single instance and costs nothing. It does not survive
 * a restart, and it will not work once a second instance exists — each process
 * would enforce its own share of the limit. The upgrade path is a counter table
 * in libSQL or a shared Redis; do not scale out before taking it.
 */

export type BucketName = 'signin' | 'signin-ip' | 'register' | 'apply' | 'save-job' | 'global'

export const BUCKETS: Readonly<Record<BucketName, { readonly limit: number; readonly windowMs: number }>> =
  Object.freeze({
    signin: { limit: 5, windowMs: 15 * 60_000 },
    'signin-ip': { limit: 20, windowMs: 15 * 60_000 },
    register: { limit: 3, windowMs: 60 * 60_000 },
    apply: { limit: 10, windowMs: 60 * 60_000 },
    'save-job': { limit: 60, windowMs: 60_000 },
    global: { limit: 300, windowMs: 60_000 },
  })

export type RateLimitVerdict =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly retryAfterSeconds: number }

export interface RateLimiter {
  check(bucket: BucketName, identifier: string, now?: Date): RateLimitVerdict
  size(): number
}

const DEFAULT_MAX_KEYS = 20_000

export function createRateLimiter(options: { readonly maxKeys?: number } = {}): RateLimiter {
  const maxKeys = options.maxKeys ?? DEFAULT_MAX_KEYS
  // Map preserves insertion order, so re-inserting on touch gives LRU for free.
  const windows = new Map<string, number[]>()

  return {
    check(bucket, identifier, now = new Date()) {
      const { limit, windowMs } = BUCKETS[bucket]
      const at = now.getTime()
      const key = `${bucket}:${identifier}`
      const cutoff = at - windowMs

      const previous = windows.get(key) ?? []
      const recent = previous.filter((stamp) => stamp > cutoff)

      if (recent.length >= limit) {
        windows.delete(key)
        windows.set(key, recent)
        const oldest = recent[0] ?? at
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - at) / 1_000)),
        }
      }

      recent.push(at)
      windows.delete(key)
      windows.set(key, recent)

      while (windows.size > maxKeys) {
        const oldestKey = windows.keys().next().value
        if (oldestKey === undefined) break
        windows.delete(oldestKey)
      }

      return { allowed: true }
    },

    size: () => windows.size,
  }
}
