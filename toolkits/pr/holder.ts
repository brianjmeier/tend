import { getTendy, type Tend } from "tend"

import type { PrRef } from "./reads"

export type Held = PrRef & { readonly link: string }

const PULL_LINK = /https:\/\/[^\s/]+\/([^\s/]+)\/([^\s/]+)\/pull\/(\d+)/

export const heldIn = (words: string): Held | null => {
  const found = PULL_LINK.exec(words)
  return found === null ? null : { link: found[0], owner: found[1]!, repo: found[2]!, number: Number(found[3]) }
}

export const heldBy = (tend: Tend): Held | null => {
  if (tend.caller.kind !== "tendy") return null
  const result = getTendy(tend.roster(), tend.caller.who.tendy)?.result ?? null
  return result === null ? null : heldIn(result.words)
}
