// needs-you-tonight.ts — the refusal audit's rows in Needs you (2026-09-30, ruling 15 of 2026-10-01): what holds a thing on tonight's list back is brought to Brian as a row, never a flat refusal — Backlog's blockers in Backlog's group, a missing repository in Day's —, with the fixes he may make in place; and a blocker Backlog would not remove, or put back on his undo. Imports need-hops, night, stable-id; types from needs-you, presentation and unblock. No Tend import; nothing here reaches node.

import { hopOf, pageHop, talkToDayOf } from "./need-hops"
import { RUN_ANYWAY, type TonightDecision } from "./night"
import type { NeedInputs, NeedStations, Raw } from "./needs-you"
import type { DrawnMenuItem, DrawnNeedStation, DrawnTarget, Hop } from "./presentation"
import { stableIdOf } from "./stable-id"
import type { UnblockAsk } from "./unblock"

/** Where a listed thing stands on the page, when it does: the hop to it and what the row opens. */
type Place = { hops: Hop[]; opens?: DrawnTarget }
const NOWHERE: Place = { hops: [] }
const PLACES: { readonly [K in TonightDecision["ref"]["kind"]]: (id: string) => Place } = {
  block: (id) => ({ hops: [pageHop("Show the block", { kind: "block", id })], opens: { kind: "block", id } }),
  later: (id) => ({ hops: [pageHop("Show the row in Later", { kind: "later", id })], opens: { kind: "later", id } }),
  ticket: () => NOWHERE,
  project: () => NOWHERE,
}

const withoutStop = (reason: string): string => reason.replace(/\.$/, "")

const DECISION_WORDS: { readonly [K in TonightDecision["hold"]]: (decision: TonightDecision) => { word: string; compose: string } } = {
  blocked: (decision) => ({
    word: withoutStop(decision.reason),
    compose: `"${decision.title}" is on tonight's list, but Backlog publishes it ${withoutStop(decision.reason).replace(/^Blocked/, "blocked")}. Help me decide: remove or relate the blocker in Backlog, split off what can run now, take it off tonight, or run it tonight anyway. `,
  }),
  repository: (decision) => ({
    word: "Needs a repository",
    compose: `"${decision.title}" is on tonight's list, but Night has no repository to run it in. Help me decide which repository it runs in, or take it off tonight. `,
  }),
}

const REMOVE_TONIGHT: DrawnMenuItem = { label: "Remove from Tonight", action: "untonight" }

const REMOVE_BLOCKER = "Remove the blocker"

/** Remove the blocker (the refusal audit): Backlog asked to take away one of the blockers it publishes, each a choice — none it was already asked about; with none left, disabled saying so. */
const removeBlockerOf = (blocking: NonNullable<TonightDecision["blocking"]>, unblocks: readonly UnblockAsk[]): DrawnMenuItem[] => {
  const asked = new Set(unblocks.filter((ask) => ask.key === blocking.key && ask.state !== "refused").map((ask) => ask.blockedBy))
  const left = blocking.blockedBy.filter((key) => !asked.has(key))
  const item = { label: REMOVE_BLOCKER, action: "removeBlocker", subject: blocking.key }
  if (left.length === 0) return [{ ...item, reason: `Backlog was asked to remove ${blocking.blockedBy.join(", ")}; it answers on its next pass.` }]
  return [{ ...item, choice: { field: "blockedBy", options: left.map((key) => ({ value: key, label: key })) } }]
}

/** The fix Brian may make in place: run it anyway over its blockers, or ask Backlog to remove one; attach a repository to its block or row of Later, when Workers manages one. */
const fixesOf = (decision: TonightDecision, place: Place, inputs: NeedInputs): DrawnMenuItem[] => {
  if (decision.hold === "blocked") return [RUN_ANYWAY, ...(decision.blocking === undefined ? [] : removeBlockerOf(decision.blocking, inputs.state.unblocks))]
  const { repositories } = inputs
  if (place.opens === undefined || repositories.length === 0) return []
  return [{ label: "Attach a repository", action: "attach", subject: decision.ref.id, choice: { field: "repository", options: repositories.map((name) => ({ value: name, label: name })) } }]
}

/** Ruling 15 (2026-10-01): what Backlog publishes blocking a thing sits in Backlog's group — it is the source of truth; what only Day knows — no repository — in Day's. */
const TONIGHT_STATIONS: Readonly<Record<TonightDecision["hold"], (stations: NeedStations) => DrawnNeedStation>> = {
  blocked: (stations) => stations.backlog,
  repository: (stations) => stations.day,
}

/** Blocked Tonight (the needs-you rulings, the refusal audit): what holds a listed thing back is brought to Brian, not refused — Night waits on him, so it neither dismisses nor snoozes; ↗ is Day's assistant with the refusal and the options quoted, the block or row in ⋯; he decides there, or runs it anyway, attaches a repository or takes it off right on the row. */
export const tonightRowsOf = (inputs: NeedInputs): Raw[] => inputs.tonight.map((decision) => {
  const station = TONIGHT_STATIONS[decision.hold](inputs.stations)
  const words = DECISION_WORDS[decision.hold](decision)
  const place = PLACES[decision.ref.kind](decision.ref.id)
  return {
    id: `tonight:${decision.key}:${stableIdOf(decision.reason)}`, station, title: decision.title, word: words.word, headline: "decide", at: decision.at,
    isBlocked: true, target: decision.key, lead: null, menu: [...fixesOf(decision, place, inputs), REMOVE_TONIGHT],
    ...(place.opens === undefined ? {} : { opens: place.opens }),
    hop: hopOf(talkToDayOf(words.compose), place.hops, talkToDayOf("")),
    canDismiss: false, canSnooze: false, severity: "needs",
  }
})

/** A blocker Backlog would not remove, or would not put back on Brian's undo: its words, Talk to Day — nobody waits on it, so it dismisses. */
const UNBLOCK_TROUBLES: { readonly [K in UnblockAsk["state"]]?: string } = { refused: "Not removed", reblocking: "Not put back" }

export const unblockRowsOf = (inputs: NeedInputs): Raw[] => inputs.state.unblocks.flatMap((ask) => {
  const word = UNBLOCK_TROUBLES[ask.state]
  if (word === undefined || ask.reason === "") return []
  const station = inputs.stations.backlog
  const title = `${ask.blockedBy} blocking ${ask.key}`
  const verb = ask.state === "refused" ? "remove" : "put back"
  return [{
    id: `unblock-${ask.state}:${ask.id}:${stableIdOf(ask.reason)}`, station, title, word, headline: ask.reason, at: ask.at,
    isBlocked: false, target: "", lead: null, menu: [],
    hop: hopOf(talkToDayOf(`Backlog did not ${verb} ${title}: ${ask.reason} `), [], talkToDayOf("")),
    canDismiss: true, canSnooze: true, severity: "needs",
  }]
})
