import { Search, UserRoundSearch } from 'lucide-react'
import { Form, Link, useLoaderData, type LoaderFunctionArgs } from 'react-router'

import { formatJobDate, formatStatusLabel, PageState, Pagination, StatusBadge } from '../components'
import { APPLICATION_STATUSES, applicationStatusSchema } from '../domain'
import { requireViewer } from '../.server/request-auth'
import { getRuntimeServices } from '../.server/runtime'

const PAGE_SIZE = 20

export async function loader({ request }: LoaderFunctionArgs) {
  const viewer = await requireViewer(request, ['employer', 'admin'])
  const runtime = await getRuntimeServices()
  const company = (await runtime.employer.listCompanies(viewer.id))[0]
  if (company === undefined) {
    throw new Response('Your account is not connected to an employer workspace.', { status: 403 })
  }

  const searchParams = new URL(request.url).searchParams
  const q = (searchParams.get('q') ?? '').trim().slice(0, 100)
  const parsedStatus = applicationStatusSchema.safeParse(searchParams.get('status'))
  const status = parsedStatus.success ? parsedStatus.data : 'all'
  const requestedPage = /^\d+$/.test(searchParams.get('page') ?? '')
    ? Math.max(1, Number(searchParams.get('page')))
    : 1
  const normalizedQuery = q.toLocaleLowerCase('en-US')
  const allCandidates = await runtime.employer.listApplicantsAcrossOwnedJobs(viewer.id)
  const filtered = allCandidates.filter((application) => {
    const matchesStatus = status === 'all' || application.status === status
    const matchesQuery = normalizedQuery === '' || [
      application.candidate.name,
      application.candidate.email,
      application.job.title,
    ].some((value) => value.toLocaleLowerCase('en-US').includes(normalizedQuery))
    return matchesStatus && matchesQuery
  })
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const page = Math.min(requestedPage, totalPages)
  const start = (page - 1) * PAGE_SIZE

  return {
    company,
    candidates: filtered.slice(start, start + PAGE_SIZE),
    total: filtered.length,
    q,
    status,
    page,
    totalPages,
  }
}

export function meta() {
  return [{ title: 'Applicant pipeline | Employer | DevJobs' }]
}

export default function EmployerCandidatesRoute() {
  const { company, candidates, total, q, status, page, totalPages } = useLoaderData<typeof loader>()
  const pageHref = (next: number) => {
    const search = new URLSearchParams()
    if (q) search.set('q', q)
    if (status !== 'all') search.set('status', status)
    search.set('page', String(next))
    return `/employer/candidates?${search.toString()}`
  }

  return (
    <main id="main" className="page-shell employer-index-page" tabIndex={-1}>
      <header className="section-heading section-heading--page">
        <div>
          <p className="eyebrow">{company.name}</p>
          <h1>Applicant pipeline</h1>
          <p>Find candidates across every role and open the full application history.</p>
        </div>
      </header>

      <Form className="pipeline-filters" method="get">
        <div className="field">
          <label htmlFor="pipeline-search">Candidate, email, or role</label>
          <div className="input-icon">
            <Search size={18} aria-hidden="true" />
            <input id="pipeline-search" name="q" type="search" defaultValue={q} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="pipeline-status">Application status</label>
          <select id="pipeline-status" name="status" defaultValue={status}>
            <option value="all">All statuses</option>
            {APPLICATION_STATUSES.map((value) => (
              <option key={value} value={value}>{formatStatusLabel(value)}</option>
            ))}
          </select>
        </div>
        <button className="button button--primary" type="submit">Apply filters</button>
        <Link className="button button--quiet" to="/employer/candidates">Reset</Link>
      </Form>

      <p className="result-count" role="status">{total} {total === 1 ? 'candidate' : 'candidates'}</p>
      {candidates.length === 0 ? (
        <PageState
          kind="empty"
          title="No candidates found"
          message="Applications matching this view will appear here."
          action={(q || status !== 'all') ? <Link className="button button--secondary" to="/employer/candidates">Clear filters</Link> : undefined}
        />
      ) : (
        <div className="data-table-wrap">
          <table className="data-table">
            <caption className="visually-hidden">Applicant pipeline for {company.name}</caption>
            <thead>
              <tr><th scope="col">Candidate</th><th scope="col">Role</th><th scope="col">Applied</th><th scope="col">Status</th><th scope="col"><span className="visually-hidden">Application</span></th></tr>
            </thead>
            <tbody>
              {candidates.map((application) => (
                <tr key={application.id}>
                  <td data-label="Candidate">
                    <div className="candidate-cell">
                      <span className="candidate-avatar" aria-hidden="true">{application.candidate.name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2)}</span>
                      <span><strong>{application.candidate.name}</strong><small>{application.candidate.email}</small></span>
                    </div>
                  </td>
                  <td data-label="Role">{application.job.title}</td>
                  <td data-label="Applied"><time dateTime={application.createdAt}>{formatJobDate(application.createdAt.slice(0, 10))}</time></td>
                  <td data-label="Status"><StatusBadge status={application.status} /></td>
                  <td className="data-table__actions" data-label="Application">
                    <Link className="button button--quiet" to={`/employer/applications/${application.id}`}>
                      <UserRoundSearch size={17} aria-hidden="true" /> Review
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination currentPage={page} totalPages={totalPages} hrefForPage={pageHref} />
    </main>
  )
}
