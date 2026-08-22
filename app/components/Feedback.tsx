import { AlertTriangle, ArrowLeft, ArrowRight, BriefcaseBusiness, CheckCircle2, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'

import type { ApplicationStatus, JobStatus } from '../domain'

export type StatusValue =
  | ApplicationStatus
  | JobStatus
  | 'active'
  | 'paused'
  | 'expired'
  | 'verified'

const statusLabels: Readonly<Record<StatusValue, string>> = {
  submitted: 'Submitted',
  reviewing: 'In review',
  shortlisted: 'Shortlisted',
  interview: 'Interview',
  offer: 'Offer received',
  hired: 'Hired',
  rejected: 'Not selected',
  withdrawn: 'Withdrawn',
  draft: 'Draft',
  published: 'Published',
  closed: 'Closed',
  active: 'Active',
  paused: 'Paused',
  expired: 'Expired',
  verified: 'Verified',
}

const statusTones: Readonly<Record<StatusValue, string>> = {
  submitted: 'blue',
  reviewing: 'blue',
  shortlisted: 'purple',
  interview: 'amber',
  offer: 'green',
  hired: 'green',
  rejected: 'red',
  withdrawn: 'neutral',
  draft: 'neutral',
  published: 'green',
  closed: 'neutral',
  active: 'green',
  paused: 'amber',
  expired: 'red',
  verified: 'blue',
}

export function formatStatusLabel(status: StatusValue): string {
  return statusLabels[status]
}

export function StatusBadge({ status }: { readonly status: StatusValue }) {
  return (
    <span className="status-badge" data-tone={statusTones[status]}>
      {formatStatusLabel(status)}
    </span>
  )
}

export interface ToastRegionProps {
  readonly message: string | null
  readonly tone?: 'success' | 'error' | 'info'
  readonly onDismiss?: () => void
}

export function ToastRegion({ message, tone = 'success', onDismiss }: ToastRegionProps) {
  if (!message) return <div className="toast-region" aria-live="polite" aria-atomic="true" />

  const Icon = tone === 'error' ? AlertTriangle : CheckCircle2
  return (
    <div className="toast-region" aria-live={tone === 'error' ? 'assertive' : 'polite'} aria-atomic="true">
      <div className="toast" data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>
        <Icon size={20} aria-hidden="true" />
        <p>{message}</p>
        {onDismiss ? (
          <button className="icon-button icon-button--small" type="button" onClick={onDismiss} aria-label="Dismiss message">
            <X size={18} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  )
}

export interface PageStateProps {
  readonly kind: 'loading' | 'empty' | 'error'
  readonly title?: string
  readonly message?: string
  readonly action?: ReactNode
}

export function PageState({ kind, title, message, action }: PageStateProps) {
  if (kind === 'loading') return <LoadingRows />

  const Icon = kind === 'error' ? AlertTriangle : BriefcaseBusiness
  return (
    <section className="page-state" aria-live="polite">
      <Icon size={28} aria-hidden="true" />
      <h2>{title ?? (kind === 'error' ? 'Something went wrong' : 'Nothing here yet')}</h2>
      {message ? <p>{message}</p> : null}
      {action ? <div className="page-state__action">{action}</div> : null}
    </section>
  )
}

export function LoadingRows({ count = 5 }: { readonly count?: number }) {
  return (
    <div className="loading-rows" aria-label="Loading content" aria-busy="true">
      {Array.from({ length: count }, (_, index) => (
        <div className="loading-row" key={index} aria-hidden="true">
          <span className="loading-row__mark" />
          <span className="loading-row__body">
            <span />
            <span />
            <span />
          </span>
        </div>
      ))}
    </div>
  )
}

export interface PaginationProps {
  readonly currentPage: number
  readonly totalPages: number
  readonly hrefForPage: (page: number) => string
}

export function Pagination({ currentPage, totalPages, hrefForPage }: PaginationProps) {
  if (totalPages <= 1) return null

  const pageSet = new Set([1, totalPages, currentPage - 1, currentPage, currentPage + 1])
  const pages = [...pageSet].filter((page) => page > 0 && page <= totalPages).sort((a, b) => a - b)

  return (
    <nav className="pagination" aria-label="Results pages">
      {currentPage > 1 ? (
        <Link className="pagination__direction" to={hrefForPage(currentPage - 1)} rel="prev">
          <ArrowLeft size={18} aria-hidden="true" /> Previous
        </Link>
      ) : (
        <span className="pagination__direction pagination__direction--disabled">
          <ArrowLeft size={18} aria-hidden="true" /> Previous
        </span>
      )}
      <div className="pagination__pages">
        {pages.map((page, index) => {
          const previous = pages[index - 1]
          return (
            <span className="pagination__page-group" key={page}>
              {previous !== undefined && page - previous > 1 ? <span aria-hidden="true">...</span> : null}
              <Link
                className={page === currentPage ? 'pagination__page pagination__page--current' : 'pagination__page'}
                to={hrefForPage(page)}
                aria-current={page === currentPage ? 'page' : undefined}
                aria-label={`Page ${page}`}
              >
                {page}
              </Link>
            </span>
          )
        })}
      </div>
      {currentPage < totalPages ? (
        <Link className="pagination__direction" to={hrefForPage(currentPage + 1)} rel="next">
          Next <ArrowRight size={18} aria-hidden="true" />
        </Link>
      ) : (
        <span className="pagination__direction pagination__direction--disabled">
          Next <ArrowRight size={18} aria-hidden="true" />
        </span>
      )}
    </nav>
  )
}
