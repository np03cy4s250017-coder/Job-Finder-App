import { data, Link } from 'react-router'

export function loader() {
  return data(null, { status: 404 })
}

export function meta() {
  return [{ title: 'Page not found | DevJobs' }]
}

export default function NotFound() {
  return (
    <main id="main" className="root-error" tabIndex={-1}>
      <p className="root-error__label">404</p>
      <h1>Page not found</h1>
      <p>The page may have moved or the address may be incomplete.</p>
      <Link to="/jobs">Browse open roles</Link>
    </main>
  )
}
