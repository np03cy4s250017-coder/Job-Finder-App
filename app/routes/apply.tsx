import {
  data,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router'

import { getRuntimeEnv } from '../.server/env'
import { requireViewer } from '../.server/request-auth'
import { getRuntimeServices } from '../.server/runtime'
import { requireValidCsrf } from '../.server/security/csrf'
import { enforceRateLimit } from '../.server/security/request-limit'
import { ServiceError } from '../.server/services'
import { parsePublicResumeUrl } from '../domain'
import {
  ApplicationFormPanel,
  type ApplicationFormErrors,
} from '../components/ApplicationUI'
import { useRootData } from '../root'

interface ApplyActionData {
  readonly errors: ApplicationFormErrors
  readonly values: {
    readonly coverLetter: string
    readonly resumeUrl: string
  }
}

type MutableApplicationFormErrors = {
  -readonly [Key in keyof ApplicationFormErrors]: ApplicationFormErrors[Key]
}

function valuesFrom(formData: FormData): ApplyActionData['values'] {
  const coverLetter = formData.get('coverLetter')
  const resumeUrl = formData.get('resumeUrl')
  return {
    coverLetter: typeof coverLetter === 'string' ? coverLetter.slice(0, 4_000) : '',
    resumeUrl: typeof resumeUrl === 'string' ? resumeUrl.slice(0, 2_000) : '',
  }
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const viewer = await requireViewer(request, ['candidate'])
  const slug = params.slug
  if (slug === undefined) throw new Response('Job was not found.', { status: 404 })

  const { jobs, applications } = await getRuntimeServices()
  const [job, candidateApplications] = await Promise.all([
    jobs.getBySlug(slug, viewer.id),
    applications.list(viewer.id),
  ])
  if (job === null) throw new Response('This job is no longer accepting applications.', { status: 404 })

  const existing = candidateApplications.find((application) => application.jobId === job.id)
  if (existing !== undefined) return redirect(`/applications/${existing.id}`)

  return { job }
}

export async function action({ request, params }: ActionFunctionArgs) {
  const viewer = await requireViewer(request, ['candidate'])
  const formData = await request.formData()
  await requireValidCsrf(request, formData, getRuntimeEnv().sessionSecret)
  enforceRateLimit(request, 'apply', viewer.id)

  const values = valuesFrom(formData)
  const errors: MutableApplicationFormErrors = {}
  const jobId = formData.get('jobId')
  const coverLetterValue = formData.get('coverLetter')
  const coverLetter = typeof coverLetterValue === 'string' ? coverLetterValue.trim() : ''
  const resume = parsePublicResumeUrl(formData.get('resumeUrl'))

  if (typeof jobId !== 'string' || jobId.length === 0 || jobId.length > 128) {
    errors.form = 'The job could not be identified.'
  }
  if (coverLetter.length < 20) errors.coverLetter = 'Write at least 20 characters.'
  else if (coverLetter.length > 4_000) errors.coverLetter = 'Keep the cover letter under 4,000 characters.'
  if (resume.error !== undefined) errors.resumeUrl = resume.error
  if (formData.get('consent') !== '1') errors.consent = 'Confirm the application before submitting.'

  const slug = params.slug
  if (slug === undefined) throw new Response('Job was not found.', { status: 404 })
  const runtime = await getRuntimeServices()
  const job = await runtime.jobs.getBySlug(slug, viewer.id)
  if (job === null || job.id !== jobId) errors.form = 'This job is no longer accepting applications.'

  if (Object.keys(errors).length > 0 || job === null || typeof jobId !== 'string') {
    return data<ApplyActionData>({ errors, values }, { status: 400 })
  }

  try {
    const application = await runtime.applications.apply(viewer.id, {
      jobId,
      coverLetter,
      resumeUrl: resume.value,
    })
    return redirect(`/applications/${application.id}?submitted=1`, { status: 303 })
  } catch (error) {
    if (error instanceof ServiceError) {
      const status = error.code === 'conflict' ? 409 : error.code === 'not_found' ? 404 : 400
      return data<ApplyActionData>(
        { errors: { form: error.message }, values },
        { status },
      )
    }
    throw error
  }
}

export function meta() {
  return [{ title: 'Apply | DevJobs' }]
}

export default function ApplyRoute() {
  const { job } = useLoaderData<typeof loader>()
  const { csrfToken } = useRootData()
  const actionData = useActionData<typeof action>() as ApplyActionData | undefined
  const navigation = useNavigation()

  return (
    <>
      <title>{`Apply for ${job.title} | DevJobs`}</title>
      <ApplicationFormPanel
        job={job}
        csrfToken={csrfToken}
        errors={actionData?.errors}
        defaultCoverLetter={actionData?.values.coverLetter}
        defaultResumeUrl={actionData?.values.resumeUrl}
        pending={navigation.state === 'submitting'}
      />
    </>
  )
}
