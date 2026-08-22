import {
  Bookmark,
  BriefcaseBusiness,
  Building2,
  FileText,
  LogIn,
  LogOut,
  Menu,
  UserRound,
  X,
} from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router'

import { RouteAnnouncer } from './RouteAnnouncer'

export interface ShellUser {
  readonly name: string
  readonly initials: string
  readonly role: 'candidate' | 'employer' | 'admin'
}

export interface AppShellProps {
  readonly children: ReactNode
  readonly user?: ShellUser | null
  readonly savedCount?: number
  readonly applicationCount?: number
}

const candidateLinks = [
  { to: '/jobs', label: 'Jobs', icon: BriefcaseBusiness },
  { to: '/applications', label: 'Applications', icon: FileText },
  { to: '/saved', label: 'Saved', icon: Bookmark },
] as const

function navClass({ isActive }: { readonly isActive: boolean }): string {
  return isActive ? 'app-nav__link app-nav__link--active' : 'app-nav__link'
}

export function AppShell({
  children,
  user = null,
  savedCount = 0,
  applicationCount = 0,
}: AppShellProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuId = useId()
  const location = useLocation()
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => setMenuOpen(false), [location.pathname, location.search])

  useEffect(() => {
    if (!menuOpen) return

    previousFocusRef.current = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeButtonRef.current?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false)
        return
      }

      if (event.key !== 'Tab') return
      const panel = document.getElementById(menuId)
      const focusable = panel?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      if (!focusable || focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      previousFocusRef.current?.focus()
    }
  }, [menuId, menuOpen])

  const isEmployer = user?.role === 'employer' || user?.role === 'admin'
  const accountHref = isEmployer ? '/employer' : '/profile'
  const visibleCandidateLinks = isEmployer ? candidateLinks.slice(0, 1) : candidateLinks
  const navItems = (
    <>
      {visibleCandidateLinks.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} className={navClass}>
          <Icon size={18} aria-hidden="true" />
          <span>{label}</span>
          {label === 'Saved' && savedCount > 0 ? (
            <span className="nav-count" aria-label={`${savedCount} saved jobs`}>
              {savedCount}
            </span>
          ) : null}
          {label === 'Applications' && applicationCount > 0 ? (
            <span className="nav-count" aria-label={`${applicationCount} active applications`}>
              {applicationCount}
            </span>
          ) : null}
        </NavLink>
      ))}
      {isEmployer ? (
        <NavLink to="/employer" className={navClass}>
          <Building2 size={18} aria-hidden="true" />
          <span>Employer</span>
        </NavLink>
      ) : null}
    </>
  )

  return (
    <div className="app-shell">
      <RouteAnnouncer />
      <header className="app-header">
        <div className="app-header__inner">
          <Link className="app-brand" to="/jobs" aria-label="DevJobs home">
            <span className="app-brand__mark">
              <BriefcaseBusiness size={22} aria-hidden="true" />
            </span>
            <span>DevJobs</span>
          </Link>

          <nav className="app-nav app-nav--desktop" aria-label="Primary navigation">
            {navItems}
          </nav>

          <div className="app-header__account">
            {user ? (
              <Link className="user-link" to={accountHref}>
                <span className="user-avatar" aria-hidden="true">
                  {user.initials.slice(0, 2).toUpperCase()}
                </span>
                <span className="user-link__copy">
                  <strong>{user.name}</strong>
                  <small>{isEmployer ? 'Employer workspace' : 'Candidate profile'}</small>
                </span>
              </Link>
            ) : (
              <Link className="button button--quiet app-header__sign-in" to="/sign-in">
                <LogIn size={18} aria-hidden="true" />
                Sign in
              </Link>
            )}
            {user ? (
              <Link className="icon-button app-header__logout" to="/logout" aria-label="Sign out" title="Sign out">
                <LogOut size={19} aria-hidden="true" />
              </Link>
            ) : null}
            <button
              className="icon-button app-header__menu"
              type="button"
              aria-label="Open navigation"
              aria-expanded={menuOpen}
              aria-controls={menuId}
              onClick={() => setMenuOpen(true)}
            >
              <Menu size={22} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {menuOpen ? (
        <div className="mobile-nav-layer">
          <button
            className="mobile-nav-layer__backdrop"
            type="button"
            aria-label="Close navigation"
            onClick={() => setMenuOpen(false)}
          />
          <aside
            id={menuId}
            className="mobile-nav"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${menuId}-title`}
          >
            <div className="mobile-nav__header">
              <div>
                <p className="eyebrow">Menu</p>
                <h2 id={`${menuId}-title`}>DevJobs</h2>
              </div>
              <button
                ref={closeButtonRef}
                className="icon-button"
                type="button"
                aria-label="Close navigation"
                onClick={() => setMenuOpen(false)}
              >
                <X size={22} aria-hidden="true" />
              </button>
            </div>
            <nav className="app-nav app-nav--mobile" aria-label="Mobile navigation">
              {navItems}
            </nav>
            <div className="mobile-nav__account">
              {user ? (
                <>
                  <Link className="user-link" to={accountHref}>
                    <span className="user-avatar" aria-hidden="true">
                      {user.initials.slice(0, 2).toUpperCase()}
                    </span>
                    <span className="user-link__copy">
                      <strong>{user.name}</strong>
                      <small>{isEmployer ? 'Open workspace' : 'Open profile'}</small>
                    </span>
                  </Link>
                  <Link className="button button--quiet button--full" to="/logout">
                    <LogOut size={18} aria-hidden="true" />
                    Sign out
                  </Link>
                </>
              ) : (
                <Link className="button button--primary button--full" to="/sign-in">
                  <UserRound size={18} aria-hidden="true" />
                  Sign in or create account
                </Link>
              )}
            </div>
          </aside>
        </div>
      ) : null}

      <div className="app-shell__content">{children}</div>
    </div>
  )
}
