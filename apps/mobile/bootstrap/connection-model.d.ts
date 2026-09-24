export type SealedDestination = {
  readonly kind: "sealed"
  readonly lines: readonly string[]
  readonly fingerprint: string
}

export type PageDestination = {
  readonly kind: "machine" | "pairing-authority" | "gateway"
  readonly base: string
  readonly address: string
}

export type ConnectionDestination = SealedDestination | PageDestination

export function createDestinationStore(storage: Storage, relayOrigin: string): {
  read(options?: { canSeal?: boolean }): ConnectionDestination | null
  home(): SealedDestination | null
  machines(): SealedDestination[]
  fallbackFromHome(): SealedDestination | null
  rememberMachines(lines: readonly SealedDestination[]): void
  remember(destination: ConnectionDestination): void
}

export function pageDestination(input: { base: string; address: string }): PageDestination
export function pairingInvitation(relayOrigin: string, home: string, code: string): { authority: PageDestination; fragment: string }
