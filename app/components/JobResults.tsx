import {
  Banknote,
  Bookmark,
  BriefcaseBusiness,
  CalendarClock,
  CheckCircle2,
  MapPin,
  Sparkles,
} from 'lucide-react'
import { Link } from 'react-router'

import type { ApplicationStatus, Job } from '../domain'
import { PageState, StatusBadge } from './Feedback'

const numberFormatter = new Intl.NumberFormat('en-NP', { maximumFractionDigits: 0 })
const dateFormatter = new Intl.DateTimeFormat('en-NP', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

export function formatJobSalary(job: Pick<Job, 'salaryMinNpr' | 'salaryMaxNpr'>): string {
  const min = job.salaryMinNpr
  const max = job.salaryMaxNpr
  if (min === null && max === null) return 'Salary disclosed during interview'
  if (min !== null && max !== null) return `NPR ${numberFormatter.format(min)}-${numberFormatter.format(max)} / month`
  if (min !== null) return `From NPR ${numberFormatter.format(min)} / month`
  return `Up to NPR ${numberFormatter.format(max as number)} / month`
}

export function formatJobDate(date: string): string {
  return dateFormatter.format(new Date(`${date}T00:00:00Z`))
}

function companyInitials(company: string): string {
  return company
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase()
}

export interface CompanyMarkProps {
  readonly company: string
  readonly logoUrl: string | null
  readonly size?: 'small' | 'large'
}

export function CompanyMark({ company, logoUrl, size = 'small' }: CompanyMarkProps) {
  return (
    <span className="company-mark" data-size={size} aria-hidden="true">
      {logoUrl ? <img src={logoUrl} alt="" loading="lazy" /> : companyInitials(company)}
    </span>
  )
}

export interface JobResultRowProps {
  readonly job: Job
  readonly href?: string
  readonly saved?: boolean
  readonly applicationStatus?: ApplicationStatus | null
  readonly onToggleSaved?: (job: Job) => void
}

export function JobResultRow({
  job,
  href = `/jobs/${job.slug}`,
  saved = false,
  applicationStatus = null,
  onToggleSaved,
}: JobResultRowProps) {
  return (
    <article className="job-result-row">
      <CompanyMark company={job.company} logoUrl={job.companyLogoUrl} />
      <div className="job-result-row__body">
        <div className="job-result-row__heading">
          <div>
            <p className="company-line">
              <span>{job.company}</span>
              {job.companyVerified ? (
                <span className="verified-label" title="Verified employer">
                  <CheckCircle2 size={15} aria-hidden="true" /> Verified
                </span>
              ) : null}
            </p>
            <h3><Link to={href}>{job.title}</Link></h3>
          </div>
          {onToggleSaved ? (
            <button
              className={saved ? 'icon-button icon-button--saved' : 'icon-button'}
              type="button"
              aria-label={`${saved ? 'Remove' : 'Save'} ${job.title}`}
              aria-pressed={saved}
              title={saved ? 'Remove saved job' : 'Save job'}
              onClick={() => onToggleSaved(job)}
            >
              <Bookmark size={20} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <p className="job-result-row__summary">{job.summary}</p>
        <div className="job-facts" aria-label="Job overview">
          <span><MapPin size={16} aria-hidden="true" /> {job.location}</span>
          <span><BriefcaseBusiness size={16} aria-hidden="true" /> {job.workMode} / {job.type}</span>
          <span><Banknote size={16} aria-hidden="true" /> {formatJobSalary(job)}</span>
        </div>

        <ul className="skill-list" aria-label="Required skills">
          {job.tags.slice(0, 5).map((tag) => <li key={tag}>{tag}</li>)}
          {job.tags.length > 5 ? <li className="skill-list__more">+{job.tags.length - 5}</li> : null}
        </ul>

        <footer className="job-result-row__footer">
          <div className="job-result-row__signals">
            <span><CalendarClock size={16} aria-hidden="true" /> Posted <time dateTime={job.postedDate}>{formatJobDate(job.postedDate)}</time></span>
            {job.featured ? <span className="featured-label"><Sparkles size={15} aria-hidden="true" /> Featured</span> : null}
          </div>
          {applicationStatus ? <StatusBadge status={applicationStatus} /> : null}
        </footer>
      </div>
    </article>
  )
}

export interface JobResultsProps {
  readonly jobs: readonly Job[]
  readonly savedIds?: ReadonlySet<string>
  readonly applicationStatuses?: Readonly<Record<string, ApplicationStatus>>
  readonly hrefForJob?: (job: Job) => string
  readonly onToggleSaved?: (job: Job) => void
  readonly onClearFilters?: () => void
}

export function JobResults({
  jobs,
  savedIds = new Set(),
  applicationStatuses = {},
  hrefForJob,
  onToggleSaved,
  onClearFilters,
}: JobResultsProps) {
  if (jobs.length === 0) {
    return (
      <PageState
        kind="empty"
        title="No jobs match these filters"
        message="Remove a filter or broaden your search to see more opportunities."
        action={onClearFilters ? (
          <button className="button button--secondary" type="button" onClick={onClearFilters}>Clear filters</button>
        ) : undefined}
      />
    )
  }

  return (
    <ul className="job-results-list">
      {jobs.map((job) => (
        <li key={job.id}>
          <JobResultRow
            job={job}
            href={hrefForJob?.(job)}
            saved={savedIds.has(job.id)}
            applicationStatus={applicationStatuses[job.id]}
            onToggleSaved={onToggleSaved}
          />
        </li>
      ))}
    </ul>
  )
}
