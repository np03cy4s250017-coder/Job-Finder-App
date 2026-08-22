import { redirect, type ActionFunctionArgs, type LoaderFunctionArgs } from 'react-router'

import { getRuntimeEnv } from '../.server/env'
import { requireViewer } from '../.server/request-auth'
import { getRuntimeServices } from '../.server/runtime'
import { requireValidCsrf } from '../.server/security/csrf'
import { ServiceError } from '../.server/services'
import { InvalidApplicationTransitionError } from '../domain'

export function loader({ params }: LoaderFunctionArgs) {
  const applicationId = params.applicationId
  return redirect(applicationId === undefined ? '/applications' : `/applications/${applicationId}`)
}

export async function action({ request, params }: ActionFunctionArgs) {
  const viewer = await requireViewer(request, ['candidate'])
  const applicationId = params.applicationId
  if (applicationId === undefined) throw new Response('Application was not found.', { status: 404 })

  const formData = await request.formData()
  await requireValidCsrf(request, formData, getRuntimeEnv().sessionSecret)

  try {
    const { applications } = await getRuntimeServices()
    await applications.withdraw(viewer.id, applicationId)
    return redirect(`/applications/${applicationId}?withdrawn=1`, { status: 303 })
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') {
      throw new Response(error.message, { status: 404 })
    }
    if (
      error instanceof InvalidApplicationTransitionError ||
      (error instanceof ServiceError && (error.code === 'conflict' || error.code === 'invalid_state'))
    ) {
      return redirect(`/applications/${applicationId}?withdrawError=state`, { status: 303 })
    }
    throw error
  }
}
