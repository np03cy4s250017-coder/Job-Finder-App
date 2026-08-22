import {
  BriefcaseBusiness,
  CalendarClock,
  Eye,
  FilePlus2,
  MapPin,
  MoreHorizontal,
  UsersRound,
} from 'lucide-react'
import { Link } from 'react-router'

import { availableApplicationTransitions, type ApplicationStatus, type Job } from '../domain'
import { formatStatusLabel, StatusBadge } from './Feedback'
import { formatJobDate } from './JobResults'

export interface EmployerMetric {
  readonly label: string
  readonly value: number | string
  readonly detail?: string
}

export interface EmployerCandidateSummary {
  readonly applicationId: string
  readonly candidateName: string
  readonly candidateInitials: string
  readonly jobTitle: string
  readonly status: ApplicationStatus
  readonly appliedAt: string
}

export interface EmployerDashboardViewProps {
  readonly companyName: string
  readonly metrics: readonly EmployerMetric[]
  readonly jobs: readonly Job[]
  readonly recentCandidates: readonly EmployerCandidateSummary[]
  readonly onJobMenu?: (job: Job) => void
  readonly onCandidateStatusChange?: (candidate: EmployerCandidateSummary, status: ApplicationStatus) => void
}

export function EmployerDashboardView({
  companyName,
  metrics,
  jobs,
  recentCandidates,
  onJobMenu,
  onCandidateStatusChange,
}: EmployerDashboardViewProps) {
  return (
    <main id="main" className="page-shell dashboard-page" tabIndex={-1}>
      <header className="dashboard-header">
        <div>
          <p className="eyebrow">Employer workspace</p>
          <h1>{companyName}</h1>
          <p>Manage live roles and move applicants through a clear hiring process.</p>
        </div>
        <Link className="button button--primary" to="/employer/jobs/new">
          <FilePlus2 size={18} aria-hidden="true" /> Post a job
        </Link>
      </header>

      <dl className="metric-strip">
        {metrics.map((metric) => (
          <div key={metric.label}>
            <dt>{metric.label}</dt>
            <dd>{typeof metric.value === 'number' ? metric.value.toLocaleString('en-NP') : metric.value}</dd>
            {metric.detail ? <p>{metric.detail}</p> : null}
          </div>
        ))}
      </dl>

      <section className="dashboard-section" aria-labelledby="employer-jobs-title">
        <div className="section-heading">
          <div><p className="eyebrow">Listings</p><h2 id="employer-jobs-title">Your jobs</h2></div>
          <Link to="/employer/jobs">View all jobs</Link>
        </div>
        <div className="data-table-wrap">
          <table className="data-table employer-jobs-table">
            <caption className="visually-hidden">Employer job listings</caption>
            <thead><tr><th scope="col">Role</th><th scope="col">Posted</th><th scope="col">Status</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
            <tbody>
              {jobs.map((job) => (
                <tr key={job.id}>
                  <td data-label="Role"><div className="table-job"><span className="table-job__icon"><BriefcaseBusiness size={19} aria-hidden="true" /></span><span><Link to={`/employer/jobs/${job.id}`}>{job.title}</Link><small><MapPin size={14} aria-hidden="true" /> {job.location} / {job.workMode}</small></span></div></td>
                  <td data-label="Posted"><time dateTime={job.postedDate}>{formatJobDate(job.postedDate)}</time></td>
                  <td data-label="Status"><StatusBadge status={job.status} /></td>
                  <td className="data-table__actions">
                    <Link className="icon-button icon-button--small" to={`/jobs/${job.slug}`} aria-label={`Preview ${job.title}`} title="Preview job"><Eye size={17} aria-hidden="true" /></Link>
                    {onJobMenu ? <button className="icon-button icon-button--small" type="button" aria-label={`Open actions for ${job.title}`} onClick={() => onJobMenu(job)}><MoreHorizontal size={18} aria-hidden="true" /></button> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="dashboard-section" aria-labelledby="recent-candidates-title">
        <div className="section-heading">
          <div><p className="eyebrow">Applicant pipeline</p><h2 id="recent-candidates-title">Recent candidates</h2></div>
          <Link to="/employer/candidates">Open pipeline</Link>
        </div>
        <ul className="candidate-queue">
          {recentCandidates.map((candidate) => {
            const transitions = availableApplicationTransitions(candidate.status, 'employer')
            return (
            <li key={candidate.applicationId}>
              <span className="candidate-avatar" aria-hidden="true">{candidate.candidateInitials.slice(0, 2).toUpperCase()}</span>
              <div className="candidate-queue__identity"><Link to={`/employer/applications/${candidate.applicationId}`}>{candidate.candidateName}</Link><p>{candidate.jobTitle}</p></div>
              <p className="candidate-queue__date"><CalendarClock size={15} aria-hidden="true" /> Applied {formatJobDate(candidate.appliedAt.slice(0, 10))}</p>
              {onCandidateStatusChange && transitions.length > 0 ? (
                <label className="candidate-status-control">
                  <span className="visually-hidden">Status for {candidate.candidateName}</span>
                  <select value="" onChange={(event) => onCandidateStatusChange(candidate, event.target.value as ApplicationStatus)}>
                    <option value="" disabled>{formatStatusLabel(candidate.status)}: move to...</option>
                    {transitions.map((status) => (
                      <option key={status} value={status}>{formatStatusLabel(status)}</option>
                    ))}
                  </select>
                </label>
              ) : <StatusBadge status={candidate.status} />}
            </li>
            )
          })}
        </ul>
        {recentCandidates.length === 0 ? (
          <div className="dashboard-empty"><UsersRound size={24} aria-hidden="true" /><p>No applications have arrived yet.</p></div>
        ) : null}
      </section>
    </main>
  )
}
