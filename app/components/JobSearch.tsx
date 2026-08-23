import { BellPlus, Filter, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Form, Link } from 'react-router'

import {
  JOB_LEVELS,
  JOB_TYPES,
  WORK_MODES,
  type JobFacetCounts,
  type JobQuery,
} from '../domain'

export interface JobSearchBarProps {
  readonly query: JobQuery
  readonly action?: string
  readonly total?: number
}

function PreservedQueryInputs({ query, omit = [] }: { readonly query: JobQuery; readonly omit?: readonly (keyof JobQuery)[] }) {
  const excluded = new Set(omit)
  return (
    <>
      {!excluded.has('q') && query.q ? <input type="hidden" name="q" value={query.q} /> : null}
      {!excluded.has('type') && query.type !== 'all' ? <input type="hidden" name="type" value={query.type} /> : null}
      {!excluded.has('level') && query.level !== 'all' ? <input type="hidden" name="level" value={query.level} /> : null}
      {!excluded.has('workMode') && query.workMode !== 'all' ? <input type="hidden" name="workMode" value={query.workMode} /> : null}
      {!excluded.has('remoteOnly') && query.remoteOnly ? <input type="hidden" name="remoteOnly" value="1" /> : null}
      {!excluded.has('savedOnly') && query.savedOnly ? <input type="hidden" name="savedOnly" value="1" /> : null}
      {!excluded.has('minSalary') && query.minSalary !== null ? <input type="hidden" name="minSalary" value={query.minSalary} /> : null}
      {!excluded.has('sort') && query.sort !== 'relevance' ? <input type="hidden" name="sort" value={query.sort} /> : null}
    </>
  )
}

export function JobSearchBar({ query, action = '/jobs', total }: JobSearchBarProps) {
  const inputId = useId()
  return (
    <section className="job-search-band" aria-labelledby={`${inputId}-heading`}>
      <div className="page-shell job-search-band__inner">
        <div className="job-search-band__intro">
          <p className="eyebrow">Technology opportunities across Nepal</p>
          <h1 id={`${inputId}-heading`}>Find work that fits how you want to build</h1>
          {typeof total === 'number' ? <p>{total.toLocaleString('en-NP')} verified openings</p> : null}
        </div>
        <Form className="job-search-form" method="get" action={action} role="search">
          <PreservedQueryInputs query={query} omit={['q']} />
          <div className="field field--search">
            <label htmlFor={inputId}>Search by role, skill, company, or location</label>
            <div className="input-icon">
              <Search size={20} aria-hidden="true" />
              <input
                key={query.q}
                id={inputId}
                name="q"
                type="search"
                defaultValue={query.q}
                placeholder="e.g. React, platform engineer, Pokhara"
                autoComplete="off"
              />
            </div>
          </div>
          <button className="button button--primary job-search-form__submit" type="submit">
            <Search size={19} aria-hidden="true" />
            Search jobs
          </button>
        </Form>
      </div>
    </section>
  )
}

interface FilterFormProps {
  readonly query: JobQuery
  readonly facets: JobFacetCounts
  readonly action: string
  readonly idPrefix: string
  readonly onSubmit?: () => void
}

function JobFilterForm({ query, facets, action, idPrefix, onSubmit }: FilterFormProps) {
  return (
    <Form className="job-filter-form" method="get" action={action} onSubmit={onSubmit}>
      <PreservedQueryInputs query={query} omit={['type', 'level', 'workMode', 'remoteOnly', 'savedOnly', 'minSalary']} />

      <div className="field">
        <label htmlFor={`${idPrefix}-type`}>Employment type</label>
        <select id={`${idPrefix}-type`} name="type" defaultValue={query.type} key={`type-${query.type}`}>
          <option value="all">All employment types</option>
          {JOB_TYPES.map((type) => (
            <option key={type} value={type} disabled={facets.type[type] === 0 && query.type !== type}>
              {type} ({facets.type[type]})
            </option>
          ))}
        </select>
      </div>

      <div className="field">
        <label htmlFor={`${idPrefix}-level`}>Experience level</label>
        <select id={`${idPrefix}-level`} name="level" defaultValue={query.level} key={`level-${query.level}`}>
          <option value="all">All experience levels</option>
          {JOB_LEVELS.map((level) => (
            <option key={level} value={level} disabled={facets.level[level] === 0 && query.level !== level}>
              {level} ({facets.level[level]})
            </option>
          ))}
        </select>
      </div>

      <div className="field">
        <label htmlFor={`${idPrefix}-work-mode`}>Work arrangement</label>
        <select
          id={`${idPrefix}-work-mode`}
          name="workMode"
          defaultValue={query.workMode}
          key={`workMode-${query.workMode}`}
        >
          <option value="all">All arrangements</option>
          {WORK_MODES.map((mode) => (
            <option key={mode} value={mode} disabled={facets.workMode[mode] === 0 && query.workMode !== mode}>
              {mode} ({facets.workMode[mode]})
            </option>
          ))}
        </select>
      </div>

      <div className="field">
        <label htmlFor={`${idPrefix}-salary`}>Minimum monthly salary (NPR)</label>
        <input
          id={`${idPrefix}-salary`}
          name="minSalary"
          type="number"
          min="1"
          step="5000"
          inputMode="numeric"
          defaultValue={query.minSalary ?? ''}
          key={`salary-${query.minSalary ?? 'none'}`}
          placeholder="e.g. 100000"
        />
      </div>

      <fieldset className="check-list">
        <legend>Preferences</legend>
        <label className="check-control">
          <input
            type="checkbox"
            name="remoteOnly"
            value="1"
            defaultChecked={query.remoteOnly}
            key={`remote-${query.remoteOnly}`}
            disabled={query.workMode !== 'all' && query.workMode !== 'Remote'}
          />
          <span>Fully remote only</span>
          <small>{facets.workMode.Remote}</small>
        </label>
        <label className="check-control">
          <input
            type="checkbox"
            name="savedOnly"
            value="1"
            defaultChecked={query.savedOnly}
            key={`saved-${query.savedOnly}`}
          />
          <span>Saved jobs only</span>
          <small>{facets.saved}</small>
        </label>
      </fieldset>

      <div className="job-filter-form__actions">
        <button className="button button--primary" type="submit">
          <SlidersHorizontal size={18} aria-hidden="true" />
          Apply filters
        </button>
        <Link className="button button--quiet" to={action}>
          <RotateCcw size={17} aria-hidden="true" />
          Reset
        </Link>
      </div>
    </Form>
  )
}

export interface JobFiltersProps {
  readonly query: JobQuery
  readonly facets: JobFacetCounts
  readonly action?: string
}

export function JobFilterSidebar({ query, facets, action = '/jobs' }: JobFiltersProps) {
  const id = useId()
  return (
    <aside className="job-filter-sidebar" aria-labelledby={`${id}-title`}>
      <div className="section-heading section-heading--compact">
        <div>
          <p className="eyebrow">Refine results</p>
          <h2 id={`${id}-title`}>Filters</h2>
        </div>
        <Filter size={19} aria-hidden="true" />
      </div>
      <JobFilterForm query={query} facets={facets} action={action} idPrefix={`${id}-desktop`} />
    </aside>
  )
}

function activeFilterCount(query: JobQuery): number {
  return [
    query.type !== 'all',
    query.level !== 'all',
    query.workMode !== 'all',
    query.remoteOnly,
    query.savedOnly,
    query.minSalary !== null,
  ].filter(Boolean).length
}

export function MobileJobFilters({ query, facets, action = '/jobs' }: JobFiltersProps) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const closeRef = useRef<HTMLButtonElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        return
      }
      if (event.key !== 'Tab') return
      const panel = document.getElementById(id)
      const focusable = panel?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      if (!focusable?.length) return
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
      triggerRef.current?.focus()
    }
  }, [id, open])

  const count = activeFilterCount(query)
  return (
    <>
      <button
        ref={triggerRef}
        className="button button--secondary mobile-filter-trigger"
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(true)}
      >
        <Filter size={18} aria-hidden="true" />
        Filters
        {count > 0 ? <span className="button-count" aria-label={`${count} active filters`}>{count}</span> : null}
      </button>

      {open ? (
        <div className="filter-drawer-layer">
          <button className="filter-drawer__backdrop" type="button" aria-label="Close filters" onClick={() => setOpen(false)} />
          <aside id={id} className="filter-drawer" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}>
            <div className="filter-drawer__header">
              <div>
                <p className="eyebrow">Refine results</p>
                <h2 id={`${id}-title`}>Job filters</h2>
              </div>
              <button ref={closeRef} className="icon-button" type="button" onClick={() => setOpen(false)} aria-label="Close filters">
                <X size={22} aria-hidden="true" />
              </button>
            </div>
            <JobFilterForm query={query} facets={facets} action={action} idPrefix={`${id}-mobile`} onSubmit={() => setOpen(false)} />
          </aside>
        </div>
      ) : null}
    </>
  )
}

export interface ActiveFilterChipsProps {
  readonly query: JobQuery
  readonly onChange: (patch: Partial<JobQuery>) => void
  readonly onClear: () => void
}

export function ActiveFilterChips({ query, onChange, onClear }: ActiveFilterChipsProps) {
  const formatter = useMemo(() => new Intl.NumberFormat('en-NP'), [])
  const filters = [
    query.q ? { key: 'q', label: `Search: ${query.q}`, clear: () => onChange({ q: '' }) } : null,
    query.type !== 'all' ? { key: 'type', label: query.type, clear: () => onChange({ type: 'all' }) } : null,
    query.level !== 'all' ? { key: 'level', label: `${query.level} level`, clear: () => onChange({ level: 'all' }) } : null,
    query.workMode !== 'all' ? { key: 'workMode', label: query.workMode, clear: () => onChange({ workMode: 'all' }) } : null,
    query.remoteOnly ? { key: 'remote', label: 'Remote only', clear: () => onChange({ remoteOnly: false }) } : null,
    query.savedOnly ? { key: 'saved', label: 'Saved only', clear: () => onChange({ savedOnly: false }) } : null,
    query.minSalary !== null
      ? { key: 'salary', label: `From NPR ${formatter.format(query.minSalary)}`, clear: () => onChange({ minSalary: null }) }
      : null,
  ].filter((filter): filter is NonNullable<typeof filter> => filter !== null)

  if (filters.length === 0) return null
  return (
    <div className="active-filters" aria-label="Active filters">
      <ul>
        {filters.map((filter) => (
          <li key={filter.key}>
            <button type="button" onClick={filter.clear} aria-label={`Remove ${filter.label} filter`}>
              <span>{filter.label}</span>
              <X size={15} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <button className="active-filters__clear" type="button" onClick={onClear}>Clear all</button>
    </div>
  )
}

export interface ResultsToolbarProps {
  readonly count: number
  readonly query: JobQuery
  readonly onSortChange: (sort: JobQuery['sort']) => void
  readonly onSaveSearch?: () => void
}

export function ResultsToolbar({ count, query, onSortChange, onSaveSearch }: ResultsToolbarProps) {
  const id = useId()
  return (
    <div className="results-toolbar">
      <div className="results-toolbar__count">
        <h2>Open roles</h2>
        <p role="status" aria-live="polite">{count} {count === 1 ? 'result' : 'results'}</p>
      </div>
      <div className="results-toolbar__actions">
        {onSaveSearch ? (
          <button className="button button--quiet results-toolbar__alert" type="button" onClick={onSaveSearch}>
            <BellPlus size={18} aria-hidden="true" />
            Save search
          </button>
        ) : null}
        <div className="field field--inline">
          <label htmlFor={`${id}-sort`}>Sort by</label>
          <select
            id={`${id}-sort`}
            value={query.sort}
            onChange={(event) => onSortChange(event.target.value as JobQuery['sort'])}
          >
            <option value="relevance">Best match</option>
            <option value="newest">Newest</option>
            <option value="salary">Highest salary</option>
          </select>
        </div>
      </div>
    </div>
  )
}
