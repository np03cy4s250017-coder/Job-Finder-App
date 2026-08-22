import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router'
import { data, useFetcher, useLoaderData } from 'react-router'

import { EmployerDashboardView, ToastRegion } from '../components'
import type { ApplicationStatus, Job } from '../domain'
import { getRuntimeEnv } from '../.server/env'
import { requireViewer } from '../.server/request-auth'
import { getRuntimeServices } from '../.server/runtime'
import { requireValidCsrf } from '../.server/security/csrf'
import { ServiceError } from '../.server/services'
import { useRootData } from '../root'

async function employerWorkspace(request: Request) {
  const viewer = await requireViewer(request, ['employer', 'admin'])
  const runtime = await getRuntimeServices()
  const companies = await runtime.employer.listCompanies(viewer.id)
  const company = companies[0]
  if (company === undefined) {
    throw new Response('Your account is not connected to an employer workspace.', { status: 403 })
  }
  return { viewer, runtime, company }
}

export async function loader({ request }: LoaderFunctionArgs) {
  const { viewer, runtime, company } = await employerWorkspace(request)
  const [jobs, applicants] = await Promise.all([
    runtime.employer.listJobs(viewer.id, company.id),
    runtime.employer.listApplicantsAcrossOwnedJobs(viewer.id),
  ])
  return { company, jobs, applicants }
}

function actionError(error: unknown) {
  if (error instanceof ServiceError) {
    const status = error.code === 'forbidden' ? 403 : error.code === 'not_found' ? 404 : 409
    return data({ ok: false as const, error: error.message }, { status })
  }
  throw error
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData()
  await requireValidCsrf(request, form, getRuntimeEnv().sessionSecret)
  const { viewer, runtime } = await employerWorkspace(request)
  const intent = form.get('intent')

  try {
    if (intent === 'transition') {
      const applicationId = form.get('applicationId')
      const status = form.get('status')
      if (typeof applicationId !== 'string' || typeof status !== 'string') {
        return data({ ok: false as const, error: 'Application and status are required.' }, { status: 400 })
      }
      await runtime.employer.transitionApplication(
        viewer.id,
        applicationId,
        status as ApplicationStatus,
      )
      return { ok: true as const, message: 'Applicant status updated.' }
    }

    return data({ ok: false as const, error: 'Unknown employer action.' }, { status: 400 })
  } catch (error) {
    return actionError(error)
  }
}

export default function EmployerRoute() {
  const { company, jobs, applicants } = useLoaderData<typeof loader>()
  const { csrfToken } = useRootData()
  const fetcher = useFetcher<typeof action>()
  const publishedJobs = jobs.filter((job) => job.status === 'published')
  const activeApplicants = applicants.filter(
    (application) => !['hired', 'rejected', 'withdrawn'].includes(application.status),
  )

  const recentCandidates = applicants.slice(0, 6).map((application) => ({
    applicationId: application.id,
    candidateName: application.candidate.name,
    candidateInitials: application.candidate.name
      .split(/\s+/)
      .map((part) => part[0])
      .join(''),
    jobTitle: application.job.title,
    status: application.status,
    appliedAt: application.createdAt,
  }))

  function updateCandidate(
    candidate: (typeof recentCandidates)[number],
    status: ApplicationStatus,
  ) {
    fetcher.submit(
      { csrf: csrfToken, intent: 'transition', applicationId: candidate.applicationId, status },
      { method: 'post' },
    )
  }

  return (
    <>
      <title>{company.name} hiring workspace | DevJobs</title>
      <ToastRegion
        message={fetcher.data?.ok ? fetcher.data.message : fetcher.data?.error ?? null}
        tone={fetcher.data?.ok ? 'success' : 'error'}
      />
      <EmployerDashboardView
        companyName={company.name}
        metrics={[
          { label: 'Live roles', value: publishedJobs.length, detail: `${jobs.length} total listings` },
          { label: 'Active applicants', value: activeApplicants.length, detail: `${applicants.length} total applications` },
          {
            label: 'Interviews',
            value: applicants.filter(({ status }) => status === 'interview').length,
            detail: 'Current pipeline',
          },
        ]}
        jobs={jobs.slice(0, 6) as readonly Job[]}
        recentCandidates={recentCandidates}
        onCandidateStatusChange={updateCandidate}
      />
    </>
  )
}
