import { KIT_DESCRIBER } from "../../../packages/kit/src/describer"
import { describedBy, type Describing } from "../../../packages/tend/src/describe"

const describedWith = (kept: string, describing: Describing): string => {
  const written = describedBy(KIT_DESCRIBER, kept, describing, { standingOf: () => "here", kept: () => [] }, () => null)
  if (written.described === null || written.described.kind !== "described") throw new Error(JSON.stringify(written.answer))
  return written.described.text
}

export const noted = (kept: string, note: Extract<Describing, { readonly kind: "note" }>): string => describedWith(kept, note)

export const described = (kept: string, statements: string): string => describedWith(kept, { kind: "statements", statements })
