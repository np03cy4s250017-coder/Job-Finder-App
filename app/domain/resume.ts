export interface PublicResumeUrlResult {
  readonly value: string | null
  readonly error?: string
}

function isPublicHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '')
  const isIpv4 = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)
  const isIpv6 = host.includes(':')
  const isLocal =
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    !host.includes('.')
  return !isIpv4 && !isIpv6 && !isLocal
}

export function parsePublicResumeUrl(input: unknown): PublicResumeUrlResult {
  if (input === null || input === undefined || input === '') return { value: null }
  if (typeof input !== 'string') return { value: null, error: 'Enter a valid resume URL.' }

  const value = input.trim()
  if (value === '') return { value: null }
  if (value.length > 2_000) return { value: null, error: 'The resume URL is too long.' }

  try {
    const url = new URL(value)
    if (
      url.protocol !== 'https:' ||
      url.username !== '' ||
      url.password !== '' ||
      !isPublicHostname(url.hostname)
    ) {
      return { value: null, error: 'Use a public HTTPS URL without sign-in credentials.' }
    }
    return { value: url.href }
  } catch {
    return { value: null, error: 'Enter a complete public HTTPS URL.' }
  }
}
