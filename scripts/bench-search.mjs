// Measures the search path against a realistic catalogue. Run with:
//   node scripts/bench-search.mjs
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

const JOB_COUNT = 5_000
const COMPANY_COUNT = 200
const ITERATIONS = 50
const WORDS = ['react', 'typescript', 'node', 'go', 'platform', 'kathmandu', 'senior', 'remote']

const path = join(tmpdir(), `devjobs-bench-${randomUUID()}.db`)
const handle = createDatabase({ url: pathToFileURL(path).href })
await handle.ready
await migrateDatabase(handle)

const at = Date.now()
const filler = 'Deliver reliable software with a small product team. '.repeat(60)

for (let index = 0; index < COMPANY_COUNT; index += 1) {
  await handle.db.insert(companies).values({
    id: `c-${index}`,
    slug: `company-${index}`,
    name: `Company ${index}`,
    description: 'Benchmark company.',
    websiteUrl: null,
    logoUrl: null,
    location: 'Kathmandu, Nepal',
    verified: false,
    createdAt: at,
    updatedAt: at,
  })
}

for (let index = 0; index < JOB_COUNT; index += 1) {
  const title = `${WORDS[index % WORDS.length]} engineer ${index}`
  const tags = [WORDS[(index + 1) % WORDS.length], WORDS[(index + 3) % WORDS.length]]
  const row = {
    id: `j-${index}`,
    slug: `job-${index}`,
    companyId: `c-${index % COMPANY_COUNT}`,
    title,
    summary: `${title} working across the product surface.`,
    // Descriptions are the field the old JS ranker scanned with a regex, so the
    // benchmark is meaningless without realistic length.
    description: filler,
    responsibilities: [],
    requirements: [],
    benefits: [],
    location: 'Kathmandu, Nepal',
    workMode: ['On-site', 'Hybrid', 'Remote'][index % 3],
    type: ['Full-time', 'Part-time', 'Contract', 'Internship'][index % 4],
    level: ['Intern', 'Junior', 'Mid', 'Senior'][index % 4],
    salaryMinNpr: 60_000 + (index % 50) * 5_000,
    salaryMaxNpr: 120_000 + (index % 50) * 5_000,
    currency: 'NPR',
    tags,
    status: 'published',
    featured: false,
    postedAt: at - (index % 90) * 86_400_000,
    expiresAt: null,
    createdAt: at,
    updatedAt: at,
    version: 1,
  }
  await handle.db.insert(jobs).values(row)
  await indexJob(handle.db, {
    id: row.id,
    title: row.title,
    tags,
    companyName: `Company ${index % COMPANY_COUNT}`,
    location: row.location,
    summary: row.summary,
    description: row.description,
  })
}

const service = createJobsService(handle.db)
const samples = []
for (let run = 0; run < ITERATIONS; run += 1) {
  const started = performance.now()
  await service.list({ query: { q: 'senior react typescript' }, page: 1, pageSize: 20 })
  samples.push(performance.now() - started)
}

samples.sort((a, b) => a - b)
const at50 = samples[Math.floor(samples.length * 0.5)]
const at95 = samples[Math.floor(samples.length * 0.95)]
console.log(`jobs=${JOB_COUNT} iterations=${ITERATIONS}`)
console.log(`p50=${at50.toFixed(1)}ms p95=${at95.toFixed(1)}ms`)

handle.close()
for (const suffix of ['', '-shm', '-wal']) {
  try {
    rmSync(`${path}${suffix}`, { force: true })
  } catch {
    // Windows can hold the handle until the process exits.
  }
}
