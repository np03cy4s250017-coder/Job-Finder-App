import { Form, Link, redirect } from 'react-router'

import { readSessionToken } from '../.server/auth'
import { clearedSessionCookieHeaders, getViewer } from '../.server/request-auth'
import { getRuntimeEnv } from '../.server/env'
import { getRuntimeServices } from '../.server/runtime'
import { requireValidCsrf } from '../.server/security/csrf'
import { requestUsesSecureCookies } from '../.server/security/cookies'
import { useRootData } from '../root'
import type { Route } from './+types/logout'

export async function loader({ request }: Route.LoaderArgs) {
  if ((await getViewer(request)) === null) return redirect('/sign-in')
  return null
}

export async function action({ request }: Route.ActionArgs) {
  const formData = await request.formData()
  await requireValidCsrf(request, formData, getRuntimeEnv().sessionSecret)
  const token = readSessionToken(request.headers.get('Cookie'), {
    secure: requestUsesSecureCookies(request),
  })

  if (token !== null) {
    const { auth } = await getRuntimeServices()
    await auth.logout(token)
  }

  const headers = new Headers()
  for (const cookie of clearedSessionCookieHeaders(request)) headers.append('Set-Cookie', cookie)
  return redirect('/jobs', { status: 303, headers })
}

export function meta() {
  return [{ title: 'Sign out | DevJobs' }]
}

export default function Logout() {
  const { csrfToken } = useRootData()
  return (
    <main id="main" className="root-error" tabIndex={-1}>
      <p className="root-error__label">Account</p>
      <h1>Sign out of DevJobs?</h1>
      <p>You will need to sign in again to manage saved jobs and applications.</p>
      <Form method="post">
        <input type="hidden" name="csrf" value={csrfToken} />
        <button className="button button--primary" type="submit">Sign out</button>
      </Form>
      <Link to="/jobs">Keep browsing</Link>
    </main>
  )
}
