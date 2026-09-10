/** Editor/type-check contract for the launcher's plain-JS reconnect module. */
export declare const REOPEN_LADDER_MS: readonly number[]
export declare const PROBE_TIMEOUT_MS: number
export declare const reopenDelay: (rung: number) => number
export declare const lookupPairingHome: (
  relayOrigin: string,
  code: string,
  options?: { fetch?: typeof fetch; timeoutMs?: number },
) => Promise<{ status: number; home?: unknown }>
export declare const probeTendPage: (base: string, options?: { fetch?: typeof fetch; timeoutMs?: number }) => Promise<boolean>
