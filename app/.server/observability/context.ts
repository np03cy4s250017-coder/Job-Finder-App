import { AsyncLocalStorage } from 'node:async_hooks'

const storage = new AsyncLocalStorage<string>()

export function withRequestId<T>(requestId: string, run: () => T): T {
  return storage.run(requestId, run)
}

export function currentRequestId(): string | undefined {
  return storage.getStore()
}
