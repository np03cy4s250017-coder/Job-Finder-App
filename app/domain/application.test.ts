import { describe, expect, it } from 'vitest'

import {
  InvalidApplicationTransitionError,
  assertApplicationTransition,
  availableApplicationTransitions,
  canTransitionApplication,
} from './application'

describe('application state machine', () => {
  it('lets candidates withdraw active applications but not change hiring state', () => {
    expect(canTransitionApplication('submitted', 'withdrawn', 'candidate')).toBe(true)
    expect(canTransitionApplication('submitted', 'reviewing', 'candidate')).toBe(false)
    expect(availableApplicationTransitions('rejected', 'candidate')).toEqual([])
  })

  it('allows only forward employer hiring transitions', () => {
    expect(canTransitionApplication('submitted', 'reviewing', 'employer')).toBe(true)
    expect(canTransitionApplication('interview', 'offer', 'employer')).toBe(true)
    expect(canTransitionApplication('offer', 'submitted', 'employer')).toBe(false)
  })

  it('throws a typed error for an invalid transition', () => {
    expect(() => assertApplicationTransition('hired', 'rejected', 'employer')).toThrow(
      InvalidApplicationTransitionError,
    )
  })
})
