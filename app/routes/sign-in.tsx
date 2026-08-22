import { data, redirect, useNavigation } from 'react-router'

import { AuthFormView } from '../components'
import { getViewer, safeReturnTo, sessionCookieHeader } from '../.server/request-auth'
import { getRuntimeServices } from '../.server/runtime'
import { getRuntimeEnv } from '../.server/env'
import { requireValidCsrf } from '../.server/security/csrf'
import { clientIp, enforceRateLimit } from '../.server/security/request-limit'
import { useRootData } from '../root'
import type { Route } from './+types/sign-in'
import {
  authServiceError,
  authValidationErrors,
  authValues,
  signInSchema,
} from './_auth-route'

export async function loader({ request }: Route.LoaderArgs) {
  const viewer = await getViewer(request)
  const fallback = viewer?.role === 'employer' || viewer?.role === 'admin' ? '/employer' : '/jobs'
  const returnTo = safeReturnTo(new URL(request.url).searchParams.get('returnTo'), fallback)
  if (viewer !== null) return redirect(returnTo)
  return { returnTo }
}

export async function action({ request }: Route.ActionArgs) {
  const formData = await request.formData()
  const email = typeof formData.get('email') === 'string'
    ? String(formData.get('email')).trim().toLocaleLowerCase('en-US')
    : ''
  // Rate-limited before CSRF validation, not after: this must be the first
  // gate a repeated sign-in attempt meets, so that hammering the endpoint
  // with garbage requests (invalid CSRF included) is throttled rather than
  // silently free, and so the Argon2 call further down is unreachable at all
  // once the budget is spent.
  enforceRateLimit(request, 'signin-ip')
  enforceRateLimit(request, 'signin', `${clientIp(request)}|${email}`)
  await requireValidCsrf(request, formData, getRuntimeEnv().sessionSecret)
  const values = authValues(formData)
  const parsed = signInSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  })

  if (!parsed.success) {
    return data(
      { errors: authValidationErrors(parsed.error), values },
      { status: 400 },
    )
  }

  try {
    const { auth } = await getRuntimeServices()
    const result = await auth.login(parsed.data)
    const fallback = result.user.role === 'employer' || result.user.role === 'admin' ? '/employer' : '/jobs'
    const returnTo = safeReturnTo(new URL(request.url).searchParams.get('returnTo'), fallback)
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
    { title: 'Sign in | DevJobs' },
    { name: 'description', content: 'Sign in to manage saved jobs and applications.' },
  ]
}

export default function SignIn({ loaderData, actionData }: Route.ComponentProps) {
  const { csrfToken } = useRootData()
  const navigation = useNavigation()
  const returnQuery = loaderData.returnTo === '/jobs'
    ? ''
    : `?returnTo=${encodeURIComponent(loaderData.returnTo)}`

  return (
    <AuthFormView
      mode="sign-in"
      action={`/sign-in${returnQuery}`}
      pending={navigation.state === 'submitting'}
      errors={actionData?.errors}
      defaultEmail={actionData?.values.email}
      csrfToken={csrfToken}
    />
  )
}
