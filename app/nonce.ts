import { createContext, useContext } from 'react'

// Empty string on the client: the markup already carries the nonce the server
// issued, and React does not need to re-emit it during hydration.
const NonceContext = createContext<string>('')

export const NonceProvider = NonceContext.Provider

export function useNonce(): string {
  return useContext(NonceContext)
}
