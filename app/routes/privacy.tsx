import { LegalDocument } from '../components'

const sections = [
  {
    title: 'Information we process',
    paragraphs: [
      'DevJobs stores account details, candidate profile information, saved jobs, applications, employer listings, and hiring-pipeline activity needed to provide the service.',
      'Passwords are stored as one-way Argon2id hashes. Session tokens are stored as hashes and sent in secure, HTTP-only cookies. Do not submit sensitive identity, financial, or medical information in a cover letter.',
    ],
  },
  {
    title: 'How information is used',
    paragraphs: [
      'We use this information to authenticate accounts, return relevant jobs, deliver applications to the selected employer, preserve application history, protect the service, and diagnose reliability problems.',
      'Application materials are available only to authorized members of the employer workspace for the job you selected. We do not sell candidate data.',
    ],
  },
  {
    title: 'Retention and choices',
    paragraphs: [
      'Application events are retained to preserve an auditable hiring history. Session records expire automatically. A production operator must publish a support channel for access, correction, export, and deletion requests before accepting public registrations.',
    ],
  },
  {
    title: 'Processors and security',
    paragraphs: [
      "The hosting and database providers process data only to operate the application. Reasonable technical safeguards reduce risk, but no internet service can promise absolute security. Material incidents will be handled under the operator's response process and applicable law.",
    ],
  },
] as const

export function meta() {
  return [{ title: 'Privacy policy | DevJobs' }]
}

export default function PrivacyRoute() {
  return (
    <LegalDocument
      eyebrow="Privacy"
      title="Privacy policy"
      summary="This policy explains what DevJobs stores and how candidate and employer data is used."
      sections={sections}
    />
  )
}
