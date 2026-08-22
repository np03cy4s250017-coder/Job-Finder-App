import { redirect, useFetcher, useLocation, useNavigate } from 'react-router'

import { getViewer } from '../.server/request-auth'
import { getRuntimeServices } from '../.server/runtime'
import {
  ActiveFilterChips,
  JobFilterSidebar,
  JobResults,
  JobSearchBar,
  MobileJobFilters,
  Pagination,
  ResultsToolbar,
} from '../components'
import type { Job, JobQuery } from '../domain'
import { useRootData } from '../root'
import type { Route } from './+types/jobs'
import { jobsHref, parseJobSearchParams } from './_job-query'

const PAGE_SIZE = 12

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url)
  const { query, page } = parseJobSearchParams(url.searchParams)
  const viewer = await getViewer(request)
  const { jobs } = await getRuntimeServices()
  const result = await jobs.list({
    query,
    page,
    pageSize: PAGE_SIZE,
    viewerId: viewer?.id,
  })

  if (page > result.totalPages) {
    return redirect(jobsHref(query, result.totalPages))
  }

  return { ...result, query }
}

export function meta({ loaderData }: Route.MetaArgs) {
  const query = loaderData?.query.q
  return [
    { title: query ? `${query} jobs | DevJobs` : 'Technology jobs in Nepal | DevJobs' },
    {
      name: 'description',
      content: query
        ? `Browse verified ${query} opportunities across Nepal.`
        : 'Search verified technology roles across Nepal by skill, location, salary, and work arrangement.',
    },
  ]
}

export default function Jobs({ loaderData }: Route.ComponentProps) {
  const { viewer, csrfToken } = useRootData()
  const navigate = useNavigate()
  const location = useLocation()
  const saveFetcher = useFetcher()
  const currentHref = `${location.pathname}${location.search}`

  const updateQuery = (patch: Partial<JobQuery>) => {
    navigate(jobsHref({ ...loaderData.query, ...patch }, 1))
  }

  const pendingJobId = saveFetcher.formData?.get('jobId')
  const pendingIntent = saveFetcher.formData?.get('intent')
  const savedIds = new Set(
    loaderData.jobs.filter(({ saved }) => saved).map(({ id }) => id),
  )
  if (typeof pendingJobId === 'string') {
    if (pendingIntent === 'remove') savedIds.delete(pendingJobId)
    if (pendingIntent === 'save') savedIds.add(pendingJobId)
  }

  const toggleSaved = (job: Job) => {
    if (viewer === null) {
      navigate(`/sign-in?returnTo=${encodeURIComponent(currentHref)}`)
      return
    }
    if (viewer.role !== 'candidate') return

    saveFetcher.submit(
      {
        csrf: csrfToken,
        jobId: job.id,
        intent: savedIds.has(job.id) ? 'remove' : 'save',
        returnTo: currentHref,
      },
      { method: 'post', action: '/actions/save-job' },
    )
  }

  return (
    <main id="main" tabIndex={-1}>
      <JobSearchBar query={loaderData.query} total={loaderData.total} />
      <div className="page-shell jobs-page">
        <MobileJobFilters query={loaderData.query} facets={loaderData.facets} />
        <div className="jobs-layout">
          <JobFilterSidebar query={loaderData.query} facets={loaderData.facets} />
          <section className="jobs-results" aria-label="Job results">
            <ResultsToolbar
              count={loaderData.total}
              query={loaderData.query}
              onSortChange={(sort) => updateQuery({ sort })}
            />
            <ActiveFilterChips
              query={loaderData.query}
              onChange={updateQuery}
              onClear={() => navigate('/jobs')}
            />
            <JobResults
              jobs={loaderData.jobs}
              savedIds={savedIds}
              hrefForJob={(job) => `/jobs/${job.slug}?from=${encodeURIComponent(currentHref)}`}
              onToggleSaved={viewer?.role === 'employer' || viewer?.role === 'admin' ? undefined : toggleSaved}
              onClearFilters={() => navigate('/jobs')}
            />
            <Pagination
              currentPage={loaderData.page}
              totalPages={loaderData.totalPages}
              hrefForPage={(page) => jobsHref(loaderData.query, page)}
            />
          </section>
        </div>
      </div>
    </main>
  )
}
