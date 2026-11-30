import type { Call } from "../../../../packages/client/src/index"

export type HomeIs = { readonly kind: "here" } | { readonly kind: "elsewhere"; readonly on: string }

export function MoveHome(_props: { readonly call: Call; readonly machine: string; readonly name: string; readonly home: HomeIs }) {
  return null
}
