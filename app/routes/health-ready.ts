import { databaseIsReady } from '../.server/runtime'

export async function loader() {
  const ready = await databaseIsReady()
  return Response.json(
    { status: ready ? 'ready' : 'unavailable' },
    {
      status: ready ? 200 : 503,
      headers: { 'Cache-Control': 'no-store' },
    },
  )
}
