import { placeWordsOf, type Ask, type TendyId, type WaitingCall, type WorkState } from "../../protocol/src/index"
import { automationsIn } from "./automations"
import { faceOf, homeOf, type Data, type FaceState, type Tendy } from "./index"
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
  if (state.kind === "stoppedByDaemon" && state.revival.kind === "refused" && automationsIn(data, tendy.id) === "on") return [{ kind: "unrevived", why: state.revival.why }]
  return []
}

export const callsOf = (data: Data, tendy: Tendy): readonly Call[] => [
  ...data.asks.filter((ask) => ask.from === tendy.id).map((ask): Call => ({ kind: "ask", ask })),
  ...data.waiting.flatMap((call): readonly Call[] => (call.refused !== null && callerOf(data, call) === tendy.id ? [{ kind: "refused", call, why: call.refused.why }] : [])),
  ...stateCalls(data, tendy),
]

export const callsOnYou = (data: Data, tendy: Tendy): boolean => callsOf(data, tendy).length > 0

export const asksCalling = (data: Data): readonly Ask[] => {
  const calling = new Set(data.tendies.flatMap((tendy) => callsOf(data, tendy)).flatMap((call) => (call.kind === "ask" ? [call.ask.id] : [])))
  return data.asks.filter((ask) => calling.has(ask.id))
}

export const faceStateOf = (calls: boolean, state: WorkState): FaceState => {
  if (calls) return "needs"
  const face = faceOf(state).state
  return face === "needs" ? "idle" : face
}

export const stateCallWords = (tendy: Tendy, call: Extract<Call, { readonly kind: "unrevived" | "chooses" }>): string =>
  call.kind === "unrevived" ? `Not revived after the restart: ${call.why}` : `Waits for you to leave it on ${placeWordsOf(call.to)} or keep it on ${placeWordsOf(tendy.machine)}`
