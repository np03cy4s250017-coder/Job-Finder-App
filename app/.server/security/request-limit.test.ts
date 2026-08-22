import { describe, expect, it } from 'vitest'

import { clientIp } from './request-limit'

describe('clientIp', () => {
  it('takes the first entry of X-Forwarded-For, which the platform proxy sets', () => {
    const request = new Request('https://devjobs.test/sign-in', {
      headers: { 'X-Forwarded-For': '203.0.113.5, 10.0.0.1, 10.0.0.2' },
    })

    expect(clientIp(request)).toBe('203.0.113.5')
  })

  it('falls back to a constant when the header is absent, rather than to a per-request value', () => {
    const request = new Request('https://devjobs.test/sign-in')

    // A unique fallback per request would make every attacker their own bucket
    // and disable the limiter entirely.
    expect(clientIp(request)).toBe('unknown')
  })
})
