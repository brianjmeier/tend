import { stampOf as stamp } from "tend"

import type { PrFacts } from "../github/facts"
import { blocksChanged, movedToDraft, movedToReady, NAME } from "../garden/voice"
import { approvedByPerson } from "./hands"
import type { Block, Blocked, Proof, SetBlock, Write } from "./record"

export const BLOCK_FORMS = "#<pr> like #41, a ticket like GAR-12, check: <check>, preview, testRecord, approvals: <n>, or <doer>: <what> where the doer is person or a Tendy's name"

export const WORDS_AT_MOST = 200

export type Names = (hand: string) => string

export type Doer = { readonly hand: string; readonly startedBy: string | null }

export type Doers = (name: string) => Doer | null

export type Parsed = { readonly kind: "block"; readonly block: Block } | { readonly kind: "refused"; readonly why: string }

const plain = (words: string): boolean => !/[\r\n<>]/.test(words)

const fits = (words: string): boolean => words !== "" && plain(words) && [...words].length <= WORDS_AT_MOST

const parsed = (block: Block): Parsed => ({ kind: "block", block })

const refusedWith = (why: string): Parsed => ({ kind: "refused", why })

const TICKET = /^[A-Za-z][A-Za-z0-9]*-\d+$/

const prOf = (trimmed: string, own: number): Parsed => {
  const pr = Number(trimmed.slice(1))
  if (!/^#\d+$/.test(trimmed) || pr < 1) return refusedWith(`"${trimmed}" names no pull request: write #<pr>, like #41`)
  return pr === own ? refusedWith(`#${own} cannot be blocked by itself`) : parsed({ kind: "pr", pr })
}

const namedOf = (trimmed: string, doers: Doers): Parsed => {
  const colon = trimmed.indexOf(":")
  if (colon < 0) return refusedWith(`"${trimmed}" is not a block: write one of ${BLOCK_FORMS}`)
  const name = trimmed.slice(0, colon).trim()
  const value = trimmed.slice(colon + 1).trim()
  if (name === "check") return fits(value) ? parsed({ kind: "check", check: value }) : refusedWith(`a check is named in one line of at most ${WORDS_AT_MOST} characters, without <, > or a line break`)
  if (name === "approvals") {
    const count = /^\d+$/.test(value) ? Number(value) : 0
    return count < 1 ? refusedWith(`"${trimmed}" counts no approvals: write approvals: <n>, like approvals: 2`) : parsed({ kind: "approvals", count })
  }
  const doer = doers(name)
  if (doer === null) return refusedWith(`"${name}" names no doer: a doer is person or the name of a Tendy on the roster`)
  return fits(value) ? parsed({ kind: "action", doer: doer.hand, what: value, startedBy: doer.startedBy }) : refusedWith(`what is to be done is one line of at most ${WORDS_AT_MOST} characters, without <, > or a line break`)
}

export const parseBlock = (written: string, own: number, doers: Doers): Parsed => {
  const trimmed = written.trim()
  if (trimmed.startsWith("#")) return prOf(trimmed, own)
  if (TICKET.test(trimmed)) return parsed({ kind: "ticket", ticket: trimmed.toUpperCase() })
  if (trimmed === "preview" || trimmed === "testRecord") return parsed({ kind: trimmed })
  return namedOf(trimmed, doers)
}

const blockShaped = (trimmed: string): boolean => trimmed.includes(":") || trimmed.startsWith("#") || TICKET.test(trimmed) || trimmed === "preview" || trimmed === "testRecord"

export const pressedBlock = (written: string, own: number, doers: Doers, presser: Doer): Parsed => {
  const what = written.trim()
  if (blockShaped(what)) return parseBlock(what, own, doers)
  return fits(what) ? parsed({ kind: "action", doer: presser.hand, what, startedBy: presser.startedBy }) : refusedWith(`what is to be done is one line of at most ${WORDS_AT_MOST} characters, without <, > or a line break`)
}

const keyOfBlock = (block: Block): string => JSON.stringify(block.kind === "action" ? { kind: block.kind, doer: block.doer, what: block.what } : block)

export const sameBlock = (one: Block, other: Block): boolean => keyOfBlock(one) === keyOfBlock(other)

const atHead = (block: Block): boolean => block.kind === "preview" || block.kind === "testRecord" || block.kind === "approvals" || block.kind === "check"

const approvalWords = (count: number): string => `${count} ${count === 1 ? "approval" : "approvals"}`

export const byWords = (block: Block, names: Names): string => {
  if (block.kind === "pr") return `#${block.pr}`
  if (block.kind === "ticket") return block.ticket
  if (block.kind === "action") return `${names(block.doer)}: ${block.what}`
  if (block.kind === "check") return `check: ${block.check}`
  if (block.kind === "approvals") return `approvals: ${block.count}`
  return block.kind
}

export const endsWords = (block: Block, names: Names): string => {
  if (block.kind === "pr") return `#${block.pr} merges`
  if (block.kind === "ticket") return `${block.ticket} closes: done, canceled, a duplicate or gone`
  if (block.kind === "action") return `${block.doer === "person" ? "the person" : `${names(block.doer)} or the person`} marks it done with pr.unblock`
  if (block.kind === "check") return `its ${block.check} check passes at the head, or the person removes it`
  if (block.kind === "preview") return "a preview round passes at its head and is recorded with pr.proved"
  if (block.kind === "testRecord") return "a test record is posted at its head and recorded with pr.proved"
  return `it has ${approvalWords(block.count)} at its head from people other than its author and ${NAME}`
}

export const inert = (words: string): string => words.replaceAll("@", "@\u200b").replaceAll("://", ":\u200b//")

const publicBy = (block: Block, names: Names): string => {
  if (block.kind === "action") return `an action for ${inert(names(block.doer))}`
  if (block.kind === "check") return `its ${inert(block.check)} check`
  if (block.kind === "preview") return "a preview round at this head"
  if (block.kind === "testRecord") return "a test record at this head"
  if (block.kind === "approvals") return `${approvalWords(block.count)} at this head`
  return byWords(block, names)
}

const publicEnds = (block: Block, names: Names): string => {
  if (block.kind === "action") return `${inert(names(block.doer))} marks the action done`
  if (block.kind === "check") return `its ${inert(block.check)} check passes`
  return endsWords(block, names)
}

const listed = (all: readonly string[]): string => (all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`)

const withAdded = (kept: readonly Block[], more: readonly Block[]): readonly Block[] => more.reduce<readonly Block[]>((so, one) => (so.some((had) => sameBlock(had, one)) ? so : [...so, one]), kept)

export type Changed = { readonly kind: "blocked"; readonly blocked: Blocked } | { readonly kind: "refused"; readonly why: string }

export type Setting = { readonly by: string; readonly person: boolean; readonly started: readonly string[]; readonly at: number; readonly names: Names; readonly live: (hand: string) => boolean }

const actionRefusal = (block: Extract<Block, { readonly kind: "action" }>, by: string, setting: Setting): string | null => {
  if (block.doer === setting.by) return null
  if (setting.live(block.doer)) return `only ${block.doer === "person" ? "the person" : `${setting.names(block.doer)} or the person`} marks "${by}" done`
  if (block.startedBy !== null && block.startedBy === setting.by) return null
  const starter = block.startedBy === null ? "" : ` or ${setting.names(block.startedBy)}, which started it,`
  return `"${by}" is for a Tendy that has ended, so only the person${starter} marks it done`
}

const removalRefusal = (set: SetBlock, setting: Setting): string | null => {
  if (setting.person) return null
  const block = set.block
  const by = byWords(block, setting.names)
  if (block.kind === "action") return actionRefusal(block, by, setting)
  if (block.kind === "check") return `"${by}" lifts by itself when its check passes at the head; removing it by hand is the person's`
  if (set.by === setting.by || setting.started.includes(set.by)) return null
  return `only the person, whoever set it or the Tendy that started its setter removes "${by}"; ${setting.names(set.by)} set it: keep it, or ask the person`
}

export const withBlocks = (book: Blocked, next: readonly Block[], setting: Setting): Changed => {
  const removed = book.blocks.filter((kept) => !next.some((block) => sameBlock(block, kept.block)))
  const barred = removed.map((set) => removalRefusal(set, setting)).find((why): why is string => why !== null)
  if (barred !== undefined) return { kind: "refused", why: barred }
  const blocks = next.reduce<readonly SetBlock[]>((so, block) => {
    if (so.some((kept) => sameBlock(kept.block, block))) return so
    return [...so, book.blocks.find((kept) => sameBlock(kept.block, block)) ?? { block, by: setting.by, at: setting.at }]
  }, [])
  const added = blocks.filter((set) => !book.blocks.some((kept) => sameBlock(kept.block, set.block))).map((set) => set.block)
  const moved = added.length > 0 || removed.length > 0
  const unmet = withAdded(
    book.unmet.filter((one) => blocks.some((set) => sameBlock(set.block, one))),
    added,
  )
  return { kind: "blocked", blocked: { ...book, blocks, unmet, judgedAt: moved ? null : book.judgedAt } }
}

export const withProof = (book: Blocked, proof: Proof): Changed => {
  if (!book.blocks.some((set) => set.block.kind === proof.kind)) return { kind: "refused", why: `is not blocked by ${proof.kind}: block it with pr.block first` }
  return { kind: "blocked", blocked: { ...book, proofs: [...book.proofs.filter((kept) => kept.kind !== proof.kind), proof], judgedAt: null } }
}

export const approvalsAtHead = (facts: PrFacts): number => approvedByPerson(facts).filter((review) => review.head === facts.head).length

export type Judged = { readonly set: SetBlock; readonly met: boolean }

export const judge = (book: Blocked, facts: PrFacts, merged: ReadonlySet<number>): readonly Judged[] => {
  const proved = (kind: Proof["kind"]): boolean => book.proofs.some((kept) => kept.kind === kind && kept.head === facts.head)
  const met = (block: Block): boolean => {
    if (block.kind === "pr") return merged.has(block.pr)
    if (block.kind === "approvals") return approvalsAtHead(facts) >= block.count
    if (block.kind === "check") return facts.passedChecks.includes(block.check)
    if (block.kind === "ticket" || block.kind === "action") return false
    return proved(block.kind)
  }
  return book.blocks.map((set) => ({ set, met: met(set.block) }))
}

export const unmetOf = (judged: readonly Judged[]): readonly Block[] => judged.filter((one) => !one.met).map((one) => one.set.block)

export const blockedWords = (block: Block, names: Names): string => `blocked by ${byWords(block, names)}`

export const blockedShort = (block: Block): string => {
  if (block.kind === "pr") return `blocked by #${block.pr}`
  if (block.kind === "ticket") return `blocked by ${block.ticket}`
  if (block.kind === "action") return block.doer === "person" ? "blocked: the person's" : "blocked: a Tendy's"
  if (block.kind === "check") return "waits on check"
  if (block.kind === "approvals") return `needs ${approvalWords(block.count)}`
  return block.kind === "preview" ? "needs a preview" : "needs test record"
}

export type Note = { readonly id: string; readonly words: string }

const idOf = (blocks: readonly Block[]): string => blocks.map((block) => JSON.stringify(block)).join(";")

const setterWords = (set: SetBlock, names: Names): string => `set by ${inert(names(set.by))} at ${stamp(set.at)}`

export const movedNote = (judged: readonly Judged[], write: Write, head: string, names: Names): Note | null => {
  const unmet = judged.filter((one) => !one.met).map((one) => one.set)
  if (write === "draft" && unmet.length > 0) {
    const words = movedToDraft(
      unmet.map((set) => `- ${publicBy(set.block, names)}, ${setterWords(set, names)}`),
      listed(unmet.map((set) => publicEnds(set.block, names))),
    )
    return { id: `${head}:draft:${idOf(unmet.map((set) => set.block))}`, words }
  }
  if (write === "ready" && judged.length > 0) return { id: `${head}:ready`, words: movedToReady }
  return null
}

const waitsOn = (blocks: number, unmet: readonly string[]): string => {
  if (blocks === 0) return "Nothing blocks it now."
  if (unmet.length === 0) return "Every block has ended now."
  return `It is blocked by ${listed(unmet)}.`
}

const capitalized = (words: string): string => `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`

const clearedWords = (set: SetBlock, started: readonly string[], names: Names): string =>
  started.includes(set.by) ? `${publicBy(set.block, names)} for ${inert(names(set.by))}` : publicBy(set.block, names)

export const changedNote = (by: string, at: number, kept: readonly SetBlock[], now: Blocked, started: readonly string[], names: Names): Note | null => {
  const before = kept.map((set) => set.block)
  const after = now.blocks.map((set) => set.block)
  const added = after.filter((block) => !before.some((one) => sameBlock(one, block))).map((block) => publicBy(block, names))
  const removed = kept.filter((set) => !after.some((one) => sameBlock(one, set.block))).map((set) => clearedWords(set, started, names))
  if (added.length === 0 && removed.length === 0) return null
  const changed = [removed.length === 0 ? "" : `removed ${listed(removed)}`, added.length === 0 ? "" : `added ${listed(added)}`].filter((part) => part !== "").join(" and ")
  const unmet = now.blocks.filter((set) => now.unmet.some((one) => sameBlock(one, set.block))).map((set) => publicBy(set.block, names))
  return { id: `set:${at}:${idOf(before)}>${idOf(after)}`, words: blocksChanged(capitalized(inert(names(by))), changed, waitsOn(after.length, unmet)) }
}

export const unmetAt = (book: Blocked, head: string): readonly Block[] => {
  const stale = book.judgedAt === head ? [] : book.blocks.filter((set) => atHead(set.block)).map((set) => set.block)
  return withAdded(book.unmet, stale)
}

export const openAt = (book: Blocked | null, head: string): readonly SetBlock[] => {
  if (book === null) return []
  const open = unmetAt(book, head)
  return book.blocks.filter((set) => open.some((one) => sameBlock(one, set.block)))
}

export const blockedRefusal = (number: number, book: Blocked | null, head: string, names: Names): string | null => {
  const open = openAt(book, head)
  if (open.length === 0) return null
  return `#${number} is blocked by ${open.map((set) => byWords(set.block, names)).join(", ")}: it does not merge, close, leave draft or turn auto-merge on, for anyone, the person included, until each block ends. pr.view says what ends each; pr.unblock removes one`
}

const byThePerson = (block: Block): boolean => block.kind === "action" && block.doer === "person"

export const blocksView = (sets: readonly SetBlock[], names: Names) =>
  sets.map((set) => ({ by: byWords(set.block, names), setBy: names(set.by), at: stamp(set.at), ends: endsWords(set.block, names), byThePerson: byThePerson(set.block) }))

export const withoutLifted = (book: Blocked, lifted: readonly SetBlock[]): Blocked => {
  const gone = (block: Block): boolean => lifted.some((one) => sameBlock(one.block, block))
  return { ...book, blocks: book.blocks.filter((set) => !gone(set.block)), unmet: book.unmet.filter((one) => !gone(one)) }
}

export const liftedMail = (set: SetBlock, number: number, why: string, names: Names): string => `#${number} is no longer blocked by ${byWords(set.block, names)}: ${why}.`
