import { ArrowLeft, ExternalLink } from 'lucide-react'
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router'
import { data, Form, Link, useActionData, useLoaderData } from 'react-router'

import { formatStatusLabel, StatusBadge } from '../components'
import { availableApplicationTransitions, type ApplicationStatus } from '../domain'
import { parsePublicResumeUrl } from '../domain'
import { getRuntimeEnv } from '../.server/env'
import { requireViewer } from '../.server/request-auth'
import { getRuntimeServices } from '../.server/runtime'
import { requireValidCsrf } from '../.server/security/csrf'
import { ServiceError } from '../.server/services'
import { useRootData } from '../root'

async function employerApplication(request: Request, applicationId: string | undefined) {
  if (!applicationId) throw new Response('Application was not found.', { status: 404 })
  const viewer = await requireViewer(request, ['employer', 'admin'])
  const runtime = await getRuntimeServices()
  const application = (await runtime.employer.listApplicantsAcrossOwnedJobs(viewer.id)).find(
    ({ id }) => id === applicationId,
  )
  if (application === undefined) throw new Response('Application was not found.', { status: 404 })
  return { viewer, runtime, application }
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { application } = await employerApplication(request, params.applicationId)
  return {
    application: {
      ...application,
      resumeUrl: parsePublicResumeUrl(application.resumeUrl).value,
    },
  }
}

export async function action({ request, params }: ActionFunctionArgs) {
  const form = await request.formData()
  await requireValidCsrf(request, form, getRuntimeEnv().sessionSecret)
  const { viewer, runtime, application } = await employerApplication(request, params.applicationId)
  const status = form.get('status')
  const note = form.get('note')
  if (typeof status !== 'string') {
    return data({ ok: false as const, error: 'Choose a new application status.' }, { status: 400 })
  }

  try {
    await runtime.employer.transitionApplication(
      viewer.id,
      application.id,
      status as ApplicationStatus,
      typeof note === 'string' ? note : undefined,
    )
    return { ok: true as const, message: 'Application status updated.' }
  } catch (error) {
    if (error instanceof ServiceError || error instanceof Error) {
      return data({ ok: false as const, error: error.message }, { status: 409 })
    }
    throw error
  }
}

export default function EmployerApplicationRoute() {
  const { application } = useLoaderData<typeof loader>()
  const { csrfToken } = useRootData()
  const actionData = useActionData<typeof action>()
  const transitions = availableApplicationTransitions(application.status, 'employer')

  return (
    <main id="main" className="page-shell applicant-detail-page" tabIndex={-1}>
      <title>{application.candidate.name} application | DevJobs</title>
      <Link className="back-link" to={`/employer/jobs/${application.job.id}`}>
        <ArrowLeft size={18} aria-hidden="true" /> Back to applicants
      </Link>

      <header className="applicant-detail-header">
        <div>
          <p className="eyebrow">Candidate application</p>
          <h1>{application.candidate.name}</h1>
          <p>{application.job.title}</p>
        </div>
        <StatusBadge status={application.status} />
      </header>

      {actionData ? (
        <p className={actionData.ok ? 'notice notice--success' : 'form-alert'} role="status">
          {actionData.ok ? actionData.message : actionData.error}
        </p>
      ) : null}

      <div className="applicant-detail-layout">
        <article className="applicant-copy">
          <section>
            <h2>Cover letter</h2>
            <p>{application.coverLetter}</p>
          </section>
          {application.resumeUrl ? (
            <section>
              <h2>Resume</h2>
              <a className="button button--secondary" href={application.resumeUrl} target="_blank" rel="noreferrer">
                Open resume <ExternalLink size={17} aria-hidden="true" />
              </a>
            </section>
          ) : null}
        </article>

        <aside className="review-panel" aria-labelledby="review-heading">
          <h2 id="review-heading">Move candidate</h2>
          {transitions.length === 0 ? (
            <p>This application is in a final state.</p>
          ) : (
            <Form className="review-form" method="post">
              <input type="hidden" name="csrf" value={csrfToken} />
              <div className="field">
                <label htmlFor="review-status">New status</label>
                <select id="review-status" name="status" defaultValue={transitions[0]}>
                  {transitions.map((status) => (
                    <option key={status} value={status}>{formatStatusLabel(status)}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="review-note">Internal note <span className="optional-label">Optional</span></label>
                <textarea id="review-note" name="note" rows={4} maxLength={2000} />
              </div>
              <button className="button button--primary button--full" type="submit">Update status</button>
            </Form>
          )}
        </aside>
      </div>
    </main>
  )
}
