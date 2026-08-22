import { describe, expect, it } from 'vitest'

import { parsePublicResumeUrl } from './resume'

describe('public resume URLs', () => {
  it('normalizes a public HTTPS URL and treats an empty value as omitted', () => {
    expect(parsePublicResumeUrl(' https://example.com/candidate/resume ')).toEqual({
      value: 'https://example.com/candidate/resume',
    })
    expect(parsePublicResumeUrl('')).toEqual({ value: null })
    expect(parsePublicResumeUrl(null)).toEqual({ value: null })
  })

  it.each([
    'http://example.com/resume',
    'https://localhost/resume',
    'https://files.localhost/resume',
    'https://intranet.local/resume',
    'https://127.0.0.1/resume',
    'https://[::1]/resume',
    'https://user:secret@example.com/resume',
    'not-a-url',
  ])('rejects a non-public or unsafe URL: %s', (value) => {
    expect(parsePublicResumeUrl(value).error).toBeDefined()
  })

  it('rejects non-string form values and excessive input', () => {
    expect(parsePublicResumeUrl(new Blob()).error).toBeDefined()
    expect(parsePublicResumeUrl(`https://example.com/${'a'.repeat(2_000)}`).error).toBeDefined()
  })
})
