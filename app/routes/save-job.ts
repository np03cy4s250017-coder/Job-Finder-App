import { redirect } from 'react-router'
import { z } from 'zod'

import { getViewer, safeReturnTo } from '../.server/request-auth'
import { getRuntimeEnv } from '../.server/env'
import { requireValidCsrf } from '../.server/security/csrf'
import { enforceRateLimit } from '../.server/security/request-limit'
import { getRuntimeServices } from '../.server/runtime'
import { ServiceError } from '../.server/services'
import type { Route } from './+types/save-job'

const saveJobSchema = z.object({
  jobId: z.string().min(1).max(128),
  intent: z.enum(['save', 'remove', 'toggle']),
})

export function loader() {
  return new Response('Method Not Allowed', {
    status: 405,
    headers: { Allow: 'POST' },
  })
}

export async function action({ request }: Route.ActionArgs) {
  const formData = await request.formData()
  await requireValidCsrf(request, formData, getRuntimeEnv().sessionSecret)
  const returnTo = safeReturnTo(formData.get('returnTo'))
  const viewer = await getViewer(request)

  if (viewer === null) {
    return redirect(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`, { status: 303 })
  }
  if (viewer.role !== 'candidate') {
    throw new Response('A candidate account is required to save jobs.', { status: 403 })
  }
  enforceRateLimit(request, 'save-job', viewer.id)

  const parsed = saveJobSchema.safeParse({
    jobId: formData.get('jobId'),
    intent: formData.get('intent'),
  })
  if (!parsed.success) throw new Response('Invalid save-job request.', { status: 400 })

  try {
    const { savedJobs } = await getRuntimeServices()
    const shouldRemove = parsed.data.intent === 'remove' || (
      parsed.data.intent === 'toggle' && await savedJobs.isSaved(viewer.id, parsed.data.jobId)
    )
    if (shouldRemove) await savedJobs.remove(viewer.id, parsed.data.jobId)
    else await savedJobs.save(viewer.id, parsed.data.jobId)
  } catch (error) {
    if (!(error instanceof ServiceError)) throw error
    const status = error.code === 'not_found' ? 404 : error.code === 'forbidden' ? 403 : 409
    throw new Response(error.message, { status })
  }

  return redirect(returnTo, { status: 303 })
}
