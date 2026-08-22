import { describe, expect, it } from 'vitest'

import { clearSessionCookies, readSessionToken } from './auth'
import { safeReturnTo } from './request-auth'

describe('safeReturnTo', () => {
  it('keeps local paths including query parameters', () => {
    expect(safeReturnTo('/jobs/react?q=typescript')).toBe('/jobs/react?q=typescript')
  })

  it('rejects protocol-relative and absolute redirects', () => {
    expect(safeReturnTo('//attacker.example')).toBe('/jobs')
    expect(safeReturnTo('https://attacker.example')).toBe('/jobs')
  })
})

const attacker = 'A'.repeat(43)
const genuine = 'B'.repeat(43)

describe('readSessionToken cookie precedence', () => {
  it('ignores an unprefixed cookie in secure mode even when it comes first', () => {
    const header = `devjobs_session=${attacker}; __Host-devjobs_session=${genuine}`

    expect(readSessionToken(header, { secure: true })).toBe(genuine)
  })

  it('returns null in secure mode when only the unprefixed cookie is present', () => {
    expect(readSessionToken(`devjobs_session=${attacker}`, { secure: true })).toBeNull()
  })

  it('still accepts the unprefixed cookie in development, where __Host- is impossible', () => {
    expect(readSessionToken(`devjobs_session=${genuine}`, { secure: false })).toBe(genuine)
  })
})

describe('clearSessionCookies', () => {
  it('clears both names so an injected cookie cannot survive sign-out', () => {
    const cleared = clearSessionCookies({ secure: true })

    expect(cleared).toHaveLength(2)
    expect(cleared.some((value) => value.startsWith('__Host-devjobs_session='))).toBe(true)
    expect(cleared.some((value) => value.startsWith('devjobs_session='))).toBe(true)
    expect(cleared.every((value) => value.includes('Max-Age=0'))).toBe(true)
  })
})
