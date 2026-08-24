import { AsyncLocalStorage } from 'node:async_hooks'
import { createContext } from 'react-router'

const storage = new AsyncLocalStorage<string>()

export function withRequestId<T>(requestId: string, run: () => T): T {
  return storage.run(requestId, run)
}

export function currentRequestId(): string | undefined {
  return storage.getStore()
}

// Carries the same per-request id minted by root.tsx's middleware (which runs
// before every loader/action) through React Router's own RouterContextProvider
// so entry.server.tsx can read it back at render time instead of minting a
// second, uncorrelated id. This is React Router's `createContext`, not React's.
export const requestIdRouterContext = createContext<string | undefined>(undefined)
