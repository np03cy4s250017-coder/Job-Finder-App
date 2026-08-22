import { expect, test } from '@playwright/test'

// The rate limiter is in-process, module-level state shared by every request
// the dev server handles during this Playwright run — including the real
// sign-ins in product-journeys.spec.ts. A distinct X-Forwarded-For value
// gives this spec its own 'signin-ip' bucket so it cannot consume budget
// that another spec's real sign-in needs, regardless of file run order.
const RATE_LIMIT_SPEC_IP = '203.0.113.77'

test('the sixth sign-in attempt is rejected before any password is checked', async ({ request }) => {
  const attempt = async () =>
    request.post('/sign-in', {
      headers: { 'X-Forwarded-For': RATE_LIMIT_SPEC_IP },
      form: { email: 'nobody@devjobs.local', password: 'WrongPassword!1', csrf: 'x' },
      maxRedirects: 0,
      failOnStatusCode: false,
    })

  const statuses: number[] = []
  for (let index = 0; index < 6; index += 1) statuses.push((await attempt()).status())

  expect(statuses.at(-1)).toBe(429)
})
