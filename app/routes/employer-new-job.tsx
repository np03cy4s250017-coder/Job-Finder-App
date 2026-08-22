import { ArrowLeft, Eye, Save } from 'lucide-react'
import { z } from 'zod'
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router'
import { data, Form, Link, redirect, useActionData, useLoaderData, useNavigation } from 'react-router'

import { JOB_LEVELS, JOB_TYPES, WORK_MODES } from '../domain'
import { getRuntimeEnv } from '../.server/env'
import { requireViewer } from '../.server/request-auth'
import { getRuntimeServices } from '../.server/runtime'
import { requireValidCsrf } from '../.server/security/csrf'
import { createEmployerJobSchema, ServiceError } from '../.server/services'
import { useRootData } from '../root'

async function employerCompany(request: Request) {
  const viewer = await requireViewer(request, ['employer', 'admin'])
  const runtime = await getRuntimeServices()
  const company = (await runtime.employer.listCompanies(viewer.id))[0]
  if (company === undefined) {
    throw new Response('Your account is not connected to an employer workspace.', { status: 403 })
  }
  return { viewer, runtime, company }
}

export async function loader({ request }: LoaderFunctionArgs) {
  const { company } = await employerCompany(request)
  return { company }
}

function text(form: FormData, name: string): string {
  const value = form.get(name)
  return typeof value === 'string' ? value.trim() : ''
}

function optionalNumber(value: string): number | null {
  if (value === '') return null
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : Number.NaN
}

function list(value: string): string[] {
  return value
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean)
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData()
  await requireValidCsrf(request, form, getRuntimeEnv().sessionSecret)
  const { viewer, runtime, company } = await employerCompany(request)
  const values = {
    title: text(form, 'title'),
    summary: text(form, 'summary'),
    description: text(form, 'description'),
    responsibilities: list(text(form, 'responsibilities')),
    requirements: list(text(form, 'requirements')),
    benefits: list(text(form, 'benefits')),
    location: text(form, 'location'),
    workMode: text(form, 'workMode'),
    type: text(form, 'type'),
    level: text(form, 'level'),
    salaryMinNpr: optionalNumber(text(form, 'salaryMinNpr')),
    salaryMaxNpr: optionalNumber(text(form, 'salaryMaxNpr')),
    tags: list(text(form, 'tags')),
    featured: false,
  }

  try {
    const parsedValues = createEmployerJobSchema.parse(values)
    const job = await runtime.employer.createJob(viewer.id, company.id, parsedValues)
    if (form.get('intent') === 'publish') {
      await runtime.employer.publishJob(viewer.id, job.id)
    }
    return redirect(`/employer/jobs/${job.id}?created=1`)
  } catch (error) {
    if (error instanceof z.ZodError) {
      return data(
        { error: error.issues[0]?.message ?? 'Review the job details and try again.', values },
        { status: 400 },
      )
    }
    if (error instanceof ServiceError) {
      return data({ error: error.message, values }, { status: 400 })
    }
    throw error
  }
}

export default function EmployerNewJobRoute() {
  const { company } = useLoaderData<typeof loader>()
  const { csrfToken } = useRootData()
  const actionData = useActionData<typeof action>()
  const navigation = useNavigation()
  const pending = navigation.state === 'submitting'

  return (
    <main id="main" className="page-shell form-page" tabIndex={-1}>
      <title>Post a job | {company.name} | DevJobs</title>
      <Link className="back-link" to="/employer">
        <ArrowLeft size={18} aria-hidden="true" /> Back to hiring workspace
      </Link>
      <header className="form-page__header">
        <p className="eyebrow">New listing</p>
        <h1>Post a job</h1>
        <p>Create a clear, salary-transparent opportunity for {company.name}.</p>
      </header>

      {actionData?.error ? <p className="form-alert" role="alert">{actionData.error}</p> : null}

      <Form className="product-form" method="post">
        <input type="hidden" name="csrf" value={csrfToken} />
        <section className="form-section" aria-labelledby="job-basics-heading">
          <div className="form-section__heading">
            <p className="eyebrow">Role</p>
            <h2 id="job-basics-heading">Job basics</h2>
          </div>
          <div className="field">
            <label htmlFor="job-title">Job title</label>
            <input id="job-title" name="title" required minLength={3} maxLength={160} defaultValue={actionData?.values.title} />
          </div>
          <div className="field">
            <label htmlFor="job-summary">Short summary</label>
            <textarea id="job-summary" name="summary" required minLength={20} maxLength={320} rows={3} defaultValue={actionData?.values.summary} />
            <p className="field-help">One direct sentence candidates can scan in the results list.</p>
          </div>
          <div className="field">
            <label htmlFor="job-description">About the opportunity</label>
            <textarea id="job-description" name="description" required minLength={50} maxLength={20000} rows={7} defaultValue={actionData?.values.description} />
          </div>
        </section>

        <section className="form-section" aria-labelledby="job-structure-heading">
          <div className="form-section__heading">
            <p className="eyebrow">Details</p>
            <h2 id="job-structure-heading">Responsibilities and requirements</h2>
          </div>
          <div className="field">
            <label htmlFor="job-responsibilities">Responsibilities</label>
            <textarea id="job-responsibilities" name="responsibilities" rows={5} defaultValue={actionData?.values.responsibilities.join('\n')} placeholder="One responsibility per line" />
          </div>
          <div className="field">
            <label htmlFor="job-requirements">Requirements</label>
            <textarea id="job-requirements" name="requirements" rows={5} defaultValue={actionData?.values.requirements.join('\n')} placeholder="One requirement per line" />
          </div>
          <div className="field">
            <label htmlFor="job-benefits">Benefits</label>
            <textarea id="job-benefits" name="benefits" rows={4} defaultValue={actionData?.values.benefits.join('\n')} placeholder="One benefit per line" />
          </div>
        </section>

        <section className="form-section" aria-labelledby="job-terms-heading">
          <div className="form-section__heading">
            <p className="eyebrow">Terms</p>
            <h2 id="job-terms-heading">Location, level, and pay</h2>
          </div>
          <div className="form-grid">
            <div className="field form-grid__wide">
              <label htmlFor="job-location">Location</label>
              <input id="job-location" name="location" required defaultValue={actionData?.values.location ?? company.location} />
            </div>
            <div className="field">
              <label htmlFor="job-work-mode">Work arrangement</label>
              <select id="job-work-mode" name="workMode" defaultValue={actionData?.values.workMode ?? 'Hybrid'}>
                {WORK_MODES.map((value) => <option key={value}>{value}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="job-type">Employment type</label>
              <select id="job-type" name="type" defaultValue={actionData?.values.type ?? 'Full-time'}>
                {JOB_TYPES.map((value) => <option key={value}>{value}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="job-level">Experience level</label>
              <select id="job-level" name="level" defaultValue={actionData?.values.level ?? 'Mid'}>
                {JOB_LEVELS.map((value) => <option key={value}>{value}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="job-min-salary">Minimum monthly salary (NPR)</label>
              <input id="job-min-salary" name="salaryMinNpr" type="number" min="0" step="5000" inputMode="numeric" defaultValue={Number.isFinite(actionData?.values.salaryMinNpr) ? actionData?.values.salaryMinNpr ?? '' : ''} />
            </div>
            <div className="field">
              <label htmlFor="job-max-salary">Maximum monthly salary (NPR)</label>
              <input id="job-max-salary" name="salaryMaxNpr" type="number" min="0" step="5000" inputMode="numeric" defaultValue={Number.isFinite(actionData?.values.salaryMaxNpr) ? actionData?.values.salaryMaxNpr ?? '' : ''} />
            </div>
            <div className="field form-grid__wide">
              <label htmlFor="job-tags">Skills</label>
              <input id="job-tags" name="tags" required defaultValue={actionData?.values.tags.join(', ')} placeholder="TypeScript, React, Accessibility" />
              <p className="field-help">Separate skills with commas.</p>
            </div>
          </div>
        </section>

        <div className="form-actions form-actions--sticky">
          <button className="button button--secondary" type="submit" name="intent" value="draft" disabled={pending}>
            <Save size={18} aria-hidden="true" /> Save draft
          </button>
          <button className="button button--primary" type="submit" name="intent" value="publish" disabled={pending}>
            <Eye size={18} aria-hidden="true" /> {pending ? 'Saving...' : 'Publish job'}
          </button>
        </div>
      </Form>
    </main>
  )
}
