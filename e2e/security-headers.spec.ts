import { expect, test } from '@playwright/test'

const REQUIRED = [
  "default-src 'self'",
  "script-src 'self' 'nonce-",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
]

// A seeded job detail page: the only page in the app that renders an inline
// script (the JSON-LD block in app/routes/job-detail.tsx). If the nonce does
// not reach that block, or the CSP is not applied on this route, this is
// where it shows up.
const SEEDED_JOB_PATH = '/jobs/senior-react-engineer-everest-systems'

// Error and 404 responses are included deliberately: they are exactly the paths
// where header logic gets skipped.
for (const path of ['/jobs', '/sign-in', '/definitely-not-a-real-page', SEEDED_JOB_PATH]) {
  test(`sends a complete CSP on ${path}`, async ({ request }) => {
    const response = await request.get(path, { failOnStatusCode: false })
    const csp = response.headers()['content-security-policy'] ?? ''

    for (const directive of REQUIRED) expect(csp).toContain(directive)
    expect(response.headers()['strict-transport-security']).toBeTruthy()
  })
}

test('hydrates with no CSP violation in the console', async ({ page }) => {
  const violations: string[] = []
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text())
  })

  await page.goto('/jobs')
  await page.waitForLoadState('networkidle')

  expect(violations).toEqual([])
})

test('hydrates the job detail page (inline JSON-LD script) with no CSP violation', async ({
  page,
}) => {
  const violations: string[] = []
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) violations.push(message.text())
  })

  await page.goto(SEEDED_JOB_PATH)
  await page.waitForLoadState('networkidle')

  expect(violations).toEqual([])

  // The JSON-LD block should exist. Its CSP-relevant nonce attribute is
  // asserted server-side below rather than through the DOM: Chromium hides
  // the `nonce` content attribute from getAttribute() once a node is
  // connected to the document (the CSP3 nonce-hiding mitigation), so reading
  // it back from a hydrated element always yields "" regardless of what the
  // server actually sent. The absence of a console violation above is what
  // proves the nonce reached the element and matched the CSP header.
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(1)

  const response = await page.request.get(SEEDED_JOB_PATH)
  const html = await response.text()
  const cspNonceMatch = /'nonce-([^']+)'/.exec(response.headers()['content-security-policy'] ?? '')
  expect(cspNonceMatch).not.toBeNull()
  expect(html).toContain(
    `<script type="application/ld+json" nonce="${cspNonceMatch?.[1]}"`,
  )
})
