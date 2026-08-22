import { useFetcher, useLocation, useNavigate } from 'react-router'

import { getViewer, safeReturnTo } from '../.server/request-auth'
import { getRuntimeEnv } from '../.server/env'
import { getRuntimeServices } from '../.server/runtime'
import { JobDetailView } from '../components'
import type { Job } from '../domain'
import { useNonce } from '../nonce'
import { useRootData } from '../root'
import type { Route } from './+types/job-detail'

function jobPosting(job: Job, canonicalUrl: string) {
  const employmentType = {
    'Full-time': 'FULL_TIME',
    'Part-time': 'PART_TIME',
    Contract: 'CONTRACTOR',
    Internship: 'INTERN',
  }[job.type]
  const baseSalary = job.salaryMinNpr === null && job.salaryMaxNpr === null
    ? undefined
    : {
        '@type': 'MonetaryAmount',
        currency: job.currency,
        value: {
          '@type': 'QuantitativeValue',
          ...(job.salaryMinNpr === null ? {} : { minValue: job.salaryMinNpr }),
          ...(job.salaryMaxNpr === null ? {} : { maxValue: job.salaryMaxNpr }),
          unitText: 'MONTH',
        },
      }

  return {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    description: `${job.summary}\n\n${job.description}`,
    identifier: { '@type': 'PropertyValue', name: 'DevJobs', value: job.id },
    datePosted: job.postedDate,
    ...(job.expiresDate === null ? {} : { validThrough: `${job.expiresDate}T23:59:59+05:45` }),
    employmentType,
    hiringOrganization: {
      '@type': 'Organization',
      name: job.company,
      ...(job.companyLogoUrl === null ? {} : { logo: job.companyLogoUrl }),
    },
    ...(job.workMode === 'Remote'
      ? {
          jobLocationType: 'TELECOMMUTE',
          applicantLocationRequirements: { '@type': 'Country', name: 'Nepal' },
        }
      : {
          jobLocation: {
            '@type': 'Place',
            address: {
              '@type': 'PostalAddress',
              addressLocality: job.location,
              addressCountry: 'NP',
            },
          },
        }),
    ...(baseSalary === undefined ? {} : { baseSalary }),
    url: canonicalUrl,
  }
}

function serialiseJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

export async function loader({ params, request }: Route.LoaderArgs) {
  const viewer = await getViewer(request)
  const { jobs, applications } = await getRuntimeServices()
  const job = await jobs.getBySlug(params.slug, viewer?.id)
  if (job === null) throw new Response('Job not found.', { status: 404 })

  let applicationStatus = null
  if (viewer?.role === 'candidate') {
    const candidateApplications = await applications.list(viewer.id)
    applicationStatus = candidateApplications.find(({ job: item }) => item.id === job.id)?.status ?? null
  }

  const requestedFrom = safeReturnTo(new URL(request.url).searchParams.get('from'))
  const jobsHref = requestedFrom === '/jobs' || requestedFrom.startsWith('/jobs?')
    ? requestedFrom
    : '/jobs'
  const canonicalUrl = new URL(`/jobs/${encodeURIComponent(job.slug)}`, getRuntimeEnv().appUrl).href

  return {
    job,
    applicationStatus,
    jobsHref,
    canonicalUrl,
    jsonLd: serialiseJsonLd(jobPosting(job, canonicalUrl)),
  }
}

export function meta({ loaderData }: Route.MetaArgs) {
  if (!loaderData) return [{ title: 'Job not found | DevJobs' }]
  return [
    { title: `${loaderData.job.title} at ${loaderData.job.company} | DevJobs` },
    { name: 'description', content: loaderData.job.summary },
    { property: 'og:type', content: 'website' },
    { property: 'og:title', content: `${loaderData.job.title} at ${loaderData.job.company}` },
    { property: 'og:description', content: loaderData.job.summary },
    { property: 'og:url', content: loaderData.canonicalUrl },
    { tagName: 'link', rel: 'canonical', href: loaderData.canonicalUrl },
  ]
}

export default function JobDetail({ loaderData }: Route.ComponentProps) {
  const { viewer, csrfToken } = useRootData()
  const nonce = useNonce()
  const location = useLocation()
  const navigate = useNavigate()
  const saveFetcher = useFetcher()
  const currentHref = `${location.pathname}${location.search}`
  const pendingIntent = saveFetcher.formData?.get('intent')
  const saved = pendingIntent === 'save'
    ? true
    : pendingIntent === 'remove'
      ? false
      : loaderData.job.saved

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
        intent: saved ? 'remove' : 'save',
        returnTo: currentHref,
      },
      { method: 'post', action: '/actions/save-job' },
    )
  }

  const applyPath = `/jobs/${loaderData.job.slug}/apply`
  const applyHref = viewer === null
    ? `/sign-in?returnTo=${encodeURIComponent(applyPath)}`
    : viewer.role === 'candidate'
      ? applyPath
      : undefined

  const shareJob = async () => {
    const shareData = {
      title: `${loaderData.job.title} at ${loaderData.job.company}`,
      text: loaderData.job.summary,
      url: window.location.href,
    }
    if (navigator.share) {
      try {
        await navigator.share(shareData)
      } catch (error) {
        if (!(error instanceof DOMException) || error.name !== 'AbortError') throw error
      }
      return
    }
    await navigator.clipboard?.writeText(window.location.href)
  }

  return (
    <>
      <script
        type="application/ld+json"
        nonce={nonce}
        dangerouslySetInnerHTML={{ __html: loaderData.jsonLd }}
      />
      <JobDetailView
        job={loaderData.job}
        jobsHref={loaderData.jobsHref}
        saved={saved}
        applicationStatus={loaderData.applicationStatus}
        applyHref={applyHref}
        onToggleSaved={viewer?.role === 'employer' || viewer?.role === 'admin' ? undefined : toggleSaved}
        onShare={() => void shareJob()}
      />
    </>
  )
}
