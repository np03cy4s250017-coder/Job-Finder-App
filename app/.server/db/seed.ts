import { hashPassword } from '../auth/password'
import type { Database } from './client'
import { candidateProfiles, companies, companyMembers, jobs, users } from './schema'

export const DEMO_ACCOUNTS = Object.freeze({
  candidate: {
    id: 'user-candidate-demo',
    email: 'candidate@devjobs.local',
    password: 'Candidate!2026',
    name: 'Aarav Shrestha',
  },
  employer: {
    id: 'user-employer-demo',
    email: 'employer@devjobs.local',
    password: 'Employer!2026',
    name: 'Maya Rai',
  },
  companyId: 'company-everest-systems',
})

export type SeedMode = 'never' | 'when-empty' | 'always'

export interface SeedResult {
  readonly seeded: boolean
  readonly candidateId: string
  readonly employerId: string
  readonly employerCompanyId: string
  readonly jobIds: readonly string[]
}

const NOW = Date.parse('2026-08-21T00:00:00Z')
const DEFAULT_EXPIRES_AT = Date.parse('2026-09-30T23:59:59Z')

const COMPANY_SEEDS = [
  ['company-himalayan-tech', 'himalayan-tech-solutions', 'Himalayan Tech Solutions', 'Kathmandu, Nepal'],
  ['company-everest-systems', 'everest-systems', 'Everest Systems', 'Lalitpur, Nepal'],
  ['company-pokhara-bytes', 'pokhara-bytes', 'Pokhara Bytes', 'Pokhara, Nepal'],
  ['company-kathmandu-digital', 'kathmandu-digital', 'Kathmandu Digital', 'Kathmandu, Nepal'],
  ['company-cloud-nepal', 'cloud-nepal', 'Cloud Nepal', 'Lalitpur, Nepal'],
  ['company-mithila-lab', 'mithila-software-lab', 'Mithila Software Lab', 'Janakpur, Nepal'],
  ['company-koshi-commerce', 'koshi-commerce', 'Koshi Commerce', 'Biratnagar, Nepal'],
  ['company-open-himalaya', 'open-himalaya', 'Open Himalaya', 'Remote, Nepal'],
] as const

const JOB_SEEDS = [
  {
    id: 'job-himalayan-frontend',
    slug: 'junior-frontend-developer-himalayan-tech',
    companyId: 'company-himalayan-tech',
    title: 'Junior Frontend Developer',
    summary: 'Build accessible React interfaces with guidance from a senior product team.',
    description: 'Turn product designs into accessible React interfaces for products used by growing Nepalese businesses. You will contribute to a shared design system, browser testing, and measured performance improvements.',
    responsibilities: ['Build and test reusable React components.', 'Partner with design on accessible interaction details.', 'Review performance and browser compatibility.'],
    requirements: ['Strong JavaScript and CSS foundations.', 'At least one production or substantial personal React project.', 'Clear written communication.'],
    benefits: ['Learning budget.', 'Mentored delivery.', 'Flexible start times.'],
    location: 'Kathmandu, Nepal',
    workMode: 'Hybrid' as const,
    type: 'Full-time' as const,
    level: 'Junior' as const,
    salaryMinNpr: 45_000,
    salaryMaxNpr: 70_000,
    tags: ['JavaScript', 'React', 'CSS'],
    postedAt: Date.parse('2026-08-20T00:00:00Z'),
    featured: false,
  },
  {
    id: 'job-everest-react',
    slug: 'senior-react-engineer-everest-systems',
    companyId: 'company-everest-systems',
    title: 'Senior React Engineer',
    summary: 'Lead a five-person squad building enterprise workflow software.',
    description: 'Own frontend architecture and hands-on delivery for a mature workflow platform. The role combines product engineering, technical planning, accessibility, and thoughtful mentoring.',
    responsibilities: ['Set frontend technical direction.', 'Ship production features with the squad.', 'Coach engineers through design and code review.'],
    requirements: ['Five years of frontend product experience.', 'Advanced React and TypeScript knowledge.', 'Experience operating frontend systems in production.'],
    benefits: ['Remote-first work.', 'Private health coverage.', 'Annual learning allowance.'],
    location: 'Lalitpur, Nepal',
    workMode: 'Remote' as const,
    type: 'Full-time' as const,
    level: 'Senior' as const,
    salaryMinNpr: 190_000,
    salaryMaxNpr: 260_000,
    tags: ['React', 'TypeScript', 'GraphQL'],
    postedAt: Date.parse('2026-08-19T00:00:00Z'),
    featured: true,
  },
  {
    id: 'job-pokhara-python',
    slug: 'python-platform-developer-pokhara-bytes',
    companyId: 'company-pokhara-bytes',
    title: 'Python Platform Developer',
    summary: 'Build APIs and background services for a regional travel platform.',
    description: 'Develop reliable Django services, improve relational data models, and extend observability for a travel platform operating across South Asia.',
    responsibilities: ['Design and ship API changes.', 'Improve database performance.', 'Participate in service operations.'],
    requirements: ['Production Python experience.', 'Working PostgreSQL knowledge.', 'Comfort with automated tests.'],
    benefits: ['Hybrid schedule.', 'Equipment allowance.', 'Quarterly team retreats.'],
    location: 'Pokhara, Nepal',
    workMode: 'Hybrid' as const,
    type: 'Full-time' as const,
    level: 'Mid' as const,
    salaryMinNpr: 110_000,
    salaryMaxNpr: 155_000,
    tags: ['Python', 'Django', 'PostgreSQL'],
    postedAt: Date.parse('2026-08-18T00:00:00Z'),
    featured: false,
  },
  {
    id: 'job-kathmandu-product-designer',
    slug: 'product-designer-kathmandu-digital',
    companyId: 'company-kathmandu-digital',
    title: 'Product Designer',
    summary: 'Own discovery and interaction design for a commerce redesign.',
    description: 'Lead research, prototyping, and usability testing for a six-month commerce engagement while working directly with product and engineering leads.',
    responsibilities: ['Plan customer research.', 'Create testable prototypes.', 'Document interaction decisions.'],
    requirements: ['A portfolio showing shipped product work.', 'Strong Figma proficiency.', 'Experience running usability sessions.'],
    benefits: ['Flexible contract schedule.', 'Research budget.', 'Studio equipment.'],
    location: 'Kathmandu, Nepal',
    workMode: 'On-site' as const,
    type: 'Contract' as const,
    level: 'Mid' as const,
    salaryMinNpr: 90_000,
    salaryMaxNpr: 130_000,
    tags: ['Figma', 'Research', 'Prototyping'],
    postedAt: Date.parse('2026-08-16T00:00:00Z'),
    featured: false,
  },
  {
    id: 'job-cloud-devops',
    slug: 'senior-devops-engineer-cloud-nepal',
    companyId: 'company-cloud-nepal',
    title: 'Senior DevOps Engineer',
    summary: 'Improve a multi-account AWS platform and its incident readiness.',
    description: 'Build reusable infrastructure modules, improve delivery pipelines, and raise observability standards for a fast-growing cloud platform.',
    responsibilities: ['Own infrastructure modules.', 'Improve deployment safety.', 'Lead incident reviews.'],
    requirements: ['Production AWS and Kubernetes experience.', 'Strong Terraform practices.', 'Operational incident experience.'],
    benefits: ['Remote-first team.', 'On-call allowance.', 'Certification budget.'],
    location: 'Lalitpur, Nepal',
    workMode: 'Remote' as const,
    type: 'Full-time' as const,
    level: 'Senior' as const,
    salaryMinNpr: 210_000,
    salaryMaxNpr: 285_000,
    tags: ['AWS', 'Kubernetes', 'Terraform'],
    postedAt: Date.parse('2026-08-15T00:00:00Z'),
    featured: true,
  },
  {
    id: 'job-mithila-qa',
    slug: 'qa-automation-engineer-mithila-lab',
    companyId: 'company-mithila-lab',
    title: 'QA Automation Engineer',
    summary: 'Build reliable browser and API checks around a payments product.',
    description: 'Own critical Playwright and API coverage, diagnose flaky checks, and help feature teams move quality feedback earlier in delivery.',
    responsibilities: ['Maintain critical E2E journeys.', 'Build API integration coverage.', 'Improve test diagnostics.'],
    requirements: ['Automation experience with a modern test framework.', 'API testing fundamentals.', 'Comfort debugging CI failures.'],
    benefits: ['Remote work.', 'Home office allowance.', 'Conference budget.'],
    location: 'Janakpur, Nepal',
    workMode: 'Remote' as const,
    type: 'Full-time' as const,
    level: 'Mid' as const,
    salaryMinNpr: 95_000,
    salaryMaxNpr: 135_000,
    tags: ['Playwright', 'API Testing', 'CI/CD'],
    postedAt: Date.parse('2026-08-12T00:00:00Z'),
    featured: false,
  },
  {
    id: 'job-koshi-go',
    slug: 'go-backend-engineer-koshi-commerce',
    companyId: 'company-koshi-commerce',
    title: 'Go Backend Engineer',
    summary: 'Develop inventory and order services for independent retailers.',
    description: 'Ship small, explicit services backed by PostgreSQL and Kafka, with an emphasis on measurable reliability and clear contracts.',
    responsibilities: ['Design service contracts.', 'Build observable Go services.', 'Review data consistency failures.'],
    requirements: ['Professional Go experience.', 'Relational database fluency.', 'Knowledge of asynchronous systems.'],
    benefits: ['Remote-friendly schedule.', 'Health coverage.', 'Annual performance bonus.'],
    location: 'Biratnagar, Nepal',
    workMode: 'Remote' as const,
    type: 'Full-time' as const,
    level: 'Mid' as const,
    salaryMinNpr: 130_000,
    salaryMaxNpr: 180_000,
    tags: ['Go', 'PostgreSQL', 'Kafka'],
    postedAt: Date.parse('2026-08-10T00:00:00Z'),
    featured: false,
  },
  {
    id: 'job-open-himalaya-writer',
    slug: 'developer-documentation-writer-open-himalaya',
    companyId: 'company-open-himalaya',
    title: 'Developer Documentation Writer',
    summary: 'Write task-focused guides for an open-source developer platform.',
    description: 'Test every example, improve the documentation contribution workflow, and partner with engineers on clear API reference material.',
    responsibilities: ['Write and test developer guides.', 'Maintain documentation quality checks.', 'Interview engineers and users.'],
    requirements: ['Strong technical writing samples.', 'API and Git familiarity.', 'Ability to test code examples.'],
    benefits: ['Fully remote.', 'Flexible part-time hours.', 'Open-source contribution time.'],
    location: 'Remote, Nepal',
    workMode: 'Remote' as const,
    type: 'Part-time' as const,
    level: 'Mid' as const,
    salaryMinNpr: 70_000,
    salaryMaxNpr: 100_000,
    tags: ['Technical Writing', 'APIs', 'Git'],
    postedAt: Date.parse('2026-08-01T00:00:00Z'),
    featured: false,
  },
] as const

export async function seedDatabase(
  db: Database,
  mode: SeedMode = 'when-empty',
): Promise<SeedResult> {
  const result = {
    candidateId: DEMO_ACCOUNTS.candidate.id,
    employerId: DEMO_ACCOUNTS.employer.id,
    employerCompanyId: DEMO_ACCOUNTS.companyId,
    jobIds: JOB_SEEDS.map(({ id }) => id),
  }
  if (mode === 'never') return { seeded: false, ...result }

  const existing = await db.select({ id: users.id }).from(users).limit(1)
  if (mode === 'when-empty' && existing.length > 0) return { seeded: false, ...result }

  const [candidatePasswordHash, employerPasswordHash] = await Promise.all([
    hashPassword(DEMO_ACCOUNTS.candidate.password),
    hashPassword(DEMO_ACCOUNTS.employer.password),
  ])

  await db.transaction(async (tx) => {
    await tx
      .insert(users)
      .values([
        {
          id: DEMO_ACCOUNTS.candidate.id,
          email: DEMO_ACCOUNTS.candidate.email,
          name: DEMO_ACCOUNTS.candidate.name,
          passwordHash: candidatePasswordHash,
          role: 'candidate',
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          id: DEMO_ACCOUNTS.employer.id,
          email: DEMO_ACCOUNTS.employer.email,
          name: DEMO_ACCOUNTS.employer.name,
          passwordHash: employerPasswordHash,
          role: 'employer',
          createdAt: NOW,
          updatedAt: NOW,
        },
      ])
      .onConflictDoNothing()

    await tx
      .insert(candidateProfiles)
      .values({
        userId: DEMO_ACCOUNTS.candidate.id,
        headline: 'Frontend engineer building accessible product interfaces',
        location: 'Kathmandu, Nepal',
        remotePreference: true,
        salaryMinNpr: 100_000,
        bio: 'Product-minded engineer focused on accessible React applications.',
        updatedAt: NOW,
      })
      .onConflictDoNothing()

    await tx
      .insert(companies)
      .values(
        COMPANY_SEEDS.map(([id, slug, name, location]) => ({
          id,
          slug,
          name,
          description: `${name} builds practical technology products with teams in Nepal.`,
          websiteUrl: null,
          logoUrl: null,
          location,
          verified: id === DEMO_ACCOUNTS.companyId,
          createdAt: NOW,
          updatedAt: NOW,
        })),
      )
      .onConflictDoNothing()

    await tx
      .insert(companyMembers)
      .values({
        companyId: DEMO_ACCOUNTS.companyId,
        userId: DEMO_ACCOUNTS.employer.id,
        role: 'owner',
        createdAt: NOW,
      })
      .onConflictDoNothing()

    await tx
      .insert(jobs)
      .values(
        JOB_SEEDS.map((job) => ({
          ...job,
          currency: 'NPR',
          status: 'published' as const,
          expiresAt: DEFAULT_EXPIRES_AT,
          createdAt: job.postedAt,
          updatedAt: job.postedAt,
          version: 1,
        })),
      )
      .onConflictDoNothing()
  })

  return { seeded: true, ...result }
}
