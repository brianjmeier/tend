import { placeWordsOf, type Ask, type TendyId, type WaitingCall } from "../../protocol/src/index"
import { automationsIn } from "./automations"
import { faceOf, homeOf, IDLE, isListed, WAITS_FOR_THE_WAKE, type Data, type Face, type Tendy } from "./index"
import { snoozeOf } from "./snooze"
import { tendyOfCall } from "./waiting"

export type Call =
  | { readonly kind: "ask"; readonly ask: Ask }
  | { readonly kind: "refused"; readonly call: WaitingCall; readonly why: string }
  | { readonly kind: "unrevived"; readonly why: string }
  | { readonly kind: "chooses"; readonly to: string }

const callerOf = (data: Data, call: WaitingCall): TendyId | null => {
  const tendy = tendyOfCall(data, call)
  return tendy !== null && data.tendies.some((one) => one.id === tendy) ? tendy : (homeOf(data)?.id ?? null)
}

const stateCalls = (data: Data, tendy: Tendy): readonly Call[] => {
  const { state } = tendy
  if (state.kind === "chooses") return [{ kind: "chooses", to: state.to }]
  if (state.kind === "stoppedByDaemon" && state.revival.kind === "refused" && automationsIn(data, tendy.parent ?? tendy.id) === "on") return [{ kind: "unrevived", why: state.revival.why }]
  return []
}

export const callsOf = (data: Data, tendy: Tendy): readonly Call[] => [
  ...data.asks.filter((ask) => ask.from === tendy.id).map((ask): Call => ({ kind: "ask", ask })),
  ...data.waiting.flatMap((call): readonly Call[] => (call.refused !== null && callerOf(data, call) === tendy.id ? [{ kind: "refused", call, why: call.refused.why }] : [])),
  ...stateCalls(data, tendy),
]

export const callsOnYou = (data: Data, tendy: Tendy): boolean => snoozeOf(data, tendy.id) === null && callsOf(data, tendy).length > 0

export const asksCalling = (data: Data): readonly Ask[] => {
  const calling = new Set(data.tendies.filter((tendy) => snoozeOf(data, tendy.id) === null).flatMap((tendy) => callsOf(data, tendy)).flatMap((call) => (call.kind === "ask" ? [call.ask.id] : [])))
  const known = new Set<string>(data.tendies.map((tendy) => tendy.id))
  return data.asks.filter((ask) => calling.has(ask.id) || !known.has(ask.from))
}

const withHelpers = (data: Data, tendy: Tendy): readonly Tendy[] => [tendy, ...data.tendies.filter((one) => one.parent === tendy.id && !isListed(one))]

export const callsOnYouAt = (data: Data, tendy: Tendy): boolean => withHelpers(data, tendy).some((one) => callsOnYou(data, one))

const questionWaits = (data: Data, tendy: Tendy): boolean => snoozeOf(data, tendy.id) !== null && withHelpers(data, tendy).some((one) => callsOf(data, one).some((call) => call.kind !== "unrevived"))

export const faceIn = (data: Data, tendy: Tendy): Face => {
  const face = faceOf(tendy.state, callsOnYouAt(data, tendy))
  return face === IDLE && questionWaits(data, tendy) ? WAITS_FOR_THE_WAKE : face
}

export const stateCallWords = (tendy: Tendy, call: Extract<Call, { readonly kind: "unrevived" | "chooses" }>): string =>
  call.kind === "unrevived" ? `Not revived after the restart: ${call.why}` : `Waits for you to leave it on ${placeWordsOf(call.to)} or keep it on ${placeWordsOf(tendy.machine)}`
