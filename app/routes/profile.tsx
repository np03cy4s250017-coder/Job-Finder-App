import { Bookmark, BriefcaseBusiness, FileText, Mail, ShieldCheck, UserRound } from 'lucide-react'
import { Link, useLoaderData, type LoaderFunctionArgs } from 'react-router'

import { requireViewer } from '../.server/request-auth'
import { getRuntimeServices } from '../.server/runtime'

const ACTIVE_STATUSES = new Set(['submitted', 'reviewing', 'shortlisted', 'interview', 'offer'])

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
}

export async function loader({ request }: LoaderFunctionArgs) {
  const viewer = await requireViewer(request, ['candidate'])
  const { applications, savedJobs } = await getRuntimeServices()
  const [applicationRecords, saved] = await Promise.all([
    applications.list(viewer.id),
    savedJobs.list(viewer.id),
  ])

  return {
    viewer,
    initials: initials(viewer.name),
    applicationCount: applicationRecords.length,
    activeApplicationCount: applicationRecords.filter(({ status }) => ACTIVE_STATUSES.has(status)).length,
    savedCount: saved.length,
  }
}

export function meta() {
  return [{ title: 'Profile | DevJobs' }]
}

export default function ProfileRoute() {
  const { viewer, initials: userInitials, applicationCount, activeApplicationCount, savedCount } =
    useLoaderData<typeof loader>()

  return (
    <main id="main" className="page-shell profile-page" tabIndex={-1}>
      <header className="profile-header">
        <span className="profile-avatar" aria-hidden="true">{userInitials}</span>
        <div>
          <p className="eyebrow">Candidate account</p>
          <h1>{viewer.name}</h1>
          <p><Mail size={17} aria-hidden="true" /> {viewer.email}</p>
        </div>
        <span className="status-badge" data-tone="green">
          <ShieldCheck size={15} aria-hidden="true" /> Active
        </span>
      </header>

      <section className="summary-strip" aria-label="Job search summary">
        <div>
          <FileText size={20} aria-hidden="true" />
          <span>Applications</span>
          <strong>{applicationCount}</strong>
        </div>
        <div>
          <BriefcaseBusiness size={20} aria-hidden="true" />
          <span>In progress</span>
          <strong>{activeApplicationCount}</strong>
        </div>
        <div>
          <Bookmark size={20} aria-hidden="true" />
          <span>Saved jobs</span>
          <strong>{savedCount}</strong>
        </div>
      </section>

      <div className="profile-layout">
        <section className="profile-section" aria-labelledby="account-heading">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Account</p>
              <h2 id="account-heading">Account details</h2>
            </div>
          </div>
          <dl className="detail-facts">
            <div><dt>Name</dt><dd>{viewer.name}</dd></div>
            <div><dt>Email</dt><dd>{viewer.email}</dd></div>
            <div><dt>Account type</dt><dd>Candidate</dd></div>
          </dl>
        </section>

        <aside className="profile-section" aria-labelledby="workspace-heading">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Workspace</p>
              <h2 id="workspace-heading">Continue your search</h2>
            </div>
          </div>
          <nav className="profile-links" aria-label="Candidate workspace">
            <Link to="/applications"><FileText size={18} aria-hidden="true" /> View applications</Link>
            <Link to="/saved"><Bookmark size={18} aria-hidden="true" /> Review saved jobs</Link>
            <Link to="/jobs"><BriefcaseBusiness size={18} aria-hidden="true" /> Browse open roles</Link>
          </nav>
        </aside>
      </div>

      <section className="profile-privacy-note" aria-labelledby="privacy-heading">
        <UserRound size={22} aria-hidden="true" />
        <div>
          <h2 id="privacy-heading">Candidate privacy</h2>
          <p>Your application details are visible only to employers for roles you apply to.</p>
        </div>
      </section>
    </main>
  )
}
