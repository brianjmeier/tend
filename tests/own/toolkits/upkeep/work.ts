import type { TendyId } from "tend"

export type Work =
  | { readonly kind: "none" }
  | { readonly kind: "building"; readonly tendy: TendyId; readonly name: string; readonly since: number }
  | { readonly kind: "held"; readonly reason: string }
  | { readonly kind: "spent"; readonly why: string | null }
  | { readonly kind: "before the pass" }

export const NO_WORK: Work = { kind: "none" }
