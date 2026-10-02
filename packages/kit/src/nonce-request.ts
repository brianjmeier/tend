import { useCallback, useState } from "react"

/** A request a host hands down, applied once per nonce. */
export type NonceRequest<T extends object> = T & { readonly nonce: number }

/** The latest request, null before the first, and the way to ask: every ask
 *  carries a fresh nonce, so the same payload asked again is applied again. */
export const useNonceRequest = <T extends object>(): readonly [NonceRequest<T> | null, (payload: T) => void] => {
  const [request, setRequest] = useState<NonceRequest<T> | null>(null)
  const ask = useCallback((payload: T) => setRequest((held) => ({ ...payload, nonce: (held?.nonce ?? 0) + 1 })), [])
  return [request, ask]
}
