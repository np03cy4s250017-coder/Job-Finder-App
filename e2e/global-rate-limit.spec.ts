import { expect, test } from '@playwright/test'

// The catch-all limiter from spec §1.2, enforced in root middleware. It covers
// the mutating routes that have no bucket of their own — employer job writes,
// application transitions, withdrawals. A distinct X-Forwarded-For keeps this
// spec's bucket disjoint from every other spec's, since the limiter is
// process-wide state shared across the whole run.
test('a flood of state-changing requests is refused by the global limiter', async ({ request }) => {
  const headers = { 'X-Forwarded-For': '198.51.100.77' }

  // Well under the 300/min budget: still allowed (403 from CSRF, not 429).
  const early = await request.post('/actions/save-job', {
    headers,
    form: { jobId: 'x', intent: 'save' },
    maxRedirects: 0,
    failOnStatusCode: false,
  })
  expect(early.status()).not.toBe(429)

  let throttled = 0
  for (let attempt = 0; attempt < 320; attempt += 1) {
    const response = await request.post('/actions/save-job', {
      headers,
      form: { jobId: 'x', intent: 'save' },
      maxRedirects: 0,
      failOnStatusCode: false,
    })
    if (response.status() === 429) {
      throttled += 1
      expect(response.headers()['retry-after']).toBeTruthy()
      break
    }
  }

  expect(throttled).toBe(1)
})
