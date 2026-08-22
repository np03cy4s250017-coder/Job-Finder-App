import { describe, expect, it } from 'vitest'

import { issueCsrfToken, requireValidCsrf } from './csrf'

describe('CSRF protection', () => {
  it('accepts a matching form token and signed cookie from the same origin', async () => {
    const issued = await issueCsrfToken(
      new Request('http://localhost:5173/jobs'),
      'test-session-secret-that-is-long-enough',
    )
    const cookie = issued.setCookie?.split(';', 1)[0]
    const form = new FormData()
    form.set('csrf', issued.token)

    await expect(
      requireValidCsrf(
        new Request('http://localhost:5173/actions/save/job-1', {
          method: 'POST',
          headers: { Cookie: cookie ?? '', Origin: 'http://localhost:5173' },
          body: form,
        }),
        form,
        'test-session-secret-that-is-long-enough',
      ),
    ).resolves.toBeUndefined()
  })

  it('rejects missing tokens and cross-origin submissions', async () => {
    const form = new FormData()

    await expect(
      requireValidCsrf(
        new Request('http://localhost:5173/actions/save/job-1', {
          method: 'POST',
          headers: { Origin: 'https://attacker.example' },
          body: form,
        }),
        form,
        'test-session-secret-that-is-long-enough',
      ),
    ).rejects.toMatchObject({ status: 403 })
  })
})
