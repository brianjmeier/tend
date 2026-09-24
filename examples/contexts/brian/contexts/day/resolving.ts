// resolving.ts — a text block whose words matched nothing published is asked of the publisher once, as a durable `resolve-name` request (tend.requests, keyed by the block's id); the publisher's answer, read off what Day asked on a later tick, makes the block that item, or leaves it text for good. Day never reads the words itself. Imports asked, block, lib/published-items, lib/request-pass (types), names.

import type { Asked, Opening } from "./asked"
import { textName, type Block, type BlockName } from "./block"
import { decodeResolved, RESOLVE_NAME, type ResolveName } from "./lib/published-items"
import type { Outcome } from "./lib/request-pass"
import type { State } from "./memory"
import { nameOfItem } from "./names"

/** Where a block stands with the publisher: not asked yet, still waiting, or answered with the name it takes now. */
type Standing = { state: "unasked"; opening: Opening } | { state: "waiting" } | { state: "answered"; name: BlockName }

const requestIdOf = (blockId: string): string => `resolve-${blockId}`

const isResolving = (block: Block): boolean => block.name.kind === "text" && block.name.isResolving

const answeredName = (outcome: Outcome<unknown>, words: string): BlockName => {
  if (outcome.state !== "settled") return textName(words, false)
  const resolved = decodeResolved(outcome.result)
  return resolved.item === null ? textName(words, false) : nameOfItem(resolved.item, resolved.source)
}

const standingOf = (asked: Asked) => (block: Block): Standing => {
  const words = block.name.kind === "text" ? block.name.line : ""
  const id = requestIdOf(block.id)
  const outcome = asked.get(id)
  if (outcome === undefined) return { state: "unasked", opening: { id, kind: RESOLVE_NAME, input: { words } satisfies ResolveName } }
  if (outcome.state === "pending") return { state: "waiting" }
  return { state: "answered", name: answeredName(outcome, words) }
}

/** One tick's asking: the blocks the publisher answered renamed, and a request to open for every resolving block not yet asked. Save the state, then open `open`; the answers read here Day forgets. */
export const resolvedState = (state: State, asked: Asked): { state: State; open: Opening[] } => {
  const standing = new Map(state.blocks.filter(isResolving).map((block) => [block.id, standingOf(asked)(block)]))
  const blocks = state.blocks.map((block) => {
    const held = standing.get(block.id)
    return held?.state === "answered" ? { ...block, name: held.name } : block
  })
  const open = [...standing.values()].flatMap((held) => (held.state === "unasked" ? [held.opening] : []))
  return { state: { ...state, blocks }, open }
}
