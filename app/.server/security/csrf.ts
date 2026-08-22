import { randomBytes, timingSafeEqual } from 'node:crypto'

import { createCookie } from 'react-router'

import { requestUsesSecureCookies } from './cookies'

const TOKEN_PATTERN = /^[a-f0-9]{64}$/

function csrfCookie(secret: string, secure: boolean) {
  return createCookie(secure ? '__Host-devjobs_csrf' : 'devjobs_csrf', {
    httpOnly: true,
    maxAge: 60 * 60 * 8,
    path: '/',
    sameSite: 'lax',
    secrets: [secret],
    secure,
  })
}

export interface CsrfTokenResult {
  readonly token: string
  readonly setCookie: string | null
}

export async function issueCsrfToken(request: Request, secret: string): Promise<CsrfTokenResult> {
  const secure = requestUsesSecureCookies(request)
  const cookie = csrfCookie(secret, secure)
  const existing: unknown = await cookie.parse(request.headers.get('Cookie'))

  if (typeof existing === 'string' && TOKEN_PATTERN.test(existing)) {
    return { token: existing, setCookie: null }
  }

  const token = randomBytes(32).toString('hex')
  return {
    token,
    setCookie: await cookie.serialize(token),
  }
}

function tokensMatch(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
}

export async function requireValidCsrf(
  request: Request,
  formData: FormData,
  secret: string,
): Promise<void> {
  const requestOrigin = request.headers.get('Origin')
  if (requestOrigin !== null && requestOrigin !== new URL(request.url).origin) {
    throw new Response('The request origin could not be verified.', { status: 403 })
  }

  const cookie = csrfCookie(secret, requestUsesSecureCookies(request))
  const cookieToken: unknown = await cookie.parse(request.headers.get('Cookie'))
  const formToken = formData.get('csrf')

  if (
    typeof cookieToken !== 'string' ||
    typeof formToken !== 'string' ||
    !TOKEN_PATTERN.test(cookieToken) ||
    !TOKEN_PATTERN.test(formToken) ||
    !tokensMatch(cookieToken, formToken)
  ) {
    throw new Response('The form expired. Refresh the page and try again.', { status: 403 })
  }
}
