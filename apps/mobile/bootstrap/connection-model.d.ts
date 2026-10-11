export type SealedDestination = {
  readonly kind: "sealed"
  readonly lines: readonly string[]
  readonly fingerprint: string
  readonly audience: "home" | string
}

export type PageDestination = {
  readonly kind: "pairing-authority"
  readonly base: string
  readonly address: string
  readonly route: string
}

export type ConnectionDestination = SealedDestination | PageDestination

export function createDestinationStore(storage: Storage, relayOrigin: string): {
  read(options: { canSeal: boolean }): SealedDestination | null
  home(): SealedDestination | null
  machines(): SealedDestination[]
  rememberMachines(lines: readonly SealedDestination[]): void
  remember(destination: SealedDestination): void
  forget(): void
}

export function pageDestination(input: { base: string; address: string }): PageDestination | null
