import type { Row } from "../../../../packages/protocol/src/index"

export type Every = (ms: number, act: () => void) => () => void

export type Transcript =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly rows: readonly Row[] }
  | { readonly kind: "refused"; readonly why: string }
