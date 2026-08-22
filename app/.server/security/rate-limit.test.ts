import { describe, expect, it } from 'vitest'

import { createRateLimiter } from './rate-limit'

const base = new Date('2026-08-22T10:00:00Z')
const at = (offsetMs: number): Date => new Date(base.getTime() + offsetMs)

describe('createRateLimiter', () => {
  it('allows exactly the bucket limit and rejects the next attempt', () => {
    const limiter = createRateLimiter({})

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(limiter.check('signin', 'ip:1|a@b.c', at(attempt * 1_000)).allowed).toBe(true)
    }

    const rejected = limiter.check('signin', 'ip:1|a@b.c', at(5_000))
    expect(rejected.allowed).toBe(false)
    if (!rejected.allowed) expect(rejected.retryAfterSeconds).toBeGreaterThan(0)
  })

  it('reports how long the caller must wait, rounded up to whole seconds', () => {
    const limiter = createRateLimiter({})
    for (let attempt = 0; attempt < 5; attempt += 1) limiter.check('signin', 'k', at(0))

    const rejected = limiter.check('signin', 'k', at(60_000))
    expect(rejected.allowed).toBe(false)
    // 15 minute window, five attempts at t=0, so the window frees at t=900s.
    if (!rejected.allowed) expect(rejected.retryAfterSeconds).toBe(840)
  })

  it('frees the window once the oldest attempt falls outside it', () => {
    const limiter = createRateLimiter({})
    for (let attempt = 0; attempt < 5; attempt += 1) limiter.check('signin', 'k', at(0))

    expect(limiter.check('signin', 'k', at(15 * 60_000 + 1)).allowed).toBe(true)
  })

  it('keeps buckets independent', () => {
    const limiter = createRateLimiter({})
    for (let attempt = 0; attempt < 5; attempt += 1) limiter.check('signin', 'k', at(0))

    expect(limiter.check('register', 'k', at(0)).allowed).toBe(true)
  })

  // Without this bound the limiter is itself a memory-exhaustion vector: the
  // key space is client-controlled.
  it('evicts the least recently used key rather than growing without limit', () => {
    const limiter = createRateLimiter({ maxKeys: 2 })

    limiter.check('signin', 'a', at(0))
    limiter.check('signin', 'b', at(1_000))
    limiter.check('signin', 'c', at(2_000))

    expect(limiter.size()).toBe(2)
    // 'a' was evicted, so it starts a fresh window.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(limiter.check('signin', 'a', at(3_000)).allowed).toBe(true)
    }
  })
})
