import { ArrowLeft, Eye, Lock, Send } from 'lucide-react'
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router'
import { data, Form, Link, useActionData, useLoaderData, useNavigation } from 'react-router'

import { formatJobSalary, formatStatusLabel, PageState, StatusBadge } from '../components'
import { availableApplicationTransitions, type ApplicationStatus } from '../domain'
import { getRuntimeEnv } from '../.server/env'
import { requireViewer } from '../.server/request-auth'
import { getRuntimeServices } from '../.server/runtime'
import { requireValidCsrf } from '../.server/security/csrf'
import { ServiceError } from '../.server/services'
import { useRootData } from '../root'

async function jobWorkspace(request: Request, jobId: string | undefined) {
  if (!jobId) throw new Response('Job was not found.', { status: 404 })
  const viewer = await requireViewer(request, ['employer', 'admin'])
  const runtime = await getRuntimeServices()
  const companies = await runtime.employer.listCompanies(viewer.id)
  const jobGroups = await Promise.all(
    companies.map(async (company) => ({
      company,
      jobs: await runtime.employer.listJobs(viewer.id, company.id),
    })),
  )
  const match = jobGroups
    .flatMap(({ company, jobs }) => jobs.map((job) => ({ company, job })))
    .find(({ job }) => job.id === jobId)
  if (match === undefined) throw new Response('Job was not found.', { status: 404 })
  return { viewer, runtime, ...match }
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { viewer, runtime, company, job } = await jobWorkspace(request, params.jobId)
  const applicants = await runtime.employer.listApplicants(viewer.id, job.id)
  return { company, job, applicants }
}

export async function action({ request, params }: ActionFunctionArgs) {
  const form = await request.formData()
  await requireValidCsrf(request, form, getRuntimeEnv().sessionSecret)
  const { viewer, runtime, job } = await jobWorkspace(request, params.jobId)
  const intent = form.get('intent')

  try {
    if (intent === 'publish') {
      await runtime.employer.publishJob(viewer.id, job.id)
      return { ok: true as const, message: 'The job is now live.' }
    }
    if (intent === 'close') {
      await runtime.employer.closeJob(viewer.id, job.id)
      return { ok: true as const, message: 'The job is closed to new applications.' }
    }
    if (intent === 'transition') {
      const applicationId = form.get('applicationId')
      const status = form.get('status')
      const note = form.get('note')
      if (typeof applicationId !== 'string' || typeof status !== 'string') {
        return data({ ok: false as const, error: 'Choose an application and status.' }, { status: 400 })
      }
      await runtime.employer.transitionApplication(
        viewer.id,
        applicationId,
        status as ApplicationStatus,
        typeof note === 'string' ? note : undefined,
      )
      return { ok: true as const, message: 'Application status updated.' }
    }
    return data({ ok: false as const, error: 'Unknown job action.' }, { status: 400 })
  } catch (error) {
    if (error instanceof ServiceError || error instanceof Error) {
      return data({ ok: false as const, error: error.message }, { status: 409 })
    }
    throw error
  }
}

export default function EmployerJobRoute() {
  const { company, job, applicants } = useLoaderData<typeof loader>()
  const { csrfToken } = useRootData()
  const actionData = useActionData<typeof action>()
  const navigation = useNavigation()

  return (
    <main id="main" className="page-shell manage-job-page" tabIndex={-1}>
      <title>{job.title} | {company.name} hiring workspace</title>
      <Link className="back-link" to="/employer">
        <ArrowLeft size={18} aria-hidden="true" /> Back to hiring workspace
      </Link>

      <header className="manage-job-header">
        <div>
          <p className="eyebrow">{company.name}</p>
          <h1>{job.title}</h1>
          <p>{job.location} / {job.workMode} / {formatJobSalary(job)}</p>
        </div>
        <StatusBadge status={job.status} />
      </header>

      {actionData ? (
        <p className={actionData.ok ? 'notice notice--success' : 'form-alert'} role="status">
          {actionData.ok ? actionData.message : actionData.error}
        </p>
      ) : null}

      <div className="manage-job-actions">
        <Link className="button button--quiet" to={`/jobs/${job.slug}`}>
          <Eye size={18} aria-hidden="true" /> Preview listing
        </Link>
        {job.status === 'draft' ? (
          <Form method="post">
            <input type="hidden" name="csrf" value={csrfToken} />
            <button className="button button--primary" type="submit" name="intent" value="publish" disabled={navigation.state === 'submitting'}>
              <Send size={18} aria-hidden="true" /> Publish job
            </button>
          </Form>
        ) : null}
        {job.status === 'published' ? (
          <Form method="post">
            <input type="hidden" name="csrf" value={csrfToken} />
            <button className="button button--danger" type="submit" name="intent" value="close" disabled={navigation.state === 'submitting'}>
              <Lock size={18} aria-hidden="true" /> Close job
            </button>
          </Form>
        ) : null}
      </div>

      <section className="dashboard-section" aria-labelledby="applicants-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Applicant pipeline</p>
            <h2 id="applicants-heading">Applicants ({applicants.length})</h2>
          </div>
        </div>

        {applicants.length === 0 ? (
          <PageState
            kind="empty"
            title="No applications yet"
            message="New applications will appear here as candidates submit them."
          />
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <caption className="visually-hidden">Applicants for {job.title}</caption>
              <thead>
                <tr><th scope="col">Candidate</th><th scope="col">Current status</th><th scope="col">Update status</th></tr>
              </thead>
              <tbody>
                {applicants.map((applicant) => {
                  const transitions = availableApplicationTransitions(applicant.status, 'employer')
                  return (
                  <tr key={applicant.id}>
                    <td data-label="Candidate">
                      <div className="candidate-cell">
                        <span className="candidate-avatar" aria-hidden="true">
                          {applicant.candidate.name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2)}
                        </span>
                        <span><strong>{applicant.candidate.name}</strong><small>{applicant.candidate.email}</small></span>
                      </div>
                    </td>
                    <td data-label="Current status"><StatusBadge status={applicant.status} /></td>
                    <td data-label="Update status">
                      {transitions.length === 0 ? <span className="muted-copy">No further actions</span> : (
                        <Form className="inline-status-form" method="post">
                          <input type="hidden" name="csrf" value={csrfToken} />
                          <input type="hidden" name="applicationId" value={applicant.id} />
                          <label>
                            <span className="visually-hidden">New status for {applicant.candidate.name}</span>
                            <select name="status" defaultValue={transitions[0]}>
                              {transitions.map((status) => (
                                <option key={status} value={status}>{formatStatusLabel(status)}</option>
                              ))}
                            </select>
                          </label>
                          <button className="button button--quiet" type="submit" name="intent" value="transition">Update</button>
                        </Form>
                      )}
                    </td>
                  </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  )
}
