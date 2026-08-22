import { BriefcaseBusiness, Eye, FilePlus2, MapPin } from 'lucide-react'
import { Link, useLoaderData, type LoaderFunctionArgs } from 'react-router'

import { formatJobDate, PageState, Pagination, StatusBadge } from '../components'
import { requireViewer } from '../.server/request-auth'
import { getRuntimeServices } from '../.server/runtime'

const PAGE_SIZE = 20

function requestedPage(request: Request): number {
  const value = new URL(request.url).searchParams.get('page')
  return value !== null && /^\d+$/.test(value) ? Math.max(1, Number(value)) : 1
}

export async function loader({ request }: LoaderFunctionArgs) {
  const viewer = await requireViewer(request, ['employer', 'admin'])
  const runtime = await getRuntimeServices()
  const company = (await runtime.employer.listCompanies(viewer.id))[0]
  if (company === undefined) {
    throw new Response('Your account is not connected to an employer workspace.', { status: 403 })
  }

  const allJobs = await runtime.employer.listJobs(viewer.id, company.id)
  const totalPages = Math.max(1, Math.ceil(allJobs.length / PAGE_SIZE))
  const page = Math.min(requestedPage(request), totalPages)
  const start = (page - 1) * PAGE_SIZE
  return { company, jobs: allJobs.slice(start, start + PAGE_SIZE), total: allJobs.length, page, totalPages }
}

export function meta() {
  return [{ title: 'All jobs | Employer | DevJobs' }]
}

export default function EmployerJobsRoute() {
  const { company, jobs, total, page, totalPages } = useLoaderData<typeof loader>()

  return (
    <main id="main" className="page-shell employer-index-page" tabIndex={-1}>
      <header className="section-heading section-heading--page">
        <div>
          <p className="eyebrow">{company.name}</p>
          <h1>All jobs</h1>
          <p>Review every draft, live listing, and closed role in this workspace.</p>
        </div>
        <Link className="button button--primary" to="/employer/jobs/new">
          <FilePlus2 size={18} aria-hidden="true" /> Post a job
        </Link>
      </header>

      <p className="result-count" role="status">{total} {total === 1 ? 'job' : 'jobs'}</p>
      {jobs.length === 0 ? (
        <PageState
          kind="empty"
          title="No jobs yet"
          message="Create the first listing for this employer workspace."
          action={<Link className="button button--primary" to="/employer/jobs/new">Post a job</Link>}
        />
      ) : (
        <div className="data-table-wrap">
          <table className="data-table employer-jobs-table">
            <caption className="visually-hidden">All jobs for {company.name}</caption>
            <thead>
              <tr><th scope="col">Role</th><th scope="col">Posted</th><th scope="col">Status</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr>
            </thead>
            <tbody>
              {jobs.map((job) => (
                <tr key={job.id}>
                  <td data-label="Role">
                    <div className="table-job">
                      <span className="table-job__icon"><BriefcaseBusiness size={19} aria-hidden="true" /></span>
                      <span>
                        <Link to={`/employer/jobs/${job.id}`}>{job.title}</Link>
                        <small><MapPin size={14} aria-hidden="true" /> {job.location} / {job.workMode}</small>
                      </span>
                    </div>
                  </td>
                  <td data-label="Posted"><time dateTime={job.postedDate}>{formatJobDate(job.postedDate)}</time></td>
                  <td data-label="Status"><StatusBadge status={job.status} /></td>
                  <td className="data-table__actions" data-label="Actions">
                    <Link className="icon-button icon-button--small" to={`/jobs/${job.slug}`} aria-label={`Preview ${job.title}`} title="Preview job">
                      <Eye size={17} aria-hidden="true" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination currentPage={page} totalPages={totalPages} hrefForPage={(next) => `/employer/jobs?page=${next}`} />
    </main>
  )
}
