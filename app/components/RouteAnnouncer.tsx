import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'

export function RouteAnnouncer() {
  const { pathname } = useLocation()
  const [announcement, setAnnouncement] = useState('')
  const previousPath = useRef(pathname)

  useEffect(() => {
    if (previousPath.current === pathname) return
    previousPath.current = pathname

    const main = document.querySelector<HTMLElement>('main')
    const focusTarget = main?.querySelector<HTMLElement>('h1') ?? main
    if (focusTarget) {
      if (!focusTarget.hasAttribute('tabindex')) focusTarget.tabIndex = -1
      focusTarget.focus({ preventScroll: true })
    }
    setAnnouncement(document.title)
  }, [pathname])

  return (
    <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
      {announcement}
    </p>
  )
}
