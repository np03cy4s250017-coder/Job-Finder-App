import { describe, expect, it } from 'vitest'

import { serialiseLogLine } from './logger'

const at = new Date('2026-08-22T09:30:00.000Z')

describe('serialiseLogLine', () => {
  it('emits one JSON object per line with the standard envelope', () => {
    const line = serialiseLogLine('info', 'job published', { jobId: 'job-1' }, at)

    expect(JSON.parse(line)).toEqual({
      ts: '2026-08-22T09:30:00.000Z',
      level: 'info',
      msg: 'job published',
      jobId: 'job-1',
    })
    expect(line).not.toContain('\n')
  })

  // This is the test that keeps the no-PII rule true. The pressure to add an
  // email "just for debugging" is constant; this makes it fail loudly.
  it('drops personal data even when a caller passes it explicitly', () => {
    const line = serialiseLogLine(
      'error',
      'sign-in failed',
      {
        userId: 'user-1',
        email: 'someone@example.com',
        password: 'hunter2',
        coverLetter: 'Dear hiring manager',
        resumeUrl: 'https://example.com/cv.pdf',
        token: 'abc',
        nested: { email: 'also@example.com', keep: 1 },
      },
      at,
    )
    const parsed: Record<string, unknown> = JSON.parse(line)

    expect(parsed.userId).toBe('user-1')
    expect(parsed).not.toHaveProperty('email')
    expect(parsed).not.toHaveProperty('password')
    expect(parsed).not.toHaveProperty('coverLetter')
    expect(parsed).not.toHaveProperty('resumeUrl')
    expect(parsed).not.toHaveProperty('token')
    expect(parsed.nested).toEqual({ keep: 1 })
  })

  it('serialises an Error into name, message and stack without losing the envelope', () => {
    const line = serialiseLogLine('error', 'boom', { err: new TypeError('bad') }, at)
    const parsed: { err: { name: string; message: string; stack: string } } = JSON.parse(line)

    expect(parsed.err.name).toBe('TypeError')
    expect(parsed.err.message).toBe('bad')
    expect(typeof parsed.err.stack).toBe('string')
  })

  it('survives a value that cannot be serialised', () => {
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic

    expect(() => serialiseLogLine('warn', 'cyclic', { cyclic }, at)).not.toThrow()
  })
})
