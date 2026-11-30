import { closest, decodeWith, flag, isRecord, json, list, SettingId, struct, TendyId, text, union, words, type Answer, type Json } from "../../../../packages/protocol/src/index"
import { doneAll, queued, refusal, refused } from "../../../../packages/tend/src/answers"
import { sleep, type Files, type Ids, type MachineId, type Timers } from "../../../../packages/world/src/index"
import type { Asks } from "../asks/index"
import type { Link } from "../link/index"
import { startingWords, unservedWords } from "../machines/far"
import type { Report } from "../scope/task"
import { HOME_PART, type SecretGiven } from "../settings/index"
import { parsePartKey, type PartKey, type Writer } from "../state/index"
import { homeAlreadyMovingWords, homeThereWords, type CalledBack, type HomeHanding, type Tendies } from "./index"

export const FAR_HOME = "tendies.takeHome"

export const FAR_HOME_BACK = "tendies.callBackHome"

export const MOVE_AGAIN_MS = 60_000

export const HOME_NOT_MOVING = "Home is not moving, so there is nothing to stop."

export const stopUnansweredWords = (to: string): string => `${to} does not answer, so it cannot say whether it took Home, and the move still waits for it.`

export const stopUnreadWords = (to: string, why: string): string => `${to} could not say whether it took Home, so the move still waits for it: ${why}`

export const unlinkMovingWords = (to: string): string => `${to} stays linked while Home moves to it: stop the move on its row first, then unlink it.`

type CallBack = { readonly tendy: TendyId; readonly move: string; readonly drop: boolean }

const callBackCodec = struct<CallBack>({ tendy: TendyId, move: text, drop: flag })

const calledCodec = words<CalledBack>(["taken", "dropped", "never"])

type Heard = { readonly kind: "said"; readonly said: CalledBack } | { readonly kind: "failed"; readonly why: string } | { readonly kind: "silent" }

type SentPart = { readonly key: string; readonly value: Json }

type SentFile = { readonly path: string; readonly bytes: string }

type Sent = { readonly record: Json; readonly move: string; readonly parts: readonly SentPart[]; readonly files: readonly SentFile[]; readonly secrets: readonly SecretGiven[] }

type Took = { readonly kind: "taken"; readonly missing: readonly string[] } | { readonly kind: "refused"; readonly why: string }

const sentCodec = struct<Sent>({
  record: json,
  move: text,
  parts: list(struct<SentPart>({ key: text, value: json })),
  files: list(struct<SentFile>({ path: text, bytes: text })),
  secrets: list(struct<SecretGiven>({ id: SettingId, label: text })),
})

const tookCodec = union<Took>({ taken: { missing: list(text) }, refused: { why: text } })

export type HomeMoveOptions = {
  readonly machine: MachineId
  readonly roster: Pick<Tendies, "handing" | "handHome" | "handingHome" | "homeHanded" | "homeKept" | "takeHome" | "stoppedAway" | "homeKeptAnyway" | "stoppedAwayDropped" | "calledBack">
  readonly writer: Writer
  readonly asks: () => Pick<Asks, "keysOf" | "took" | "gave"> | null
  readonly files: Pick<Files, "list" | "kind" | "read" | "writePrivate" | "createDirAll">
  readonly conversations: string
  readonly link: (machine: MachineId) => Link | null
  readonly linked: () => readonly MachineId[]
  readonly secrets: () => readonly SecretGiven[]
  readonly ids: Ids
  readonly clock: Timers
  readonly listed: (machine: MachineId, signal: AbortSignal) => Promise<boolean>
  readonly report: Report
}

export type HomeMoves = {
  move(to: string, signal: AbortSignal): Promise<Answer>
  take(input: Json): Promise<Json>
  stop(anyway: boolean, signal: AbortSignal): Promise<Answer>
  callBack(input: Json): Promise<Json>
  follow(connected: (heard: () => void, signal: AbortSignal) => void, signal: AbortSignal): Promise<void>
}

type Sending = { readonly kind: "took"; readonly took: Took } | { readonly kind: "ended"; readonly why: string } | { readonly kind: "silent" } | { readonly kind: "unread" }

const allOf = (words: readonly string[]): string => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`)

export const secretsAgainWords = (to: string, from: string, labels: readonly string[]): string =>
  `Secrets never cross between machines, so give ${labels.length === 1 ? "this one" : "these"} again on ${to} for Home to use there: ${allOf(labels)}. ${labels.length === 1 ? "It stays" : "They stay"} given on ${from}.`

export const homeUnlinkedWords = (to: string, from: string): string => `Tend links no machine ${to}, so Home stays on ${from}.`

export const homeUnansweredWords = (to: string, from: string): string => `${to} does not answer, so Home stays on ${from}: move it once ${to} is connected again.`

export const homeWaitsWords = (to: string, from: string): string => `${to} to answer: Home rests on ${from} without taking a turn until then, and moves to ${to} as soon as it answers`

export const homeUnreadWords = (to: string, from: string): string =>
  `${from} to read Home's conversation again, which it could not read to send: Home rests on ${from} without taking a turn, and is sent to ${to} on the next try`

export const homeOlderWords = (to: string): string => `Home stays where it runs: ${to} runs an older Tend that cannot take Home, so update Tend on ${to} first, then move Home again.`

export const homeUntakenWords = (to: string, why: string): string => `Home stays where it runs: ${to} could not take it, so nothing was moved: ${why}`

const unservedBy = (why: string): boolean => why.startsWith(`${unservedWords(FAR_HOME)}:`)

export const homeRefusedThereWords = (to: string, why: string): string => `${to} did not take Home, so it stays where it was: ${why}`

export const homeMoves = (options: HomeMoveOptions): HomeMoves => {
  const { machine, roster, writer, files, conversations, report } = options
  let sending: Promise<Answer> | null = null

  const keysOf = (tendy: TendyId): readonly PartKey[] => {
    const doc = writer.doc()
    const own = doc.keys().filter((key) => key.split("/").includes(tendy))
    const home = doc.part(HOME_PART) === null ? [] : [HOME_PART]
    return [...own, ...home, ...(options.asks()?.keysOf(tendy) ?? [])]
  }

  const filesUnder = async (folder: string, at: string): Promise<readonly SentFile[]> => {
    const kind = await files.kind(at)
    if (kind.kind === "file") return [{ path: at.slice(folder.length + 1), bytes: Buffer.from(await files.read(at)).toString("base64") }]
    if (kind.kind !== "folder") return []
    return (await Promise.all((await files.list(at)).map((path) => filesUnder(folder, path)))).flat()
  }

  const sentOf = async (handing: HomeHanding, record: Json): Promise<Sent> => {
    const doc = writer.doc()
    const parts = keysOf(handing.tendy).filter((key) => !key.startsWith("roster/") && !key.startsWith("models/tendies/")).flatMap((key) => {
      const value = doc.part(key)
      return value === null ? [] : [{ key, value }]
    })
    return { record, move: handing.move, parts, files: await filesUnder(`${conversations}/${handing.tendy}`, `${conversations}/${handing.tendy}`), secrets: options.secrets() }
  }

  const sent = async (link: Link, handing: HomeHanding, record: Json, signal: AbortSignal): Promise<Sending> => {
    const payload = await sentOf(handing, record).catch((error: unknown) => {
      report(`reading Home to send it to ${handing.to}`, error)
      return null
    })
    if (payload === null) return { kind: "unread" }
    const forwarded = await link.request(options.ids.mint(), { kind: "tend" }, FAR_HOME, payload as unknown as Json, signal).catch(() => null)
    if (forwarded === null) return { kind: "silent" }
    if (forwarded.kind === "fault" && (link.state().kind !== "connected" || forwarded.fault.reason === startingWords(FAR_HOME))) return { kind: "silent" }
    if (forwarded.kind === "fault") return { kind: "ended", why: unservedBy(forwarded.fault.reason) ? homeOlderWords(handing.to) : homeUntakenWords(handing.to, forwarded.fault.reason) }
    const read = decodeWith(tookCodec, forwarded.value)
    return read.kind === "decoded" ? { kind: "took", took: read.value } : { kind: "took", took: { kind: "refused", why: `its answer does not read: ${read.why}` } }
  }

  const settled = async (handing: HomeHanding, took: Took, signal: AbortSignal): Promise<Answer> => {
    if (took.kind === "refused") {
      await roster.homeKept()
      return refused("invalid", homeRefusedThereWords(handing.to, took.why))
    }
    await options.listed(handing.to as MachineId, signal)
    const keys = keysOf(handing.tendy)
    options.asks()?.gave(handing.tendy)
    await roster.homeHanded(handing, keys)
    const moved = { moved: handing.to }
    return took.missing.length === 0 ? doneAll(moved) : doneAll({ ...moved, secrets: secretsAgainWords(handing.to, machine, took.missing) })
  }

  const sendAndSettle = async (link: Link, handing: HomeHanding, record: Json, signal: AbortSignal): Promise<Answer> => {
    const sending = await sent(link, handing, record, signal)
    if (sending.kind === "silent") return queued(homeWaitsWords(handing.to, machine), "delivery")
    if (sending.kind === "unread") return queued(homeUnreadWords(handing.to, machine), "delivery")
    if (sending.kind === "ended") {
      await roster.homeKept()
      return refused("invalid", sending.why)
    }
    return settled(handing, sending.took, signal)
  }

  const once = (work: () => Promise<Answer>): Promise<Answer> => {
    if (sending !== null) return sending
    const running = work().finally(() => {
      sending = null
    })
    sending = running
    return running
  }

  const move = async (asked: string, signal: AbortSignal): Promise<Answer> => {
    const to = asked as MachineId
    const moving = roster.handing()
    if (moving !== null) return refused("invalid", homeAlreadyMovingWords(moving.to))
    if (to === machine) return refused("invalid", homeThereWords(machine))
    const link = options.link(to)
    if (link === null) return { kind: "refused", refusal: refusal({ kind: "unknown", closest: closest(to, [machine, ...options.linked()]) }, homeUnlinkedWords(to, machine)) }
    if (link.state().kind !== "connected") return refused("unreachable", homeUnansweredWords(to, machine))
    const handing = await roster.handHome(to, options.ids.mint())
    if (handing.kind === "refused") return handing
    return once(() => sendAndSettle(link, handing.handing, handing.record, signal))
  }

  const resend = async (signal: AbortSignal): Promise<void> => {
    const handing = roster.handingHome()
    if (handing === null || handing.kind === "refused") return
    const link = options.link(handing.handing.to as MachineId)
    if (link === null || link.state().kind !== "connected") return
    const answer = await once(() => sendAndSettle(link, handing.handing, handing.record, signal))
    if (answer.kind === "refused") report(`moving Home to ${handing.handing.to} again after a stop`, new Error(answer.refusal.why))
  }

  const asked = async (handing: HomeHanding, drop: boolean, signal: AbortSignal): Promise<Heard> => {
    const link = options.link(handing.to as MachineId)
    if (link === null || link.state().kind !== "connected") return { kind: "silent" }
    const input: CallBack = { tendy: handing.tendy, move: handing.move, drop }
    const forwarded = await link.request(options.ids.mint(), { kind: "tend" }, FAR_HOME_BACK, input as unknown as Json, signal).catch(() => null)
    if (forwarded === null) return { kind: "silent" }
    if (forwarded.kind === "fault" && (link.state().kind !== "connected" || forwarded.fault.reason === startingWords(FAR_HOME_BACK))) return { kind: "silent" }
    if (forwarded.kind === "fault" && forwarded.fault.reason.startsWith(`${unservedWords(FAR_HOME_BACK)}:`)) return { kind: "said", said: "never" }
    if (forwarded.kind === "fault") return { kind: "failed", why: forwarded.fault.reason }
    const read = decodeWith(calledCodec, forwarded.value)
    return read.kind === "decoded" ? { kind: "said", said: read.value } : { kind: "failed", why: `its answer does not read: ${read.why}` }
  }

  const stop = async (anyway: boolean, signal: AbortSignal): Promise<Answer> => {
    if (sending !== null) await sending
    const handing = roster.handing()
    if (handing === null) return refused("invalid", HOME_NOT_MOVING)
    const heard = await asked(handing, false, signal)
    if (heard.kind === "said" && heard.said === "taken") return settled(handing, { kind: "taken", missing: [] }, signal)
    if (heard.kind === "said") {
      await roster.homeKept()
      return doneAll({ stopped: handing.to })
    }
    if (heard.kind === "failed") return refused("invalid", stopUnreadWords(handing.to, heard.why))
    if (!anyway) return refused("unreachable", stopUnansweredWords(handing.to))
    await roster.homeKeptAnyway(handing)
    return doneAll({ kept: handing.to })
  }

  const dropStoppedAway = async (signal: AbortSignal): Promise<void> => {
    const given = roster.stoppedAway()
    if (given === null) return
    const heard = await asked(given, true, signal)
    if (heard.kind === "said") await roster.stoppedAwayDropped()
    if (heard.kind === "failed") report(`asking ${given.to} to drop the copy of Home the person kept here`, new Error(heard.why))
  }

  const callBack = async (input: Json): Promise<Json> => {
    const read = decodeWith(callBackCodec, input)
    if (read.kind === "refused") throw new Error(`what was sent does not read: ${read.why}`)
    const { tendy, move, drop } = read.value
    const said = await roster.calledBack(tendy, move, drop, () => keysOf(tendy))
    if (said === "dropped") options.asks()?.gave(tendy)
    return said
  }

  const tryAgain = async (signal: AbortSignal): Promise<void> => {
    await resend(signal).catch((error: unknown) => report("moving Home on to the machine it moves to", error))
    await dropStoppedAway(signal).catch((error: unknown) => report("dropping the copy of Home a stopped move left elsewhere", error))
  }

  const follow = async (connected: (heard: () => void, signal: AbortSignal) => void, signal: AbortSignal): Promise<void> => {
    connected(() => void tryAgain(signal), signal)
    await tryAgain(signal)
    while (!signal.aborted) {
      await sleep(options.clock, MOVE_AGAIN_MS, signal).catch(() => undefined)
      if (!signal.aborted) await tryAgain(signal)
    }
  }

  const written = async (tendy: TendyId, sentFiles: readonly SentFile[]): Promise<void> => {
    const folder = `${conversations}/${tendy}`
    for (const file of sentFiles) {
      const at = `${folder}/${file.path}`
      await files.createDirAll(at.slice(0, at.lastIndexOf("/")))
      await files.writePrivate(at, new Uint8Array(Buffer.from(file.bytes, "base64")))
    }
  }

  const climbs = (path: string): boolean => path.includes("\\") || path.split("/").some((segment) => segment === "" || segment === "." || segment === "..")

  const homes = (tendy: TendyId, part: SentPart): boolean => {
    if (part.key === HOME_PART) return true
    if (part.key.startsWith("asks/")) return isRecord(part.value) && isRecord(part.value.ask) && part.value.ask.from === tendy
    return part.key.split("/").includes(tendy) && !part.key.startsWith("roster/") && !part.key.startsWith("models/tendies/")
  }

  const partsOf = (tendy: TendyId, parts: readonly SentPart[]): ReadonlyMap<PartKey, Json> | string => {
    const kept = new Map<PartKey, Json>()
    for (const part of parts) {
      const key = parsePartKey(part.key)
      if (typeof key !== "string" || !homes(tendy, part)) return `the part ${part.key} is not one of Home's, so ${machine} took no Home`
      kept.set(key, part.value)
    }
    return kept
  }

  const taking = async (input: Json): Promise<Took> => {
    const read = decodeWith(sentCodec, input)
    if (read.kind === "refused") return { kind: "refused", why: `what was sent does not read, so ${machine} took no Home: ${read.why}` }
    const record = read.value.record
    const named = decodeWith(TendyId, isRecord(record) ? record.id : null)
    if (named.kind === "refused") return { kind: "refused", why: `what was sent names no Tendy, so ${machine} took no Home` }
    const tendy = named.value
    const climbing = read.value.files.find((file) => climbs(file.path))
    if (climbing !== undefined) return { kind: "refused", why: `the file ${climbing.path} is not one of Home's conversation, so ${machine} took no Home` }
    const parts = partsOf(tendy, read.value.parts)
    if (typeof parts === "string") return { kind: "refused", why: parts }
    const taken = await roster.takeHome(record, read.value.move, parts, () => written(tendy, read.value.files))
    if (taken.kind === "refused") return taken
    options.asks()?.took(tendy)
    const given = new Set<string>(options.secrets().map((one) => one.id))
    return { kind: "taken", missing: read.value.secrets.filter((one) => !given.has(one.id)).map((one) => one.label) }
  }

  const take = async (input: Json): Promise<Json> => (await taking(input)) as unknown as Json

  return { move, take, stop, callBack, follow }
}
