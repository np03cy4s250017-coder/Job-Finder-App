import { z } from 'zod'

export const APPLICATION_STATUSES = [
  'submitted',
  'reviewing',
  'shortlisted',
  'interview',
  'offer',
  'hired',
  'rejected',
  'withdrawn',
] as const

export const APPLICATION_ACTORS = ['candidate', 'employer'] as const

export const applicationStatusSchema = z.enum(APPLICATION_STATUSES)
export type ApplicationStatus = z.infer<typeof applicationStatusSchema>
export type ApplicationActor = (typeof APPLICATION_ACTORS)[number]

const CANDIDATE_TRANSITIONS: Readonly<Record<ApplicationStatus, readonly ApplicationStatus[]>> = {
  submitted: ['withdrawn'],
  reviewing: ['withdrawn'],
  shortlisted: ['withdrawn'],
  interview: ['withdrawn'],
  offer: ['withdrawn'],
  hired: [],
  rejected: [],
  withdrawn: [],
}

const EMPLOYER_TRANSITIONS: Readonly<Record<ApplicationStatus, readonly ApplicationStatus[]>> = {
  submitted: ['reviewing', 'shortlisted', 'interview', 'rejected'],
  reviewing: ['shortlisted', 'interview', 'rejected'],
  shortlisted: ['interview', 'offer', 'rejected'],
  interview: ['offer', 'rejected'],
  offer: ['hired', 'rejected'],
  hired: [],
  rejected: [],
  withdrawn: [],
}

export class InvalidApplicationTransitionError extends Error {
  readonly from: ApplicationStatus
  readonly to: ApplicationStatus
  readonly actor: ApplicationActor

  constructor(from: ApplicationStatus, to: ApplicationStatus, actor: ApplicationActor) {
    super(`${actor} cannot move an application from ${from} to ${to}`)
    this.name = 'InvalidApplicationTransitionError'
    this.from = from
    this.to = to
    this.actor = actor
  }
}

export function availableApplicationTransitions(
  status: ApplicationStatus,
  actor: ApplicationActor,
): readonly ApplicationStatus[] {
  return actor === 'candidate' ? CANDIDATE_TRANSITIONS[status] : EMPLOYER_TRANSITIONS[status]
}

export function canTransitionApplication(
  from: ApplicationStatus,
  to: ApplicationStatus,
  actor: ApplicationActor,
): boolean {
  return availableApplicationTransitions(from, actor).includes(to)
}

export function assertApplicationTransition(
  from: ApplicationStatus,
  to: ApplicationStatus,
  actor: ApplicationActor,
): void {
  if (!canTransitionApplication(from, to, actor)) {
    throw new InvalidApplicationTransitionError(from, to, actor)
  }
}
