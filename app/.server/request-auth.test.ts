import { describe, expect, it } from 'vitest'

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
