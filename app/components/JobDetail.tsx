import {
  ArrowLeft,
  Banknote,
  Bookmark,
  BriefcaseBusiness,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Flag,
  MapPin,
  Send,
  Share2,
  ShieldCheck,
} from 'lucide-react'
import { Link } from 'react-router'

import type { ApplicationStatus, Job } from '../domain'
import { StatusBadge } from './Feedback'
import { CompanyMark, formatJobDate, formatJobSalary } from './JobResults'

interface ApplyActionProps {
  readonly job: Job
  readonly applicationStatus?: ApplicationStatus | null
  readonly applyHref?: string
  readonly onApply?: (job: Job) => void
  readonly compact?: boolean
}

function ApplyAction({ job, applicationStatus = null, applyHref, onApply, compact = false }: ApplyActionProps) {
  if (applicationStatus) {
    return (
      <Link className="button button--secondary button--full" to="/applications">
        <BriefcaseBusiness size={18} aria-hidden="true" />
        View application
      </Link>
    )
  }
  if (applyHref) {
    return (
      <Link className={compact ? 'button button--primary' : 'button button--primary button--full'} to={applyHref}>
        <Send size={18} aria-hidden="true" />
        Apply now
      </Link>
    )
  }
  if (!onApply) {
    return <p className="apply-unavailable">Applications are available to candidate accounts.</p>
  }
  return (
    <button
      className={compact ? 'button button--primary' : 'button button--primary button--full'}
      type="button"
      onClick={() => onApply(job)}
    >
      <Send size={18} aria-hidden="true" />
      Apply now
    </button>
  )
}

function DetailList({ items }: { readonly items: readonly string[] }) {
  return (
    <ul className="detail-list">
      {items.map((item) => <li key={item}>{item}</li>)}
    </ul>
  )
}

export interface JobDetailViewProps {
  readonly job: Job
  readonly jobsHref?: string
  readonly saved?: boolean
  readonly applicationStatus?: ApplicationStatus | null
  readonly applyHref?: string
  readonly profileCompleteness?: number
  readonly onApply?: (job: Job) => void
  readonly onToggleSaved?: (job: Job) => void
  readonly onShare?: (job: Job) => void
  readonly onReport?: (job: Job) => void
}

export function JobDetailView({
  job,
  jobsHref = '/jobs',
  saved = false,
  applicationStatus = null,
  applyHref,
  profileCompleteness,
  onApply,
  onToggleSaved,
  onShare,
  onReport,
}: JobDetailViewProps) {
  const profileProgress = typeof profileCompleteness === 'number'
    ? Math.max(0, Math.min(100, Math.round(profileCompleteness)))
    : null

  return (
    <main id="main" className="page-shell job-detail-page" tabIndex={-1}>
      <Link className="back-link" to={jobsHref}>
        <ArrowLeft size={18} aria-hidden="true" /> Back to jobs
      </Link>

      <header className="job-detail-header">
        <CompanyMark company={job.company} logoUrl={job.companyLogoUrl} size="large" />
        <div className="job-detail-header__copy">
          <p className="company-line">
            <span>{job.company}</span>
            {job.companyVerified ? (
              <span className="verified-label"><CheckCircle2 size={15} aria-hidden="true" /> Verified employer</span>
            ) : null}
          </p>
          <h1>{job.title}</h1>
          <div className="job-facts job-facts--prominent" aria-label="Job overview">
            <span><MapPin size={17} aria-hidden="true" /> {job.location}</span>
            <span><BriefcaseBusiness size={17} aria-hidden="true" /> {job.workMode} / {job.type} / {job.level}</span>
            <span><Banknote size={17} aria-hidden="true" /> {formatJobSalary(job)}</span>
          </div>
        </div>
        <div className="job-detail-header__actions">
          {onToggleSaved ? (
            <button
              className={saved ? 'button button--secondary button--saved' : 'button button--secondary'}
              type="button"
              aria-pressed={saved}
              onClick={() => onToggleSaved(job)}
            >
              <Bookmark size={18} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
              {saved ? 'Saved' : 'Save job'}
            </button>
          ) : null}
          {onShare ? (
            <button className="icon-button" type="button" onClick={() => onShare(job)} aria-label={`Share ${job.title}`} title="Share job">
              <Share2 size={20} aria-hidden="true" />
            </button>
          ) : null}
          <div className="job-detail-header__mobile-apply">
            <ApplyAction job={job} applicationStatus={applicationStatus} applyHref={applyHref} onApply={onApply} compact />
          </div>
        </div>
      </header>

      <div className="job-detail-layout">
        <article className="job-detail-copy">
          <section aria-labelledby="job-overview-heading">
            <p className="eyebrow">Role overview</p>
            <h2 id="job-overview-heading">About this opportunity</h2>
            <p className="job-detail-copy__lead">{job.summary}</p>
            <p>{job.description}</p>
          </section>

          {job.responsibilities.length > 0 ? (
            <section aria-labelledby="responsibilities-heading">
              <h2 id="responsibilities-heading">What you will do</h2>
              <DetailList items={job.responsibilities} />
            </section>
          ) : null}

          {job.requirements.length > 0 ? (
            <section aria-labelledby="requirements-heading">
              <h2 id="requirements-heading">What you will bring</h2>
              <DetailList items={job.requirements} />
            </section>
          ) : null}

          {job.benefits.length > 0 ? (
            <section aria-labelledby="benefits-heading">
              <h2 id="benefits-heading">Benefits and support</h2>
              <DetailList items={job.benefits} />
            </section>
          ) : null}

          <section aria-labelledby="skills-heading">
            <h2 id="skills-heading">Skills</h2>
            <ul className="skill-list skill-list--large" aria-label="Skills for this job">
              {job.tags.map((tag) => <li key={tag}>{tag}</li>)}
            </ul>
          </section>

          <section className="company-summary" aria-labelledby="company-heading">
            <CompanyMark company={job.company} logoUrl={job.companyLogoUrl} />
            <div>
              <p className="eyebrow">About the employer</p>
              <h2 id="company-heading">{job.company}</h2>
              <p>Review the employer profile, verification information, and other open roles before applying.</p>
              <Link to={`/companies/${job.companyId}`}>View company profile</Link>
            </div>
          </section>

          <div className="job-safety-note">
            <ShieldCheck size={22} aria-hidden="true" />
            <div>
              <h2>Apply safely</h2>
              <p>Never pay an application fee or share banking credentials with an employer.</p>
            </div>
          </div>
          {onReport ? (
            <button className="text-action text-action--danger" type="button" onClick={() => onReport(job)}>
              <Flag size={17} aria-hidden="true" /> Report this job
            </button>
          ) : null}
        </article>

        <aside className="apply-panel" aria-label="Application summary">
          {applicationStatus ? (
            <div className="apply-panel__status">
              <p>Application status</p>
              <StatusBadge status={applicationStatus} />
            </div>
          ) : (
            <div>
              <p className="eyebrow">Ready to apply?</p>
              <h2>Take the next step</h2>
              <p>Your application stays linked to this listing and its current status.</p>
            </div>
          )}

          <ApplyAction job={job} applicationStatus={applicationStatus} applyHref={applyHref} onApply={onApply} />

          {profileProgress !== null ? (
            <div className="profile-progress">
              <div><span>Profile readiness</span><strong>{profileProgress}%</strong></div>
              <progress max="100" value={profileProgress}>{profileProgress}%</progress>
              {profileProgress < 100 ? <Link to="/profile">Complete your profile</Link> : null}
            </div>
          ) : null}

          <dl className="apply-panel__facts">
            <div><dt><CalendarClock size={17} aria-hidden="true" /> Posted</dt><dd><time dateTime={job.postedDate}>{formatJobDate(job.postedDate)}</time></dd></div>
            <div><dt><Clock3 size={17} aria-hidden="true" /> Closing date</dt><dd>{job.expiresDate ? <time dateTime={job.expiresDate}>{formatJobDate(job.expiresDate)}</time> : 'Open until filled'}</dd></div>
            <div><dt><BriefcaseBusiness size={17} aria-hidden="true" /> Employment</dt><dd>{job.type}, {job.level}</dd></div>
          </dl>
          <p className="apply-panel__privacy">DevJobs shares your application only with this employer.</p>
        </aside>
      </div>
    </main>
  )
}
