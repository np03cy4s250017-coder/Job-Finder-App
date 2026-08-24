import { data, redirect, useNavigation } from 'react-router'

import { AuthFormView } from '../components'
import { getViewer, safeReturnTo, sessionCookieHeader } from '../.server/request-auth'
import { getRuntimeServices } from '../.server/runtime'
import { getRuntimeEnv } from '../.server/env'
import { requireValidCsrf } from '../.server/security/csrf'
import { enforceRateLimit } from '../.server/security/request-limit'
import { useRootData } from '../root'
import type { Route } from './+types/register'
import {
  authServiceError,
  authValidationErrors,
  authValues,
  registrationSchema,
} from './_auth-route'

export async function loader({ request }: Route.LoaderArgs) {
  const returnTo = safeReturnTo(new URL(request.url).searchParams.get('returnTo'))
  if ((await getViewer(request)) !== null) return redirect(returnTo)
  return { returnTo }
}

export async function action({ request }: Route.ActionArgs) {
  const formData = await request.formData()
  await requireValidCsrf(request, formData, getRuntimeEnv().sessionSecret)
  enforceRateLimit(request, 'register')
  const values = authValues(formData)
  const parsed = registrationSchema.safeParse({
    name: formData.get('name'),
    email: formData.get('email'),
    password: formData.get('password'),
    acceptedTerms: formData.get('acceptedTerms'),
  })

  if (!parsed.success) {
    return data(
      { errors: authValidationErrors(parsed.error), values },
      { status: 400 },
    )
  }

  try {
    const { auth } = await getRuntimeServices()
    const result = await auth.registerCandidate({
      name: parsed.data.name,
      email: parsed.data.email,
      password: parsed.data.password,
    })
    const returnTo = safeReturnTo(new URL(request.url).searchParams.get('returnTo'))
    return redirect(returnTo, {
      status: 303,
      headers: { 'Set-Cookie': sessionCookieHeader(request, result.session) },
    })
  } catch (error) {
    const errors = authServiceError(error)
    if (errors === null) throw error
    return data({ errors, values }, { status: 400 })
  }
}

export function meta() {
  return [
    { title: 'Create a candidate account | DevJobs' },
    { name: 'description', content: 'Create a DevJobs account to save roles and track applications.' },
  ]
}

export default function Register({ loaderData, actionData }: Route.ComponentProps) {
  const { csrfToken } = useRootData()
  const navigation = useNavigation()
  const returnQuery = loaderData.returnTo === '/jobs'
    ? ''
    : `?returnTo=${encodeURIComponent(loaderData.returnTo)}`

  return (
    <AuthFormView
      mode="register"
      action={`/register${returnQuery}`}
      pending={navigation.state === 'submitting'}
      errors={actionData?.errors}
      defaultEmail={actionData?.values.email}
      defaultName={actionData?.values.name}
      csrfToken={csrfToken}
    />
  )
}
