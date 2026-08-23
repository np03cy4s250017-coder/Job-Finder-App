import { jobSchema, type Job } from '../../domain/job'
import type { Database } from '../db/client'
import { indexJob } from '../db/fts'
import { companies, jobs } from '../db/schema'

const COMPANY_ID = 'fixture-company'

// Deliberately overlapping vocabulary. Ties and near-ties are where two ranking
// implementations diverge, so the fixture is built to produce them: the same
// words appear in different fields at different weights.
const TITLES = [
  'React Engineer',
  'Senior React Engineer',
  'Frontend Engineer',
  'Senior Frontend Engineer',
  'TypeScript Engineer',
  'Go Engineer',
  'Platform Engineer',
  'Backend Engineer',
] as const
const LOCATIONS = ['Kathmandu, Nepal', 'Lalitpur, Nepal', 'Pokhara, Nepal'] as const
const TAG_SETS = [['React'], ['React', 'TypeScript'], ['Go'], ['TypeScript'], []] as const
const MODES = ['On-site', 'Hybrid', 'Remote'] as const
const TYPES = ['Full-time', 'Part-time', 'Contract', 'Internship'] as const
const LEVELS = ['Intern', 'Junior', 'Mid', 'Senior'] as const

const DAY_MS = 86_400_000

/**
 * Minutes-since-midnight offset for a job at this fixture index, kept well
 * inside a single UTC day (max ~20h) so the calendar date it lands on never
 * shifts.
 *
 * The seed data every earlier task ran against is entirely midnight-aligned
 * (every `postedAt` is `T00:00:00Z`), which hid a real day-flooring bug
 * through four tasks of ranking-order tests: nothing ever exercised a
 * same-day posting at a different time of day, so a bug that ordered by raw
 * millisecond timestamp instead of by calendar day would have passed
 * unnoticed. Varying the time of day here, while indices `index` and
 * `index + 28` (which land on the same `2026-08-DD` calendar day, since day
 * cycles every 28 entries across 40 fixture rows) get different offsets,
 * gives the SQL `postedDay` floor something real to floor.
 */
function timeOffsetMs(index: number): number {
  const hours = index % 20
  const minutes = (index * 7) % 60
  return hours * 3_600_000 + minutes * 60_000
}

export function buildRankingFixture(): readonly Job[] {
  return Array.from({ length: 40 }, (_, index) => {
    const title = TITLES[index % TITLES.length] ?? 'React Engineer'
    const day = String(1 + (index % 28)).padStart(2, '0')
    return jobSchema.parse({
      id: `fixture-${String(index).padStart(2, '0')}`,
      slug: `fixture-${index}`,
      companyId: COMPANY_ID,
      company: 'Fixture Labs',
      companyLogoUrl: null,
      companyVerified: false,
      title,
      location: LOCATIONS[index % LOCATIONS.length] ?? 'Kathmandu, Nepal',
      workMode: MODES[index % MODES.length] ?? 'Hybrid',
      type: TYPES[index % TYPES.length] ?? 'Full-time',
      level: LEVELS[index % LEVELS.length] ?? 'Mid',
      salaryMinNpr: 80_000 + index * 2_000,
      salaryMaxNpr: 120_000 + index * 2_000,
      currency: 'NPR',
      // Spread across a month so the recency multiplier actually varies. The
      // JS oracle only ever sees this day-granularity string (rankJobs and
      // recencyBoost both operate on `postedDate`, never on a raw
      // timestamp), so time-of-day variation lives only on the SQL side --
      // see loadRankingFixture.
      postedDate: `2026-08-${day}`,
      expiresDate: null,
      tags: TAG_SETS[index % TAG_SETS.length] ?? [],
      summary: `${title} working across the product surface.`,
      description:
        index % 3 === 0
          ? 'Build React interfaces with TypeScript and ship them to production in Kathmandu.'
          : 'Work with a product engineering team on services and delivery tooling.',
      responsibilities: [],
      requirements: [],
      benefits: [],
      status: 'published',
      featured: false,
    })
  })
}

export async function loadRankingFixture(db: Database): Promise<void> {
  const at = Date.parse('2026-08-01T00:00:00Z')
  await db.insert(companies).values({
    id: COMPANY_ID,
    slug: 'fixture-labs',
    name: 'Fixture Labs',
    description: 'Ranking fixture company.',
    websiteUrl: null,
    logoUrl: null,
    location: 'Kathmandu, Nepal',
    verified: false,
    createdAt: at,
    updatedAt: at,
  })

  const fixture = buildRankingFixture()
  for (const [index, job] of fixture.entries()) {
    const midnight = Date.parse(`${job.postedDate}T00:00:00Z`)
    // Same-day fixture rows (index and index + 28) get different times of
    // day here; the resulting UTC calendar date is unchanged, so the
    // JS-oracle-facing `job.postedDate` above and the SQL-derived
    // `isoDate(postedAt)` in mapJob still agree.
    const postedAt = midnight + timeOffsetMs(index)
    if (postedAt - midnight >= DAY_MS) throw new Error('fixture time offset crossed a day boundary')

    await db.insert(jobs).values({
      id: job.id,
      slug: job.slug,
      companyId: COMPANY_ID,
      title: job.title,
      summary: job.summary,
      description: job.description,
      responsibilities: job.responsibilities,
      requirements: job.requirements,
      benefits: job.benefits,
      location: job.location,
      workMode: job.workMode,
      type: job.type,
      level: job.level,
      salaryMinNpr: job.salaryMinNpr,
      salaryMaxNpr: job.salaryMaxNpr,
      currency: 'NPR',
      tags: job.tags,
      status: 'published',
      featured: false,
      postedAt,
      expiresAt: null,
      createdAt: postedAt,
      updatedAt: postedAt,
      version: 1,
    })
    await indexJob(db, {
      id: job.id,
      title: job.title,
      tags: job.tags,
      companyName: 'Fixture Labs',
      location: job.location,
      summary: job.summary,
      description: job.description,
    })
  }
}
