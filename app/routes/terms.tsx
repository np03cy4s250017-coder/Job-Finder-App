import { LegalDocument } from '../components'

const sections = [
  {
    title: 'Using DevJobs',
    paragraphs: [
      'You must provide accurate account and application information, keep your credentials private, and use the service only for lawful recruitment or job-seeking activity.',
      'Automated scraping, impersonation, fraudulent listings, application fees, harassment, and attempts to bypass access controls are prohibited.',
    ],
  },
  {
    title: 'Jobs and applications',
    paragraphs: [
      'Employers are responsible for their listings, hiring decisions, and compliance with employment law. Candidates are responsible for the materials they submit. DevJobs does not guarantee employment, applicants, compensation, or the accuracy of third-party statements.',
      'We may remove listings, applications, or accounts that create a safety, legal, or platform-integrity risk.',
    ],
  },
  {
    title: 'Availability and liability',
    paragraphs: [
      'The service may change or be interrupted while it is improved. To the extent permitted by law, DevJobs is provided without warranties and is not liable for indirect losses arising from hiring decisions or third-party conduct.',
    ],
  },
  {
    title: 'Account closure and changes',
    paragraphs: [
      'You may stop using the service at any time. We may suspend access for material violations of these terms. Material changes will be published here with a new effective date before they take effect.',
    ],
  },
] as const

export function meta() {
  return [{ title: 'Terms of service | DevJobs' }]
}

export default function TermsRoute() {
  return (
    <LegalDocument
      eyebrow="Legal"
      title="Terms of service"
      summary="These terms set the rules for candidate and employer use of DevJobs."
      sections={sections}
    />
  )
}
