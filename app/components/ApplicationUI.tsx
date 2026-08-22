import {
  ArrowLeft,
  BriefcaseBusiness,
  CalendarClock,
  Link as LinkIcon,
  MapPin,
  Send,
} from 'lucide-react'
import { useId } from 'react'
import { Form, Link } from 'react-router'

import type { ApplicationStatus, Job } from '../domain'
import { StatusBadge } from './Feedback'
import { CompanyMark, formatJobDate } from './JobResults'

export interface ApplicationFormErrors {
  readonly resumeUrl?: string
  readonly coverLetter?: string
  readonly consent?: string
  readonly form?: string
}

export interface ApplicationFormPanelProps {
  readonly job: Job
  readonly action?: string
  readonly errors?: ApplicationFormErrors
  readonly pending?: boolean
  readonly defaultCoverLetter?: string
  readonly defaultResumeUrl?: string
  readonly csrfToken?: string
}

function ErrorText({ id, message }: { readonly id: string; readonly message?: string }) {
  return message ? <p className="field-error" id={id}>{message}</p> : null
}

export function ApplicationFormPanel({
  job,
  action,
  errors = {},
  pending = false,
  defaultCoverLetter = '',
  defaultResumeUrl = '',
  csrfToken,
}: ApplicationFormPanelProps) {
  const id = useId()
  return (
    <main id="main" className="page-shell application-form-page" tabIndex={-1}>
      <Link className="back-link" to={`/jobs/${job.slug}`}><ArrowLeft size={18} aria-hidden="true" /> Back to job</Link>
      <div className="application-form-layout">
        <section className="application-form-panel" aria-labelledby={`${id}-title`}>
          <div className="section-heading">
            <div>
              <p className="eyebrow">Application</p>
              <h1 id={`${id}-title`}>Apply for {job.title}</h1>
              <p>Your profile details are shared only with {job.company}.</p>
            </div>
          </div>
          {errors.form ? <p className="form-alert" role="alert">{errors.form}</p> : null}

          <Form className="application-form" method="post" action={action}>
            {csrfToken ? <input type="hidden" name="csrf" value={csrfToken} /> : null}
            <input type="hidden" name="jobId" value={job.id} />

            <div className="field">
              <label htmlFor={`${id}-resume-url`}>Resume or portfolio URL <span className="optional-label">Optional</span></label>
              <div className="input-icon">
                <LinkIcon size={19} aria-hidden="true" />
                <input
                  id={`${id}-resume-url`}
                  name="resumeUrl"
                  type="url"
                  inputMode="url"
                  autoComplete="url"
                  defaultValue={defaultResumeUrl}
                  placeholder="https://example.com/resume"
                  aria-invalid={Boolean(errors.resumeUrl)}
                  aria-describedby={errors.resumeUrl ? `${id}-resume-url-help ${id}-resume-url-error` : `${id}-resume-url-help`}
                />
              </div>
              <p id={`${id}-resume-url-help`} className="field-help">Use a public, view-only link. File uploads are not accepted.</p>
              <ErrorText id={`${id}-resume-url-error`} message={errors.resumeUrl} />
            </div>

            <div className="field">
              <label htmlFor={`${id}-cover-letter`}>Cover letter</label>
              <textarea
                id={`${id}-cover-letter`}
                name="coverLetter"
                rows={7}
                minLength={20}
                maxLength={4000}
                defaultValue={defaultCoverLetter}
                placeholder="Briefly describe why this role is a strong fit."
                required
                aria-invalid={Boolean(errors.coverLetter)}
                aria-describedby={errors.coverLetter ? `${id}-cover-letter-help ${id}-cover-letter-error` : `${id}-cover-letter-help`}
              />
              <p id={`${id}-cover-letter-help`} className="field-help">Use at least 20 characters and focus on the experience most relevant to this role.</p>
              <ErrorText id={`${id}-cover-letter-error`} message={errors.coverLetter} />
            </div>

            <label className="consent-control">
              <input
                type="checkbox"
                name="consent"
                value="1"
                required
                aria-invalid={Boolean(errors.consent)}
                aria-describedby={errors.consent ? `${id}-consent-error` : undefined}
              />
              <span>I confirm that this application is accurate and may be shared with {job.company}.</span>
            </label>
            <ErrorText id={`${id}-consent-error`} message={errors.consent} />

            <div className="form-actions">
              <button className="button button--primary" type="submit" disabled={pending}>
                <Send size={18} aria-hidden="true" />
                {pending ? 'Submitting...' : 'Submit application'}
              </button>
              <Link className="button button--quiet" to={`/jobs/${job.slug}`}>Cancel</Link>
            </div>
          </Form>
        </section>

        <aside className="application-job-summary" aria-label="Job summary">
          <CompanyMark company={job.company} logoUrl={job.companyLogoUrl} />
          <div><p className="eyebrow">You are applying to</p><h2>{job.title}</h2><p>{job.company}</p></div>
          <dl>
            <div><dt><MapPin size={17} aria-hidden="true" /> Location</dt><dd>{job.location}</dd></div>
            <div><dt><BriefcaseBusiness size={17} aria-hidden="true" /> Arrangement</dt><dd>{job.workMode}, {job.type}</dd></div>
          </dl>
        </aside>
      </div>
    </main>
  )
}

export interface ApplicationSummary {
  readonly id: string
  readonly jobId: string
  readonly jobSlug: string
  readonly jobTitle: string
  readonly company: string
  readonly companyLogoUrl?: string | null
  readonly status: ApplicationStatus
  readonly submittedAt: string
  readonly updatedAt: string
}

export interface ApplicationListProps {
  readonly applications: readonly ApplicationSummary[]
  readonly onWithdraw?: (application: ApplicationSummary) => void
}

export function ApplicationList({ applications, onWithdraw }: ApplicationListProps) {
  return (
    <div className="data-table-wrap">
      <table className="data-table application-table">
        <caption className="visually-hidden">Your job applications</caption>
        <thead><tr><th scope="col">Role</th><th scope="col">Submitted</th><th scope="col">Updated</th><th scope="col">Status</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
        <tbody>
          {applications.map((application) => (
            <tr key={application.id}>
              <td data-label="Role">
                <div className="table-role"><CompanyMark company={application.company} logoUrl={application.companyLogoUrl ?? null} /><span><Link to={`/applications/${application.id}`}>{application.jobTitle}</Link><small>{application.company}</small></span></div>
              </td>
              <td data-label="Submitted"><time dateTime={application.submittedAt}>{formatJobDate(application.submittedAt.slice(0, 10))}</time></td>
              <td data-label="Updated"><time dateTime={application.updatedAt}>{formatJobDate(application.updatedAt.slice(0, 10))}</time></td>
              <td data-label="Status"><StatusBadge status={application.status} /></td>
              <td className="data-table__actions">
                <Link className="button button--quiet" to={`/applications/${application.id}`}>View</Link>
                {onWithdraw && !['hired', 'rejected', 'withdrawn'].includes(application.status) ? (
                  <button className="text-action text-action--danger" type="button" onClick={() => onWithdraw(application)}>Withdraw</button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export interface ApplicationTimelineEvent {
  readonly id: string
  readonly status: ApplicationStatus
  readonly occurredAt: string
  readonly note?: string | null
}

export function ApplicationTimeline({ events }: { readonly events: readonly ApplicationTimelineEvent[] }) {
  return (
    <ol className="application-timeline">
      {events.map((event, index) => (
        <li key={event.id} className={index === 0 ? 'application-timeline__item application-timeline__item--current' : 'application-timeline__item'}>
          <span className="application-timeline__marker" aria-hidden="true" />
          <div><StatusBadge status={event.status} /><p><CalendarClock size={15} aria-hidden="true" /><time dateTime={event.occurredAt}>{formatJobDate(event.occurredAt.slice(0, 10))}</time></p>{event.note ? <p>{event.note}</p> : null}</div>
        </li>
      ))}
    </ol>
  )
}
