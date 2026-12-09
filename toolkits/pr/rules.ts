import { stampOf as stamp } from "tend"

import type { MergeMethod, PrFacts } from "../github/facts"
import { movedToDraft, movedToReady, NAME, rulesChanged } from "../garden/voice"
import { approvedByPerson } from "./hands"
import { NO_RULES, type AnsweredNo, type Proof, type Rule, type Rules, type SetRule, type Write } from "./record"

export const RULE_KINDS = "after: #<pr>, preview, testRecord, approvals: <n>, note: <text>"

export const NOTE_AT_MOST = 200

export type Names = (hand: string) => string

export type Parsed = { readonly kind: "rule"; readonly rule: Rule } | { readonly kind: "refused"; readonly why: string }

const plain = (words: string): boolean => !/[\r\n<>]/.test(words)

const parsed = (rule: Rule): Parsed => ({ kind: "rule", rule })

const refusedWith = (why: string): Parsed => ({ kind: "refused", why })

export const parseRule = (written: string, own: number): Parsed => {
  const trimmed = written.trim()
  const colon = trimmed.indexOf(":")
  const name = (colon < 0 ? trimmed : trimmed.slice(0, colon)).trim()
  const value = colon < 0 ? "" : trimmed.slice(colon + 1).trim()
  if (name === "after") {
    const named = /^#?(\d+)$/.exec(value)
    const pr = named === null ? 0 : Number(named[1])
    if (pr < 1) return refusedWith(`"${trimmed}" names no pull request: write after: #<pr>, like after: #41`)
    if (pr === own) return refusedWith(`#${own} cannot merge after itself`)
    return parsed({ kind: "after", pr })
  }
  if (name === "preview" && value === "") return parsed({ kind: "preview" })
  if (name === "testRecord" && value === "") return parsed({ kind: "testRecord" })
  if (name === "approvals") {
    const counted = /^(\d+)(\s+at head)?$/.exec(value)
    const count = counted === null ? 0 : Number(counted[1])
    return count < 1 ? refusedWith(`"${trimmed}" counts no approvals: write approvals: <n>, like approvals: 2`) : parsed({ kind: "approvals", count })
  }
  if (name === "note" && value !== "") {
    if (!plain(value) || [...value].length > NOTE_AT_MOST) return refusedWith(`a note is one line of at most ${NOTE_AT_MOST} characters, without <, > or a line break`)
    return parsed({ kind: "note", text: value })
  }
  return refusedWith(`"${trimmed}" is not a merge rule: write one of ${RULE_KINDS}`)
}

export const sameRule = (one: Rule, other: Rule): boolean => JSON.stringify(one) === JSON.stringify(other)

const atHead = (rule: Rule): boolean => rule.kind === "preview" || rule.kind === "testRecord" || rule.kind === "approvals"

export const ruleWords = (rule: Rule): string => {
  if (rule.kind === "after") return `merges after #${rule.pr}`
  if (rule.kind === "preview") return "a preview round passed at this head"
  if (rule.kind === "testRecord") return "a test record posted at this head"
  if (rule.kind === "approvals") return `${rule.count} ${rule.count === 1 ? "approval" : "approvals"} at this head`
  return `the person clears: ${rule.text}`
}

export const publicWords = (rule: Rule): string => (rule.kind === "note" ? "a note the person must clear" : ruleWords(rule))

export const releaseOf = (rule: Rule): string => {
  if (rule.kind === "after") return `#${rule.pr} merges`
  if (rule.kind === "preview") return "a preview round passes at its head and is recorded with pr.ruleMet"
  if (rule.kind === "testRecord") return "a test record is posted at its head and recorded with pr.ruleMet"
  if (rule.kind === "approvals") return `it has ${rule.count} ${rule.count === 1 ? "approval" : "approvals"} at its head from people other than its author and ${NAME}`
  return "the person clears the note"
}

const listed = (all: readonly string[]): string => (all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`)

const union = (kept: readonly string[], more: readonly string[]): readonly string[] => [...new Set([...kept, ...more])]

export const inert = (words: string): string => words.replaceAll("@", "@\u200b").replaceAll("://", ":\u200b//")

export type Changed = { readonly kind: "rules"; readonly rules: Rules } | { readonly kind: "refused"; readonly why: string }

export type Setting = { readonly by: string; readonly person: boolean; readonly started: readonly string[]; readonly at: number; readonly names: Names }

export const withRules = (book: Rules, next: readonly Rule[], setting: Setting): Changed => {
  const removed = book.rules.filter((kept) => !next.some((rule) => sameRule(rule, kept.rule)))
  const barred = setting.person ? undefined : removed.find((kept) => kept.rule.kind === "note" || (kept.by !== setting.by && !setting.started.includes(kept.by)))
  if (barred?.rule.kind === "note") return { kind: "refused", why: "only the person clears a note" }
  if (barred !== undefined) {
    return {
      kind: "refused",
      why: `only the person, whoever set it or the Tendy that started its setter removes "${ruleWords(barred.rule)}"; ${setting.names(barred.by)} set it: keep it in the rules, or ask the person`,
    }
  }
  const rules = next.reduce<readonly SetRule[]>((so, rule) => {
    if (so.some((kept) => sameRule(kept.rule, rule))) return so
    return [...so, book.rules.find((kept) => sameRule(kept.rule, rule)) ?? { rule, by: setting.by, at: setting.at }]
  }, [])
  const added = rules.filter((set) => !book.rules.some((kept) => sameRule(kept.rule, set.rule))).map((set) => ruleWords(set.rule))
  const moved = added.length > 0 || removed.length > 0
  const unmet = union(book.unmet.filter((words) => rules.some((set) => ruleWords(set.rule) === words)), added)
  return { kind: "rules", rules: { ...book, rules, unmet, judgedAt: moved ? null : book.judgedAt } }
}

export const withProof = (book: Rules, proof: Proof): Changed => {
  if (!book.rules.some((set) => set.rule.kind === proof.kind)) return { kind: "refused", why: `has no ${proof.kind} rule to meet: set it with pr.mergeRules first` }
  return { kind: "rules", rules: { ...book, proofs: [...book.proofs.filter((held) => held.kind !== proof.kind), proof], judgedAt: null } }
}

export const approvalsAtHead = (facts: PrFacts): number => approvedByPerson(facts).filter((review) => review.head === facts.head).length

export type Judged = { readonly set: SetRule; readonly met: boolean }

export const judge = (book: Rules, facts: PrFacts, merged: ReadonlySet<number>): readonly Judged[] => {
  const proved = (kind: Proof["kind"]): boolean => book.proofs.some((held) => held.kind === kind && held.head === facts.head)
  const met = (rule: Rule): boolean => {
    if (rule.kind === "after") return merged.has(rule.pr)
    if (rule.kind === "approvals") return approvalsAtHead(facts) >= rule.count
    if (rule.kind === "note") return false
    return proved(rule.kind)
  }
  return book.rules.map((set) => ({ set, met: met(set.rule) }))
}

export const unmetOf = (judged: readonly Judged[]): readonly string[] => judged.filter((one) => !one.met).map((one) => ruleWords(one.set.rule))

export type { Write } from "./record"

export const WRITE_WORDS: { readonly [W in Write]: string } = { dequeue: "out of the merge queue", draft: "draft", ready: "ready", autoMergeOff: "auto-merge off", autoMergeOn: "auto-merge on" }

export type Shown = { readonly head: string; readonly draft: boolean; readonly queued: boolean; readonly autoMerge: boolean; readonly autoMergeMethod: MergeMethod | null }

const QUEUE_IGNORES_METHOD: MergeMethod = "SQUASH"

export type Stops = { readonly held: boolean; readonly gated: boolean; readonly stacked: boolean; readonly draftBlocks: readonly string[] }

export type Done = { readonly accepted: readonly Write[]; readonly answeredNo: readonly AnsweredNo[] }

export const NOTHING_DONE: Done = { accepted: [], answeredNo: [] }

export type Owed = { readonly writes: readonly Write[]; readonly waits: readonly string[]; readonly next: (now: Rules, done: Done) => Rules | null }

export const UNKEPT_METHOD = "auto-merge was on before Tend turned it off, but which way it merged was not kept, so Tend leaves it off rather than pick one: turn it on again with pr.autoMerge or on GitHub"

export const HELD_WORDS = "held by the person's Draft press"

export const GATED_WORDS = "a named gate holds it"

export const STACKED_WORDS = "stacked: auto-merge stays off until its base is the default branch"

export const STILL_DRAFT_WORDS = "auto-merge stays off while it is a draft"

export const answeredWords = (no: AnsweredNo): string => `${WRITE_WORDS[no.write]}: GitHub answered no at this head (${no.why}), so Tend sends it again only once the head changes`

const settledOr = (book: Rules): Rules | null => (book.rules.length === 0 && !book.drafted && !book.requeue ? null : book)

const holding = (stops: Stops): readonly string[] => [...(stops.held ? [HELD_WORDS] : []), ...(stops.gated ? [GATED_WORDS] : [])]

const standingNo = (book: Rules, head: string): readonly AnsweredNo[] => book.answeredNo.filter((one) => one.head === head)

const allowedAt =
  (book: Rules, head: string) =>
  (write: Write): boolean =>
    !standingNo(book, head).some((one) => one.write === write)

const answeredSince = (now: Rules, head: string, done: Done): readonly AnsweredNo[] => [
  ...standingNo(now, head).filter((one) => !done.accepted.includes(one.write) && !done.answeredNo.some((no) => no.write === one.write)),
  ...done.answeredNo,
]

const outOfQueue = (shown: Shown): readonly Write[] => (shown.queued ? ["dequeue"] : [])

const waitWrites = (book: Rules, shown: Shown): readonly Write[] => [
  ...outOfQueue(shown),
  ...(shown.autoMerge && !book.requeue ? (["autoMergeOff"] as const) : []),
  ...(shown.draft || book.drafted ? [] : (["draft"] as const)),
]

const requeueMethodOf = (shown: Shown, done: Done, kept: MergeMethod | null): MergeMethod | null => {
  if (done.accepted.includes("autoMergeOff")) return shown.autoMergeMethod
  return done.accepted.includes("dequeue") ? (kept ?? QUEUE_IGNORES_METHOD) : kept
}

const takenOut = (done: Done): boolean => done.accepted.includes("autoMergeOff") || done.accepted.includes("dequeue")

const waitOwed = (book: Rules, unmet: readonly string[], shown: Shown, stops: Stops): Owed => {
  const writes = waitWrites(book, shown).filter(allowedAt(book, shown.head))
  const next = (now: Rules, done: Done): Rules | null =>
    settledOr({
      ...now,
      unmet,
      judgedAt: shown.head,
      drafted: now.drafted || done.accepted.includes("draft"),
      requeue: now.requeue || takenOut(done),
      requeueMethod: requeueMethodOf(shown, done, now.requeueMethod),
      answeredNo: answeredSince(now, shown.head, done),
    })
  return { writes, waits: [...unmet, ...holding(stops), ...standingNo(book, shown.head).map(answeredWords)], next }
}

const releaseOwed = (book: Rules, shown: Shown, stops: Stops): Owed => {
  const stopped = stops.held || stops.gated
  const allowed = allowedAt(book, shown.head)
  const readyOwed = shown.draft && book.drafted
  const onOwed = book.requeue && !shown.autoMerge
  const unkept = onOwed && book.requeueMethod === null
  const readyGoes = readyOwed && !stopped && stops.draftBlocks.length === 0 && allowed("ready")
  const stillDraft = shown.draft && !readyGoes
  const onGoes = onOwed && !stopped && !stops.stacked && !unkept && !stillDraft
  const drift: readonly Write[] = (stops.gated ? waitWrites(book, shown) : stops.held ? outOfQueue(shown) : []).filter(allowed)
  const writes: readonly Write[] = [...(readyGoes ? (["ready"] as const) : []), ...(onGoes ? (["autoMergeOn"] as const) : []), ...drift]
  const waits = [
    ...holding(stops),
    ...(readyOwed && !stopped && !readyGoes && stops.draftBlocks.length > 0 ? [`ready: its gates keep it a draft: ${stops.draftBlocks.join("; ")}`] : []),
    ...(onOwed && !stopped && !unkept && stops.stacked ? [STACKED_WORDS] : []),
    ...(onOwed && !stopped && !unkept && !stops.stacked && stillDraft ? [STILL_DRAFT_WORDS] : []),
    ...(unkept && !stopped ? [UNKEPT_METHOD] : []),
    ...standingNo(book, shown.head).map(answeredWords),
  ]
  const readiedByHand = book.drafted && !shown.draft
  const onByHand = book.requeue && shown.autoMerge
  const givesUp = unkept && !stopped
  const next = (now: Rules, done: Done): Rules | null => {
    const took = (write: Write): boolean => done.accepted.includes(write)
    const refusedOn = done.answeredNo.some((one) => one.write === "autoMergeOn")
    const requeue = takenOut(done) || (now.requeue && !took("autoMergeOn") && !onByHand && !givesUp && !refusedOn)
    return settledOr({
      ...now,
      unmet: [],
      judgedAt: shown.head,
      drafted: took("draft") || (now.drafted && !took("ready") && !readiedByHand),
      requeue,
      requeueMethod: requeue ? requeueMethodOf(shown, done, now.requeueMethod) : null,
      answeredNo: answeredSince(now, shown.head, done),
    })
  }
  return { writes, waits, next }
}

export const owedOf = (book: Rules | null, judged: readonly Judged[], shown: Shown, stops: Stops): Owed => {
  const unmet = unmetOf(judged)
  const kept = book ?? NO_RULES
  return unmet.length > 0 ? waitOwed(kept, unmet, shown, stops) : releaseOwed(kept, shown, stops)
}

export type Note = { readonly id: string; readonly words: string }

const setterWords = (set: SetRule, names: Names): string => `set by ${inert(names(set.by))} at ${stamp(set.at)}`

export const movedNote = (judged: readonly Judged[], write: Write, head: string, names: Names): Note | null => {
  const unmet = judged.filter((one) => !one.met).map((one) => one.set)
  if (write === "draft" && unmet.length > 0) {
    const words = movedToDraft(
      unmet.map((set) => `- ${publicWords(set.rule)}, ${setterWords(set, names)}`),
      listed(unmet.map((set) => releaseOf(set.rule))),
    )
    return { id: `${head}:draft:${unmet.map((set) => ruleWords(set.rule)).join(";")}`, words }
  }
  if (write === "ready" && judged.length > 0) return { id: `${head}:ready`, words: movedToReady }
  return null
}

const waitsOn = (rules: number, unmet: readonly string[]): string => {
  if (rules === 0) return "It has no merge rules now."
  if (unmet.length === 0) return "Every merge rule holds now."
  return `It now waits on: ${unmet.join("; ")}.`
}

const capitalized = (words: string): string => `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`

const clearedWords = (set: SetRule, started: readonly string[], names: Names): string =>
  started.includes(set.by) ? `${publicWords(set.rule)} for ${inert(names(set.by))}` : publicWords(set.rule)

export const changedNote = (by: string, at: number, kept: readonly SetRule[], now: Rules, started: readonly string[], names: Names): Note | null => {
  const before = kept.map((set) => set.rule)
  const after = now.rules.map((set) => set.rule)
  const added = after.filter((rule) => !before.some((one) => sameRule(one, rule))).map(publicWords)
  const removed = kept.filter((set) => !after.some((one) => sameRule(one, set.rule))).map((set) => clearedWords(set, started, names))
  if (added.length === 0 && removed.length === 0) return null
  const changed = [removed.length === 0 ? "" : `cleared ${listed(removed)}`, added.length === 0 ? "" : `added ${listed(added)}`].filter((part) => part !== "").join(" and ")
  const unmet = now.rules.filter((set) => now.unmet.includes(ruleWords(set.rule))).map((set) => publicWords(set.rule))
  const waits = waitsOn(after.length, unmet)
  const ids = (rules: readonly Rule[]): string => rules.map(ruleWords).join(";")
  return { id: `set:${at}:${ids(before)}>${ids(after)}`, words: rulesChanged(capitalized(inert(names(by))), changed, waits) }
}

export const unmetAt = (book: Rules, head: string): readonly string[] => {
  const stale = book.judgedAt === head ? [] : book.rules.filter((set) => atHead(set.rule)).map((set) => ruleWords(set.rule))
  return union(book.unmet, stale)
}

export const rulesRefusal = (number: number, book: Rules | null, head: string): string | null => {
  const unmet = book === null ? [] : unmetAt(book, head)
  if (unmet.length === 0) return null
  return `#${number} has unmet merge rules, so it neither merges nor leaves draft and auto-merge stays off: ${unmet.join("; ")}. pr.view lists them; Tend marks it ready once every rule holds`
}

export const rulesView = (book: Rules | null, names: Names) =>
  (book?.rules ?? []).map((set) => ({ rule: ruleWords(set.rule), setBy: names(set.by), at: stamp(set.at), met: !(book?.unmet ?? []).includes(ruleWords(set.rule)), releases: releaseOf(set.rule) }))
