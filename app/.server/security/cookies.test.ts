import { describe, expect, it } from 'vitest'

import { requestUsesSecureCookies } from './cookies'

describe('secure cookie policy', () => {
  it('uses secure cookies for HTTPS requests and every production request', () => {
    expect(requestUsesSecureCookies(new Request('https://jobs.example.com'), 'development')).toBe(true)
    expect(requestUsesSecureCookies(new Request('http://internal-service'), 'production')).toBe(true)
  })

  it('allows HTTP cookies only for local development and tests', () => {
    expect(requestUsesSecureCookies(new Request('http://localhost:5173'), 'development')).toBe(false)
    expect(requestUsesSecureCookies(new Request('http://localhost:4199'), 'test')).toBe(false)
  })
})
