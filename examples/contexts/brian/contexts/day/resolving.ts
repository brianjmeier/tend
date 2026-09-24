// resolving.ts — a text block whose words matched nothing published is asked of the publisher once, as a durable `resolve-name` request in its inbox (lib/requests, idempotent by the block's id); the publisher's answer, read on a later tick, makes the block that item, or leaves it text for good. Day never reads the words itself. Imports block, lib/published-items, names; the inbox is lib/requests'.

import { textName, type Block, type BlockName } from "./block"
import { decodeResolved, RESOLVE_NAME, type ResolveName } from "./lib/published-items"
import type { Inbox, Outcome } from "./lib/requests"
import type { State } from "./memory"
import { nameOfItem } from "./names"

export type NameInbox = Pick<Inbox, "open">

/** Where a block stands with the publisher: still waiting, or answered with the name it takes now. */
type Asked = { isAnswered: boolean; name: BlockName }

const requestIdOf = (blockId: string): string => `resolve-${blockId}`

const isResolving = (block: Block): boolean => block.name.kind === "text" && block.name.isResolving

const answeredName = (outcome: Outcome<unknown>, words: string): BlockName => {
  if (outcome.state !== "settled") return textName(words, false)
  const resolved = decodeResolved(outcome.result)
  return resolved.item === null ? textName(words, false) : nameOfItem(resolved.item, resolved.source)
}

const askedOf = (inbox: NameInbox, from: string) => (block: Block): Asked => {
  const words = block.name.kind === "text" ? block.name.line : ""
  const request = inbox.open<ResolveName>(RESOLVE_NAME, { words }, { id: requestIdOf(block.id), from })
  if (request.outcome.state === "pending") return { isAnswered: false, name: block.name }
  return { isAnswered: true, name: answeredName(request.outcome, words) }
}

/** One tick's asking: every resolving block's request opened (or found standing), and the blocks the publisher answered renamed. Save the state, then forget `answered`. */
export const resolvedState = (state: State, inbox: NameInbox, from: string): { state: State; answered: string[] } => {
  const ask = askedOf(inbox, from)
  const asked = new Map(state.blocks.filter(isResolving).map((block) => [block.id, ask(block)]))
  const answered = [...asked].filter(([, standing]) => standing.isAnswered).map(([id]) => id)
  const blocks = state.blocks.map((block) => {
    const standing = asked.get(block.id)
    return standing === undefined || !standing.isAnswered ? block : { ...block, name: standing.name }
  })
  return { state: { ...state, blocks }, answered: answered.map(requestIdOf) }
}
