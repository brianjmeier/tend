import { useEffect, useState } from "react"

import type { Client } from "../../../../packages/client/src/index"
import type { MachineEntry } from "../../../../packages/protocol/src/index"
import { StandingBanner, type BannerPress } from "../kit/banner"
import { useTimers } from "../kit/timers"
import { instantWords, type ViewerClock } from "../transcript/turn-time"
import { reconnect } from "./out-of-reach"

export const UNREACHABLE_AFTER_MS = 2 * 60_000

export type MachineAway = "reconnecting" | "unreachable" | "signIn" | "stopped"

const entryOf = (machines: readonly MachineEntry[], machine: string): MachineEntry | null => machines.find((one) => one.machine === machine) ?? null

export const awayOf = (machines: readonly MachineEntry[], machine: string, now: number): MachineAway | null => {
  const entry = entryOf(machines, machine)
  if (entry === null || entry.kind !== "notConnected") return null
  const { reach } = entry
  if (reach.kind === "signedOut") return "signIn"
  if (reach.kind === "stopped") return "stopped"
  if (reach.kind === "trying") return "reconnecting"
  return now - Date.parse(reach.since) >= UNREACHABLE_AFTER_MS ? "unreachable" : "reconnecting"
}

const crossingOf = (machines: readonly MachineEntry[], machine: string): number | null => {
  const entry = entryOf(machines, machine)
  return entry?.kind === "notConnected" && entry.reach.kind === "down" ? Date.parse(entry.reach.since) + UNREACHABLE_AFTER_MS : null
}

export const useMachineAway = (machines: readonly MachineEntry[], machine: string): MachineAway | null => {
  const timers = useTimers()
  const [now, setNow] = useState(() => timers.now())
  const crossing = crossingOf(machines, machine)
  useEffect(() => {
    const at = timers.now()
    setNow(at)
    if (crossing === null || crossing <= at) return
    const armed = timers.setTimeout(() => setNow(timers.now()), crossing - at)
    return () => timers.clearTimeout(armed)
  }, [timers, crossing])
  return awayOf(machines, machine, now)
}

export const retryOf = (call: Client["call"], machines: readonly MachineEntry[], machine: string, refuse: (why: string) => void): (() => void) | null => {
  const entry = entryOf(machines, machine)
  if (entry === null || entry.kind !== "notConnected" || !entry.redials) return null
  return () =>
    void reconnect(call, machine).then((why) => {
      if (why !== null) refuse(why)
    })
}

export const awaySentence = (away: MachineAway, name: string): string => {
  if (away === "reconnecting") return `Reconnecting to ${name}. This chat may be behind.`
  if (away === "unreachable") return `${name} is unreachable. This chat stopped updating.`
  if (away === "stopped") return `${name} is stopped. Start it in ${name}'s settings.`
  return `${name} needs you to sign in. This chat stopped updating.`
}

export function MachineAwayBanner({ away, name, retry }: { readonly away: MachineAway; readonly name: string; readonly retry: (() => void) | null }) {
  const calm = away === "reconnecting" || away === "stopped"
  const press: BannerPress | null = calm || retry === null ? null : { label: "Retry", icon: "retry", onPress: retry }
  return (
    <StandingBanner tone={calm ? "warn" : "lost"} busy={away === "reconnecting"} title={null} press={press}>
      {awaySentence(away, name)}
    </StandingBanner>
  )
}

export const stoppedWords = (at: string, now: number, viewer: ViewerClock): string => `Stopped by you at ${instantWords(Date.parse(at), now, viewer)}`
