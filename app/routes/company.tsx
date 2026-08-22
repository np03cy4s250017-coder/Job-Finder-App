import { ArrowLeft, CheckCircle2, MapPin } from 'lucide-react'
import type { LoaderFunctionArgs } from 'react-router'
import { Link, useLoaderData } from 'react-router'

import { CompanyMark, JobResults, PageState } from '../components'
import { getViewer } from '../.server/request-auth'
import { getRuntimeServices } from '../.server/runtime'

export async function loader({ request, params }: LoaderFunctionArgs) {
  if (!params.companyId) throw new Response('Company was not found.', { status: 404 })
  const [runtime, viewer] = await Promise.all([getRuntimeServices(), getViewer(request)])
  const result = await runtime.jobs.getCompany(params.companyId, viewer?.id)
  if (result === null) throw new Response('Company was not found.', { status: 404 })
  return result
}

export default function CompanyRoute() {
  const { company, jobs } = useLoaderData<typeof loader>()
  return (
    <main id="main" className="page-shell company-page" tabIndex={-1}>
      <title>{company.name} jobs | DevJobs</title>
      <meta name="description" content={`Explore verified technology opportunities from ${company.name} on DevJobs.`} />
      <Link className="back-link" to="/jobs"><ArrowLeft size={18} aria-hidden="true" /> Back to jobs</Link>
      <header className="company-header">
        <CompanyMark company={company.name} logoUrl={company.logoUrl} size="large" />
        <div>
          <p className="eyebrow">Employer profile</p>
          <h1>{company.name}</h1>
          <p><MapPin size={16} aria-hidden="true" /> {company.location}</p>
          {company.verified ? <span className="verified-label"><CheckCircle2 size={16} aria-hidden="true" /> Verified employer</span> : null}
          <p className="company-description">{company.description}</p>
        </div>
      </header>
      <section className="company-openings" aria-labelledby="company-openings-title">
        <div className="section-heading">
          <div><p className="eyebrow">Current opportunities</p><h2 id="company-openings-title">Open roles ({jobs.length})</h2></div>
        </div>
        {jobs.length === 0 ? (
          <PageState
            kind="empty"
            title="No open roles"
            message={`${company.name} does not have an active listing right now.`}
            action={<Link className="button button--secondary" to="/jobs">Browse other jobs</Link>}
          />
        ) : (
          <JobResults jobs={jobs} savedIds={new Set(jobs.filter(({ saved }) => saved).map(({ id }) => id))} />
        )}
      </section>
    </main>
  )
}
