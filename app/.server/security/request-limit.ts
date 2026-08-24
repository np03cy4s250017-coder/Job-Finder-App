import { logger } from '../observability/logger'
import { createRateLimiter, type BucketName } from './rate-limit'

const limiter = createRateLimiter({})

/**
 * X-Forwarded-For is attacker-controlled in general. It is trusted here only
 * because Render's proxy sets it and strips any inbound value. If this is ever
 * deployed behind a different proxy, or none, revisit this function first.
 */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get('X-Forwarded-For')
  const first = forwarded?.split(',')[0]?.trim()
  return first !== undefined && first !== '' ? first : 'unknown'
}

export function enforceRateLimit(
  request: Request,
  bucket: BucketName,
  identifier: string = clientIp(request),
): void {
  const verdict = limiter.check(bucket, identifier)
  if (verdict.allowed) return

  logger.warn('rate limit exceeded', { bucket, route: new URL(request.url).pathname })
  throw new Response('Too many requests. Please wait and try again.', {
    status: 429,
    headers: { 'Retry-After': String(verdict.retryAfterSeconds) },
  })
}
