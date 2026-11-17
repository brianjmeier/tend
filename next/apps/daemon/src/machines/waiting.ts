import { at, decodeWith, hand, json, list, PROCEDURES, refusal as refusalCodec, struct, text, words, type At, type Decoder, type Hand, type Json, type KeptName, type ProcedureName, type Refusal } from "../../../../packages/protocol/src/index"
import { refusal, type Refusing } from "../../../../packages/tend/src/answers"
import { sleep, type Clock, type MachineId } from "../../../../packages/world/src/index"
import type { Link } from "../link/index"
import type { Report } from "../scope/task"
import type { Read, ReadError } from "../serve/index"
import { parsePartKey, type PartKey, type Writer } from "../state/index"

export const WAITING = parsePartKey("machines/waiting") as PartKey

export const ASK_AGAIN_MS = 5_000

export type Waiting = { readonly id: string; readonly procedure: KeptName; readonly input: Json; readonly hand: Hand; readonly machine: MachineId; readonly at: At }

export type Asked = Omit<Waiting, "at">

export type Tried = { readonly kind: "answered"; readonly read: Read<unknown> } | { readonly kind: "silent"; readonly refusal: Refusal }

export type AskAgain = (call: Waiting, signal: AbortSignal) => Promise<Tried>

export type Teller = (call: Waiting, refusal: Refusal) => Promise<void>

export type Tellers = Readonly<Record<KeptName, Teller>>

export type Waits = {
  holds(machine: MachineId): boolean
  keep(call: Asked): Promise<void>
  follow(again: AskAgain, signal: AbortSignal): Promise<void>
}

export type WaitsOptions = {
  readonly writer: Writer
  readonly clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">
  readonly link: (machine: MachineId) => Link | null
  readonly tellers: Tellers
  readonly report: Report
}

const KEPT_NAMES = (Object.keys(PROCEDURES) as ProcedureName[]).filter((name): name is KeptName => PROCEDURES[name].silent === "kept")

type Stored = { readonly id: string; readonly procedure: KeptName; readonly input: Json; readonly hand: Hand; readonly machine: string; readonly at: At }

export const waitingCalls: Decoder<readonly Stored[]> = list(struct<Stored>({ id: text, procedure: words<KeptName>(KEPT_NAMES), input: json, hand, machine: text, at }))

const REFUSING: Readonly<Record<ReadError, Refusing>> = { gone: "gone", invalid: "invalid", machine: "unreachable", unknown: { kind: "unknown", closest: [] } }

type RefusedAnswer = { readonly kind: "refused"; readonly refusal: Refusal }

const refusedAnswer = struct<RefusedAnswer>({ kind: words<"refused">(["refused"]), refusal: refusalCodec })

export const refusalOf = (read: Read<unknown>): Refusal | null => {
  if (read.kind === "refused") return refusal(REFUSING[read.error], read.why)
  if (read.kind === "waits") return refusal("invalid", `a call asked again was answered that it waits for the link to ${read.machine}, where it is applied or refused`)
  const answered = decodeWith(refusedAnswer, read.answer)
  return answered.kind === "decoded" ? answered.value.refusal : null
}

const stamp = (ms: number): At => new Date(ms).toISOString()

type Asking = { readonly again: AskAgain; readonly signal: AbortSignal }

const storedOf = (writer: Writer, report: Report): readonly Stored[] => {
  const read = decodeWith(waitingCalls, writer.doc().part(WAITING) ?? [])
  if (read.kind === "decoded") return read.value
  report("the calls that wait for a link do not read, so this daemon starts with none", new Error(read.why))
  return []
}

export const openWaits = (options: WaitsOptions): Waits => {
  const { writer, clock, link, tellers, report } = options
  let calls: readonly Waiting[] = storedOf(writer, report).map((one) => ({ ...one, machine: one.machine as MachineId }))
  let asking: Asking | null = null
  const watched = new Map<MachineId, Link>()
  const draining = new Set<MachineId>()

  const written = async (): Promise<void> => {
    await writer.commit(() => new Map<PartKey, Json | null>([[WAITING, calls.length === 0 ? null : (calls as unknown as Json)]]))
  }

  const firstFor = (machine: MachineId): Waiting | null => calls.find((one) => one.machine === machine) ?? null

  const machines = (): readonly MachineId[] => [...new Set(calls.map((one) => one.machine))]

  const drop = async (call: Waiting): Promise<void> => {
    calls = calls.filter((one) => one !== call)
    await written().catch((error: unknown) => report(`${call.procedure} for ${call.machine} was answered, but this daemon's state document still keeps it to ask again`, error))
  }

  const settled = async (call: Waiting, answered: Read<unknown>): Promise<void> => {
    const refused = refusalOf(answered)
    if (refused !== null) await tellers[call.procedure](call, refused).catch((error: unknown) => report(`whoever made ${call.procedure} for ${call.machine} could not be told it was refused`, error))
    await drop(call)
  }

  const drain = async (machine: MachineId, { again, signal }: Asking): Promise<void> => {
    if (draining.has(machine)) return
    draining.add(machine)
    try {
      let next = firstFor(machine)
      while (next !== null && !signal.aborted) {
        const call: Waiting = next
        const tried = await again(call, signal).then(
          (one): Tried | null => one,
          (error: unknown) => {
            if (!signal.aborted) report(`${call.procedure} kept for ${machine} could not be asked again`, error)
            return null
          },
        )
        next = tried === null || signal.aborted || tried.kind === "silent" ? null : await settled(call, tried.read).then(() => firstFor(machine))
      }
    } finally {
      draining.delete(machine)
    }
  }

  const askNow = (machine: MachineId): void => {
    if (asking === null) return
    void drain(machine, asking).catch((error: unknown) => report(`asking again what waits for ${machine} failed`, error))
  }

  const watch = (machine: MachineId): void => {
    const reached = link(machine)
    if (asking === null || reached === null || watched.get(machine) === reached) return
    watched.set(machine, reached)
    reached.watch((state) => {
      if (state.kind === "connected") askNow(machine)
    }, asking.signal)
  }

  const connected = (machine: MachineId): boolean => link(machine)?.state().kind === "connected"

  return {
    holds: (machine) => firstFor(machine) !== null,
    keep: async (call) => {
      const kept: Waiting = { ...call, at: stamp(clock.now()) }
      calls = [...calls, kept]
      try {
        await written()
      } catch (error) {
        calls = calls.filter((one) => one !== kept)
        throw error
      }
      watch(call.machine)
    },
    follow: async (again, signal) => {
      asking = { again, signal }
      machines().forEach((machine) => {
        watch(machine)
        askNow(machine)
      })
      while (!signal.aborted) {
        await sleep(clock, ASK_AGAIN_MS, signal).catch(() => undefined)
        machines().forEach((machine) => {
          watch(machine)
          if (!signal.aborted && connected(machine)) askNow(machine)
        })
      }
    },
  }
}
