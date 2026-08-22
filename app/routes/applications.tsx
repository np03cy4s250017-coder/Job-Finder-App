import { BriefcaseBusiness, ClipboardCheck, Clock3 } from 'lucide-react'
import { Link, useLoaderData, type LoaderFunctionArgs } from 'react-router'

import { requireViewer } from '../.server/request-auth'
import { getRuntimeServices } from '../.server/runtime'
import { ApplicationList, PageState, type ApplicationSummary } from '../components'

const ACTIVE_STATUSES = new Set(['submitted', 'reviewing', 'shortlisted', 'interview', 'offer'])

export async function loader({ request }: LoaderFunctionArgs) {
  const viewer = await requireViewer(request, ['candidate'])
  const { applications } = await getRuntimeServices()
  const records = await applications.list(viewer.id)
  const summaries: readonly ApplicationSummary[] = records.map((application) => ({
    id: application.id,
    jobId: application.jobId,
    jobSlug: application.job.slug,
    jobTitle: application.job.title,
    company: application.job.company,
    companyLogoUrl: application.job.companyLogoUrl,
    status: application.status,
    submittedAt: application.createdAt,
    updatedAt: application.updatedAt,
  }))

  return {
    applications: summaries,
    activeCount: summaries.filter(({ status }) => ACTIVE_STATUSES.has(status)).length,
    interviewCount: summaries.filter(({ status }) => status === 'interview').length,
  }
}

export function meta() {
  return [{ title: 'Applications | DevJobs' }]
}

export default function ApplicationsRoute() {
  const { applications, activeCount, interviewCount } = useLoaderData<typeof loader>()

  return (
    <main id="main" className="page-shell applications-page" tabIndex={-1}>
      <header className="section-heading section-heading--page">
        <div>
          <p className="eyebrow">Candidate workspace</p>
          <h1>Applications</h1>
          <p>Track each application from submission through the employer decision.</p>
        </div>
        <Link className="button button--primary" to="/jobs">
          <BriefcaseBusiness size={18} aria-hidden="true" />
          Find another role
        </Link>
      </header>

      <section className="summary-strip" aria-label="Application summary">
        <div>
          <ClipboardCheck size={20} aria-hidden="true" />
          <span>All applications</span>
          <strong>{applications.length}</strong>
        </div>
        <div>
          <Clock3 size={20} aria-hidden="true" />
          <span>In progress</span>
          <strong>{activeCount}</strong>
        </div>
        <div>
          <BriefcaseBusiness size={20} aria-hidden="true" />
          <span>Interviews</span>
          <strong>{interviewCount}</strong>
        </div>
      </section>

      <p className="result-count" role="status">
        {applications.length} {applications.length === 1 ? 'application' : 'applications'}
      </p>
      {applications.length === 0 ? (
        <PageState
          kind="empty"
          title="No applications yet"
          message="When you apply for a role, its current status and timeline will appear here."
          action={<Link className="button button--primary" to="/jobs">Browse open roles</Link>}
        />
      ) : (
        <ApplicationList applications={applications} />
      )}
    </main>
  )
}
