// Measures the search path end to end (count + ranked page + facet union).
//
//   npm run bench
//
// Two things this benchmark tries hard to be honest about:
//
//  1. Vocabulary size drives OR-query cost. Search terms are joined with OR
//     (see toFtsMatchExpression), so a term appearing in most postings pulls
//     most of the table into the candidate set BM25 then has to sort. A
//     benchmark built from a handful of repeated words therefore measures a
//     pathological case, not a representative one. Both are reported: the
//     "worst case" row uses terms deliberately chosen to match a large share.
//
//  2. Corpus size. Nepal's tech job market is hundreds of live postings, so
//     500 is the realistic near-term figure and 5,000 is a decade of headroom.
//     Both are reported rather than only the flattering one.
import { it } from 'vitest'

import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { createDatabase } from '../app/.server/db/client.ts'
import { indexJob } from '../app/.server/db/fts.ts'
import { migrateDatabase } from '../app/.server/db/migrate.ts'
import { companies, jobs } from '../app/.server/db/schema.ts'
import { createJobsService } from '../app/.server/services/jobs.ts'

const CORPUS_SIZES = [500, 5_000]
const COMPANY_COUNT = 200
const ITERATIONS = 50
const WARMUP = 5

// A realistic posting draws from a wide vocabulary: titles, stacks, teams and
// cities differ from one another. The eight-word pool this script used before
// made a three-term OR query match ~75% of rows, which measured SQLite's sort
// throughput rather than the search path.
const ROLES = [
  'Engineer', 'Developer', 'Architect', 'Analyst', 'Administrator', 'Specialist',
  'Consultant', 'Lead', 'Manager', 'Designer', 'Scientist', 'Strategist',
]
const STACKS = [
  'React', 'TypeScript', 'Node', 'Go', 'Rust', 'Python', 'Django', 'Laravel',
  'Kotlin', 'Swift', 'Flutter', 'Vue', 'Svelte', 'Angular', 'Postgres', 'Redis',
  'Kubernetes', 'Terraform', 'GraphQL', 'Kafka', 'Spark', 'Airflow', 'Elixir',
  'Ruby', 'Scala', 'Clojure', 'Haskell', 'Julia', 'Solidity', 'Unity',
]
const DOMAINS = [
  'payments', 'logistics', 'telecom', 'banking', 'healthcare', 'education',
  'agriculture', 'tourism', 'insurance', 'retail', 'media', 'gaming',
  'security', 'observability', 'billing', 'identity', 'search', 'messaging',
]
const CITIES = [
  'Kathmandu', 'Lalitpur', 'Bhaktapur', 'Pokhara', 'Biratnagar', 'Butwal',
  'Dharan', 'Nepalgunj', 'Hetauda', 'Janakpur',
]
const VERBS = [
  'Design', 'Operate', 'Scale', 'Migrate', 'Instrument', 'Harden', 'Automate',
  'Refactor', 'Document', 'Benchmark', 'Deploy', 'Monitor',
]

const pick = (list, index) => list[index % list.length]

function buildJob(index) {
  const stack = pick(STACKS, index)
  const role = pick(ROLES, index * 3 + 1)
  const domain = pick(DOMAINS, index * 5 + 2)
  const city = pick(CITIES, index * 7 + 3)
  const title = `${index % 4 === 0 ? 'Senior ' : ''}${stack} ${role}`

  // A real posting talks about ITS OWN stack, domain and city; it does not name
  // every technology in the industry. Cycling the whole vocabulary through each
  // description would put every term in every row, so even a deliberately
  // narrow query would match 100% of the corpus and the benchmark would measure
  // nothing but sort throughput. Keep each description inside a small
  // vocabulary derived from this job, plus one neighbouring stack.
  const neighbour = pick(STACKS, index * 11 + 5)
  const description = Array.from(
    { length: 18 },
    (_, sentence) =>
      `${pick(VERBS, index + sentence)} ${sentence % 3 === 0 ? neighbour : stack} services for ` +
      `${domain} teams in ${city}.`,
  ).join(' ')

  return {
    title,
    summary: `${title} building ${domain} systems from ${city}.`,
    description,
    tags: [stack, pick(STACKS, index * 11 + 5), domain],
    location: `${city}, Nepal`,
  }
}

async function seedCorpus(handle, jobCount) {
  const at = Date.now()

  for (let index = 0; index < COMPANY_COUNT; index += 1) {
    await handle.db.insert(companies).values({
      id: `c-${index}`,
      slug: `company-${index}`,
      name: `${pick(DOMAINS, index)} ${pick(CITIES, index * 3)} Labs`,
      description: 'Benchmark company.',
      websiteUrl: null,
      logoUrl: null,
      location: 'Kathmandu, Nepal',
      verified: index % 3 === 0,
      createdAt: at,
      updatedAt: at,
    })
  }

  for (let index = 0; index < jobCount; index += 1) {
    const content = buildJob(index)
    const row = {
      id: `j-${index}`,
      slug: `job-${index}`,
      companyId: `c-${index % COMPANY_COUNT}`,
      title: content.title,
      summary: content.summary,
      description: content.description,
      responsibilities: [],
      requirements: [],
      benefits: [],
      location: content.location,
      workMode: ['On-site', 'Hybrid', 'Remote'][index % 3],
      type: ['Full-time', 'Part-time', 'Contract', 'Internship'][index % 4],
      level: ['Intern', 'Junior', 'Mid', 'Senior'][index % 4],
      salaryMinNpr: 60_000 + (index % 50) * 5_000,
      salaryMaxNpr: 120_000 + (index % 50) * 5_000,
      currency: 'NPR',
      tags: content.tags,
      status: 'published',
      featured: false,
      // Deliberately not midnight-aligned: real publishJob writes now.getTime(),
      // and midnight-aligned fixtures hid a ranking bug here for four tasks.
      postedAt: at - (index % 90) * 86_400_000 - (index % 37) * 613_000,
      expiresAt: null,
      createdAt: at,
      updatedAt: at,
      version: 1,
    }
    await handle.db.insert(jobs).values(row)
    await indexJob(handle.db, {
      id: row.id,
      title: row.title,
      tags: content.tags,
      companyName: `Company ${index % COMPANY_COUNT}`,
      location: row.location,
      summary: row.summary,
      description: row.description,
    })
  }
}

const SCENARIOS = [
  { label: 'browse, no query', q: '' },
  { label: 'narrow 2 terms', q: 'rust kathmandu' },
  { label: 'realistic 3 terms', q: 'senior react engineer' },
  { label: 'worst case: broad terms', q: 'engineer developer services teams' },
]

async function measure(service, q) {
  for (let run = 0; run < WARMUP; run += 1) {
    await service.list({ query: { q }, page: 1, pageSize: 20 })
  }

  const samples = []
  let total = 0
  for (let run = 0; run < ITERATIONS; run += 1) {
    const started = performance.now()
    const result = await service.list({ query: { q }, page: 1, pageSize: 20 })
    samples.push(performance.now() - started)
    total = result.total
  }

  samples.sort((a, b) => a - b)
  return {
    p50: samples[Math.floor(samples.length * 0.5)],
    p95: samples[Math.floor(samples.length * 0.95)],
    total,
  }
}

it('measures the search path across corpus sizes and query shapes', async () => {
  for (const jobCount of CORPUS_SIZES) {
    const path = join(tmpdir(), `devjobs-bench-${randomUUID()}.db`)
    const handle = createDatabase({ url: pathToFileURL(path).href })
    await handle.ready
    await migrateDatabase(handle)
    await seedCorpus(handle, jobCount)

    const service = createJobsService(handle.db)
    console.log(`\njobs=${jobCount} companies=${COMPANY_COUNT} iterations=${ITERATIONS}`)
    console.log('  scenario                    matched          p50      p95')

    for (const { label, q } of SCENARIOS) {
      const { p50, p95, total } = await measure(service, q)
      const share = `${((total / jobCount) * 100).toFixed(0)}%`
      console.log(
        `  ${label.padEnd(26)} ${String(total).padStart(5)} (${share.padStart(4)})` +
          ` ${p50.toFixed(1).padStart(8)}ms ${p95.toFixed(1).padStart(6)}ms`,
      )
    }

    handle.close()
    for (const suffix of ['', '-shm', '-wal']) {
      try {
        rmSync(`${path}${suffix}`, { force: true })
      } catch {
        // Windows can hold the handle until the process exits.
      }
    }
  }
})
