import { BookmarkMinus, BriefcaseBusiness } from 'lucide-react'
import {
  data,
  Form,
  Link,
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
import { ServiceError } from '../.server/services'
import { JobResultRow, PageState } from '../components'
import { useRootData } from '../root'

interface SavedActionData {
  readonly error: string
}

export async function loader({ request }: LoaderFunctionArgs) {
  const viewer = await requireViewer(request, ['candidate'])
  const { savedJobs } = await getRuntimeServices()
  const jobs = await savedJobs.list(viewer.id)
  const updated = new URL(request.url).searchParams.get('updated')
  const message =
    updated === 'removed'
      ? 'The job was removed from your saved list.'
      : updated === 'saved'
        ? 'The job was saved.'
        : null

  return { jobs, message }
}

export async function action({ request }: ActionFunctionArgs) {
  const viewer = await requireViewer(request, ['candidate'])
  const formData = await request.formData()
  await requireValidCsrf(request, formData, getRuntimeEnv().sessionSecret)

  const jobId = formData.get('jobId')
  const intent = formData.get('intent')
  if (
    typeof jobId !== 'string' ||
    jobId.length === 0 ||
    jobId.length > 128 ||
    (intent !== 'save' && intent !== 'remove')
  ) {
    return data<SavedActionData>({ error: 'The saved-job request was incomplete.' }, { status: 400 })
  }

  try {
    const { savedJobs } = await getRuntimeServices()
    if (intent === 'save') await savedJobs.save(viewer.id, jobId)
    else await savedJobs.remove(viewer.id, jobId)
    return redirect(`/saved?updated=${intent === 'save' ? 'saved' : 'removed'}`, { status: 303 })
  } catch (error) {
    if (error instanceof ServiceError) {
      const status = error.code === 'not_found' ? 404 : error.code === 'forbidden' ? 403 : 409
      return data<SavedActionData>({ error: error.message }, { status })
    }
    throw error
  }
}

export function meta() {
  return [{ title: 'Saved jobs | DevJobs' }]
}

export default function SavedJobsRoute() {
  const { jobs, message } = useLoaderData<typeof loader>()
  const { csrfToken } = useRootData()
  const actionData = useActionData<typeof action>() as SavedActionData | undefined
  const navigation = useNavigation()
  const pendingJobId = navigation.formData?.get('jobId')

  return (
    <main id="main" className="page-shell saved-jobs-page" tabIndex={-1}>
      <header className="section-heading section-heading--page">
        <div>
          <p className="eyebrow">Your shortlist</p>
          <h1>Saved jobs</h1>
          <p>Keep promising roles together while you decide where to apply.</p>
        </div>
        <Link className="button button--secondary" to="/jobs">
          <BriefcaseBusiness size={18} aria-hidden="true" />
          Browse jobs
        </Link>
      </header>

      <p className="result-count" role="status">
        {jobs.length} {jobs.length === 1 ? 'saved role' : 'saved roles'}
      </p>
      {message ? <p className="form-success" role="status">{message}</p> : null}
      {actionData?.error ? <p className="form-alert" role="alert">{actionData.error}</p> : null}

      {jobs.length === 0 ? (
        <PageState
          kind="empty"
          title="No saved jobs yet"
          message="Save a role from the jobs list and it will appear here."
          action={<Link className="button button--primary" to="/jobs">Browse open roles</Link>}
        />
      ) : (
        <ul className="job-results-list saved-job-list">
          {jobs.map((job) => {
            const isPending = navigation.state === 'submitting' && pendingJobId === job.id
            return (
              <li className="saved-job-list__item" key={job.id}>
                <JobResultRow job={job} saved />
                <Form className="saved-job-list__action" method="post" action="/saved">
                  <input type="hidden" name="csrf" value={csrfToken} />
                  <input type="hidden" name="jobId" value={job.id} />
                  <input type="hidden" name="intent" value="remove" />
                  <button className="button button--quiet" type="submit" disabled={isPending}>
                    <BookmarkMinus size={18} aria-hidden="true" />
                    {isPending ? 'Removing...' : 'Remove'}
                  </button>
                </Form>
              </li>
            )
          })}
        </ul>
      )}
    </main>
  )
}
