// need-hops.ts — the hops a Needs you row carries (v3 §3): into a session — disabled saying why when it has none yet or is gone —, a thing on Day's page, another station's page or a pull request on PRs' desk, and Talk to Day, last on every row's ⋯ unless it leads. Types from presentation. No Tend import; nothing here reaches node.

import type { DrawnHop, DrawnNeedStation, DrawnTarget, Hop } from "./presentation"

export const TALK_TO_DAY = "Ask Day about this"

/** Ask Day about this, with the row quoted: last on every row's ⋯ — never named like the station's own Talk to Day (DAY-09). */
export const talkToDayOf = (compose: string): Hop => ({ label: TALK_TO_DAY, to: { kind: "day" }, compose })

const NO_SESSION_YET = "It has no session yet."

/** A hop into a session; with none yet, or one that is gone, disabled saying why. */
export const sessionHop = (label: string, sessionId: string | null, compose: string, gone: string): Hop => {
  if (sessionId === null) return { label, to: { kind: "session", sessionId: "" }, compose, reason: NO_SESSION_YET }
  if (gone !== "") return { label, to: { kind: "session", sessionId }, compose, reason: gone }
  return { label, to: { kind: "session", sessionId }, compose }
}

export const pageHop = (label: string, target: DrawnTarget): Hop => ({ label, to: { kind: "page", target }, compose: "" })

/** Another station's own page (stage.openStation). */
export const stationHop = (label: string, station: DrawnNeedStation): Hop => ({ label, to: { kind: "station", stationId: station.id }, compose: "" })

export const prsDeskHop = (station: string, number: number): Hop => ({ label: "Open in PRs", to: { kind: "desk", station, desk: String(number) }, compose: "" })

/** v3 §3: ↗ is `lead`, the ⋯ lists the others and Talk to Day last — once. */
export const hopOf = (lead: Hop, others: readonly Hop[], day: Hop): DrawnHop => ({ lead, others: lead.to.kind === "day" ? others : [...others, day] })
