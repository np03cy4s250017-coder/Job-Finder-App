import type { ReactNode } from 'react'
import {
  data,
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLocation,
  useRouteLoaderData,
} from 'react-router'

import { getViewer } from './.server/request-auth'
import { getRuntimeServices } from './.server/runtime'
import { issueCsrfToken } from './.server/security/csrf'
import { getRuntimeEnv } from './.server/env'
import type { Route } from './+types/root'
import { AppShell, type ShellUser } from './components'
import stylesheet from './styles/app.css?url'

export async function loader({ request }: Route.LoaderArgs) {
  const { sessionSecret } = getRuntimeEnv()
  const [viewer, csrf] = await Promise.all([
    getViewer(request),
    issueCsrfToken(request, sessionSecret),
  ])

  let savedCount = 0
  let applicationCount = 0

  if (viewer?.role === 'candidate') {
    const { savedJobs, applications } = await getRuntimeServices()
    const [saved, candidateApplications] = await Promise.all([
      savedJobs.list(viewer.id),
      applications.list(viewer.id),
    ])
    savedCount = saved.length
    applicationCount = candidateApplications.filter(
      ({ status }) => !['hired', 'rejected', 'withdrawn'].includes(status),
    ).length
  }

  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    Vary: 'Cookie',
  })
  if (csrf.setCookie !== null) headers.append('Set-Cookie', csrf.setCookie)

  return data(
    {
      viewer,
      csrfToken: csrf.token,
      savedCount,
      applicationCount,
    },
    { headers },
  )
}

export function headers({ loaderHeaders }: Route.HeadersArgs) {
  const responseHeaders = new Headers(loaderHeaders)
  responseHeaders.set(
    'Content-Security-Policy',
    "object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
  )
  responseHeaders.set('Permissions-Policy', 'camera=(), geolocation=(), microphone=()')
  responseHeaders.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  responseHeaders.set('X-Content-Type-Options', 'nosniff')
  responseHeaders.set('X-Frame-Options', 'DENY')
  return responseHeaders
}

export const links: Route.LinksFunction = () => [
  { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
  { rel: 'stylesheet', href: stylesheet },
]

export const meta: Route.MetaFunction = () => [
  { title: 'DevJobs' },
  {
    name: 'description',
    content: 'Find technology roles and manage your job search in one place.',
  },
]

export function Layout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#116466" />
        <Meta />
        <Links />
      </head>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  )
}

export function useRootData() {
  const loaderData = useRouteLoaderData<typeof loader>('root')
  if (loaderData === undefined) throw new Error('Root loader data is unavailable.')
  return loaderData
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
}

export default function Root() {
  const { viewer, savedCount, applicationCount } = useRootData()
  const location = useLocation()
  const routePath = location.pathname.replace(/\/+$/, '') || '/'

  if (routePath === '/sign-in' || routePath === '/register') {
    return <Outlet />
  }

  const shellUser: ShellUser | null = viewer
    ? {
        name: viewer.name,
        initials: initials(viewer.name),
        role: viewer.role,
      }
    : null

  return (
    <AppShell
      user={shellUser}
      savedCount={savedCount}
      applicationCount={applicationCount}
    >
      <Outlet />
    </AppShell>
  )
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = 'Something went wrong'
  let message = 'The page could not be loaded. Please try again.'

  if (isRouteErrorResponse(error)) {
    title = error.status === 404 ? 'Page not found' : `Request failed (${error.status})`
    message =
      error.status === 404
        ? 'The page may have moved or the address may be incomplete.'
        : typeof error.data === 'string' && error.data
          ? error.data
          : error.statusText || message
  }

  return (
    <main id="main" className="root-error">
      <p className="root-error__label">DevJobs</p>
      <h1>{title}</h1>
      <p>{message}</p>
      <a href="/jobs">Return to jobs</a>
    </main>
  )
}
