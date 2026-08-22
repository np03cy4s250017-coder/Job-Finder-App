import { getRuntimeEnv, type RuntimeEnv } from '../env'

export function requestUsesSecureCookies(
  request: Request,
  nodeEnv: RuntimeEnv['nodeEnv'] = getRuntimeEnv().nodeEnv,
): boolean {
  return nodeEnv === 'production' || new URL(request.url).protocol === 'https:'
}
