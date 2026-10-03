
import type { DrawnHop, DrawnNeedStation, DrawnTarget, Hop } from "./presentation"

export const TALK_TO_DAY = "Ask Day about this"

export const talkToDayOf = (compose: string): Hop => ({ label: TALK_TO_DAY, to: { kind: "day" }, compose })

const NO_SESSION_YET = "It has no session yet."

export const sessionHop = (label: string, sessionId: string | null, compose: string, gone: string): Hop => {
  if (sessionId === null) return { label, to: { kind: "session", sessionId: "" }, compose, reason: NO_SESSION_YET }
  if (gone !== "") return { label, to: { kind: "session", sessionId }, compose, reason: gone }
  return { label, to: { kind: "session", sessionId }, compose }
}

export const pageHop = (label: string, target: DrawnTarget): Hop => ({ label, to: { kind: "page", target }, compose: "" })

export const stationHop = (label: string, station: DrawnNeedStation): Hop => ({ label, to: { kind: "station", stationId: station.id }, compose: "" })

export const prsDeskHop = (station: string, number: number): Hop => ({ label: "Open in PRs", to: { kind: "desk", station, desk: String(number) }, compose: "" })

export const hopOf = (lead: Hop, others: readonly Hop[], day: Hop): DrawnHop => ({ lead, others: lead.to.kind === "day" ? others : [...others, day] })
