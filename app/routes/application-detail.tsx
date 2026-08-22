import { ArrowLeft, BriefcaseBusiness, ExternalLink, FileText, MapPin } from 'lucide-react'
import {
  Form,
  Link,
  useLoaderData,
  useNavigation,
  type LoaderFunctionArgs,
} from 'react-router'

import { requireViewer } from '../.server/request-auth'
import { getRuntimeServices } from '../.server/runtime'
import { ServiceError } from '../.server/services'
import { ApplicationTimeline, CompanyMark, StatusBadge, formatJobDate } from '../components'
import { parsePublicResumeUrl } from '../domain'
import { useRootData } from '../root'

const FINAL_STATUSES = new Set(['hired', 'rejected', 'withdrawn'])

export async function loader({ request, params }: LoaderFunctionArgs) {
  const viewer = await requireViewer(request, ['candidate'])
  const applicationId = params.applicationId
  if (applicationId === undefined) throw new Response('Application was not found.', { status: 404 })

  const { applications } = await getRuntimeServices()

  try {
    const application = await applications.get(viewer.id, applicationId)
    const searchParams = new URL(request.url).searchParams
    const notice = searchParams.get('submitted') === '1'
      ? 'Your application was submitted successfully.'
      : searchParams.get('withdrawn') === '1'
        ? 'Your application has been withdrawn.'
        : null
    const withdrawalError = searchParams.has('withdrawError')
      ? 'This application can no longer be withdrawn. Its status may have changed.'
      : null

    return {
      application,
      resumeUrl: parsePublicResumeUrl(application.resumeUrl).value,
      notice,
      withdrawalError,
    }
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') {
      throw new Response(error.message, { status: 404 })
    }
    throw error
  }
}

export function meta() {
  return [{ title: 'Application details | DevJobs' }]
}

export default function ApplicationDetailRoute() {
  const { application, resumeUrl, notice, withdrawalError } = useLoaderData<typeof loader>()
  const { csrfToken } = useRootData()
  const navigation = useNavigation()
  const withdrawing =
    navigation.state === 'submitting' &&
    navigation.formAction?.endsWith(`/applications/${application.id}/withdraw`)
  const canWithdraw = !FINAL_STATUSES.has(application.status)

  return (
    <main id="main" className="page-shell application-detail-page" tabIndex={-1}>
      <Link className="back-link" to="/applications">
        <ArrowLeft size={18} aria-hidden="true" /> Back to applications
      </Link>

      {notice ? <p className="form-success" role="status">{notice}</p> : null}
      {withdrawalError ? <p className="form-alert" role="alert">{withdrawalError}</p> : null}

      <header className="application-detail-header">
        <CompanyMark
          company={application.job.company}
          logoUrl={application.job.companyLogoUrl}
          size="large"
        />
        <div>
          <p className="eyebrow">Application</p>
          <h1>{application.job.title}</h1>
          <p>{application.job.company}</p>
          <div className="job-facts" aria-label="Job overview">
            <span><MapPin size={17} aria-hidden="true" /> {application.job.location}</span>
            <span><BriefcaseBusiness size={17} aria-hidden="true" /> {application.job.workMode} / {application.job.type}</span>
          </div>
        </div>
        <StatusBadge status={application.status} />
      </header>

      <div className="application-detail-layout">
        <article className="application-detail-copy">
          <section aria-labelledby="timeline-heading">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Latest first</p>
                <h2 id="timeline-heading">Application timeline</h2>
              </div>
            </div>
            <ApplicationTimeline events={application.events} />
          </section>

          <section aria-labelledby="submission-heading">
            <h2 id="submission-heading">Your submission</h2>
            <dl className="detail-facts">
              <div>
                <dt>Submitted</dt>
                <dd><time dateTime={application.createdAt}>{formatJobDate(application.createdAt.slice(0, 10))}</time></dd>
              </div>
              <div>
                <dt>Last updated</dt>
                <dd><time dateTime={application.updatedAt}>{formatJobDate(application.updatedAt.slice(0, 10))}</time></dd>
              </div>
            </dl>
            <h3>Cover letter</h3>
            <p className="application-cover-letter">{application.coverLetter}</p>
            {resumeUrl ? (
              <a className="button button--secondary" href={resumeUrl} target="_blank" rel="noopener noreferrer nofollow">
                <FileText size={18} aria-hidden="true" />
                Open submitted resume
                <ExternalLink size={16} aria-hidden="true" />
              </a>
            ) : (
              <p className="muted-copy">No resume or portfolio URL was included.</p>
            )}
          </section>
        </article>

        <aside className="application-detail-sidebar" aria-label="Application actions">
          <div>
            <p className="eyebrow">Current status</p>
            <StatusBadge status={application.status} />
            <p>Employers update this timeline as your application moves through their process.</p>
          </div>
          <Link className="button button--secondary button--full" to={`/jobs/${application.job.slug}`}>
            View job listing
          </Link>
          {canWithdraw ? (
            <Form method="post" action={`/applications/${application.id}/withdraw`}>
              <input type="hidden" name="csrf" value={csrfToken} />
              <button className="button button--danger button--full" type="submit" disabled={withdrawing}>
                {withdrawing ? 'Withdrawing...' : 'Withdraw application'}
              </button>
            </Form>
          ) : null}
        </aside>
      </div>
    </main>
  )
}
