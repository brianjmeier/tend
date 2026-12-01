import type { Client } from "../../../../packages/client/src/index"
import type { MachineEntry } from "../../../../packages/protocol/src/index"
import { StandingBanner, type BannerPress } from "../kit/banner"
import type { SignInCalls } from "../settings/sign-in"
import { SignInBanner } from "./sign-in"
import { instantWords, type ViewerClock } from "../transcript/turn-time"
import { reconnect } from "./out-of-reach"
import { entryOf, type MachineAway } from "./use-machine-away"

export { awayOf, UNREACHABLE_AFTER_MS, useMachineAway, type MachineAway } from "./use-machine-away"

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

export function MachineAwayBanner({ away, name, retry, signIn }: { readonly away: MachineAway; readonly name: string; readonly retry: (() => void) | null; readonly signIn: SignInCalls | null }) {
  if (away === "signIn" && signIn !== null)
    return (
      <SignInBanner calls={signIn} name={name} tone="lost" busy={false} title={null} redial={retry === null ? null : { label: "Retry", icon: "retry", onPress: retry }}>
        {awaySentence(away, name)}
      </SignInBanner>
    )
  const calm = away === "reconnecting" || away === "stopped"
  const presses: readonly BannerPress[] = calm || retry === null ? [] : [{ label: "Retry", icon: "retry", onPress: retry }]
  return (
    <StandingBanner tone={calm ? "warn" : "lost"} busy={away === "reconnecting"} title={null} presses={presses}>
      {awaySentence(away, name)}
    </StandingBanner>
  )
}

export const stoppedWords = (at: string, now: number, viewer: ViewerClock): string => `Stopped by you at ${instantWords(Date.parse(at), now, viewer)}`
