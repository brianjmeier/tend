export type TrayShown = { readonly kind: "away" } | { readonly kind: "open"; readonly left: boolean; readonly up: boolean }

export type TrayPort = {
  readonly watch: (shown: (now: TrayShown) => void) => () => void
  readonly press: () => void
  readonly putAway: () => void
  readonly drag: () => void
  readonly holds: (kind: TrayHolds) => void
}

export type TrayHolds = "talk" | "line"

export const OVERLAY_QUERY = "overlay"

export const overlaidIn = (search: string): boolean => new URLSearchParams(search).has(OVERLAY_QUERY)
