import { decodeWith, HOME_MACHINE, json, list, PROCEDURES, struct, TendyId, text, whole, type Answer, type Decoder, type GateAnswer, type Hand, type Json, type ProgramCall, type ToolCall } from "../../../../packages/protocol/src/index"
import { refused } from "../../../../packages/tend/src/answers"
import { CallName } from "../../../../packages/tend/src/ids"
import { getTendy, type Roster, type RosterEntry } from "../../../../packages/tend/src/ports"
import type { MachineId } from "../../../../packages/world/src/index"
import type { Answer as Served, MachineFault, ToHome } from "../link/index"
import type { Listed } from "../registry/index"
import type { Procedure } from "./far"

export const FAR_CALL = "tools.call"
export const FAR_JUDGE = "gate.judge"
export const FAR_TOOLS = "tools.list"

export type TendyCalls = {
  call(tendy: TendyId, call: ToolCall, signal: AbortSignal): Promise<Answer>
  judge(tendy: TendyId, call: ProgramCall, signal: AbortSignal): Promise<GateAnswer>
  tools(tendy: TendyId): Promise<readonly Listed[]>
}

type Asked<T> = { readonly tendy: TendyId; readonly ask: T }

type Counted<T> = Asked<T> & { readonly spoken: number }

const asked = <T>(ask: Decoder<T>): Decoder<Asked<T>> => struct<Asked<T>>({ tendy: TendyId, ask })

const counted = <T>(ask: Decoder<T>): Decoder<Counted<T>> => struct<Counted<T>>({ tendy: TendyId, spoken: whole, ask })

export type Spoken = (tendy: TendyId, count: number) => Promise<void>

const toolCall = PROCEDURES["tools.call"].input
const programCall = PROCEDURES["gate.judge"].input
const listed: Decoder<readonly Listed[]> = list(struct<Listed>({ call: CallName, mcp: text, says: text, input: json as Decoder<Listed["input"]> }))

type Placed = { readonly kind: "placed"; readonly entry: RosterEntry } | { readonly kind: "refused"; readonly why: string }

export type ListedName = (tendy: TendyId) => string | null

const placed = (roster: Roster, listed: ListedName, from: MachineId, tendy: TendyId): Placed => {
  const entry = getTendy(roster, tendy)
  const name = entry === null ? listed(tendy) : null
  if (name !== null) return { kind: "refused", why: `${name} is not on Home's roster: Home never placed it on ${from}, so ${from} makes no call as it` }
  if (entry === null) return { kind: "refused", why: `no Tendy ${tendy} is on Home's roster, so ${from} makes no call as it` }
  if (entry.machine === HOME_MACHINE) return { kind: "refused", why: `${entry.name} is Home's own Tendy, so ${from} makes no call as it` }
  if (entry.machine !== from) return { kind: "refused", why: `${entry.name} runs on ${entry.machine}, so ${from} makes no call as it` }
  return { kind: "placed", entry }
}

const servedAs =
  <A extends Asked<unknown>>(read: Decoder<A>, roster: () => Roster, listed: ListedName, run: (entry: RosterEntry, asked: A, signal: AbortSignal) => Promise<Json>, refusing: (why: string) => Json) =>
  async (by: Hand, input: Json, signal: AbortSignal): Promise<Served> => {
    if (by.kind !== "machine") return { kind: "failed", why: "Home answers this only to a linked machine, in that machine's own hand" }
    const from = by.machine as MachineId
    const sent = decodeWith(read, input)
    if (sent.kind === "refused") return { kind: "failed", why: `Home does not read what ${from} sent: ${sent.why}` }
    const at = placed(roster(), listed, from, sent.value.tendy)
    if (at.kind === "refused") return { kind: "answered", value: refusing(at.why) }
    return { kind: "answered", value: await run(at.entry, sent.value, signal) }
  }

export const homeServes = (roster: () => Roster, here: TendyCalls, listed: ListedName, spoken: Spoken): Readonly<Record<string, Procedure>> => ({
  [FAR_CALL]: servedAs(counted(toolCall), roster, listed, async (entry, sent, signal) => {
    await spoken(entry.id, sent.spoken)
    return (await here.call(entry.id, sent.ask, signal)) as unknown as Json
  }, (why) => refused("denied", why) as unknown as Json),
  [FAR_JUDGE]: servedAs(counted(programCall), roster, listed, async (entry, sent, signal) => {
    await spoken(entry.id, sent.spoken)
    return (await here.judge(entry.id, sent.ask, signal)) as unknown as Json
  }, (reason) => ({ kind: "refuse", reason })),
  [FAR_TOOLS]: servedAs(asked(json), roster, listed, async (entry) => (await here.tools(entry.id)) as unknown as Json, () => []),
})

const faultWords = ({ reason, waitMs }: MachineFault): string => (waitMs === null ? reason : `${reason}, and Home tries this machine again in ${Math.ceil(waitMs / 1000)} s`)

type Heard<T> = { readonly kind: "heard"; readonly value: T } | { readonly kind: "not-sent"; readonly why: string } | { readonly kind: "unanswered"; readonly why: string }

const heardFrom = async <T>(home: ToHome, procedure: string, input: Json, answer: Decoder<T>, signal: AbortSignal | null): Promise<Heard<T>> => {
  const sent = await home.request(procedure, input, signal)
  if (sent.kind === "fault") return { kind: "not-sent", why: faultWords(sent.fault) }
  if (sent.kind === "unanswered") return { kind: "unanswered", why: faultWords(sent.fault) }
  const read = decodeWith(answer, sent.value)
  return read.kind === "decoded" ? { kind: "heard", value: read.value } : { kind: "unanswered", why: `Home answered ${procedure} with something this machine does not read: ${read.why}` }
}

export const toHome = (home: ToHome, spoken: (tendy: TendyId) => number): TendyCalls => {
  const lastTools = new Map<TendyId, readonly Listed[]>()
  return {
    call: async (tendy, call, signal) => {
      const heard = await heardFrom(home, FAR_CALL, { tendy, spoken: spoken(tendy), ask: call } as unknown as Json, PROCEDURES["tools.call"].answer, signal)
      if (heard.kind === "heard") return heard.value
      return refused("unreachable", heard.kind === "not-sent" ? `${call.call} did not run: ${heard.why}` : `${call.call} was sent to Home and its answer did not come back, so it may have run: ${heard.why}`)
    },
    judge: async (tendy, call, signal) => {
      const heard = await heardFrom(home, FAR_JUDGE, { tendy, spoken: spoken(tendy), ask: call } as unknown as Json, PROCEDURES["gate.judge"].answer, signal)
      return heard.kind === "heard" ? heard.value : { kind: "refuse", reason: `${call.tool} did not run: ${heard.why}` }
    },
    tools: async (tendy) => {
      const heard = await heardFrom(home, FAR_TOOLS, { tendy, ask: null }, listed, null)
      if (heard.kind !== "heard") return lastTools.get(tendy) ?? []
      lastTools.set(tendy, heard.value)
      return heard.value
    },
  }
}
