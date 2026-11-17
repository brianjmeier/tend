import { decodeWith, json, struct, text, type Json } from "../../../../packages/protocol/src/index"
import type { Files, MachineId } from "../../../../packages/world/src/index"
import type { Answer } from "../link/index"
import type { Report } from "../scope/task"

export const REMEMBERED = 256

export type Applied = {
  once(from: MachineId, id: string, signal: AbortSignal, run: () => Promise<Answer>): Promise<Answer>
}

export type AppliedOptions = { readonly files: Files; readonly under: string; readonly report: Report }

type Remembered = { readonly id: string; readonly answer: Json }

const remembered = struct<Remembered>({ id: text, answer: json })

type Held = { readonly seq: number; readonly answer: Json }

type Sender = { readonly answers: Map<string, Held>; next: number }

const SEQ_FILE = /^(\d+)\.json$/

const encoder = new TextEncoder()

const decoder = new TextDecoder()

const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1)

export const appliedOn = (options: AppliedOptions): Applied => {
  const { files, under, report } = options
  const senders = new Map<string, Sender>()
  const runs = new Map<string, Promise<void>>()

  const pathOf = (from: string, seq: number): string => `${under}/${from}/${seq}.json`

  const senderOf = (from: string): Sender => {
    const found = senders.get(from)
    if (found !== undefined) return found
    const fresh: Sender = { answers: new Map(), next: 0 }
    senders.set(from, fresh)
    return fresh
  }

  const readOne = async (path: string): Promise<Remembered | null> => {
    const read = decodeWith(remembered, JSON.parse(decoder.decode(await files.read(path))))
    if (read.kind === "decoded") return read.value
    report(`what was applied, kept at ${path}, does not read, so it is not remembered`, new Error(read.why))
    return null
  }

  const loadSender = async (folder: string): Promise<void> => {
    const from = nameOf(folder)
    const numbered = (await files.list(folder)).flatMap((path) => {
      const found = SEQ_FILE.exec(nameOf(path))
      return found === null ? [] : [{ path, seq: Number(found[1]) }]
    })
    const sender = senderOf(from)
    for (const { path, seq } of numbered.sort((a, b) => a.seq - b.seq)) {
      const one = await readOne(path)
      if (one !== null) sender.answers.set(one.id, { seq, answer: one.answer })
      sender.next = Math.max(sender.next, seq + 1)
    }
  }

  const loaded = (async (): Promise<void> => {
    if ((await files.kind(under)).kind === "missing") return
    for (const folder of await files.list(under)) await loadSender(folder)
  })().catch((error: unknown) => report(`what was applied for other machines, kept under ${under}, could not be read, so none of it is remembered`, error))

  const remember = async (from: MachineId, id: string, answer: Json): Promise<void> => {
    const sender = senderOf(from)
    const seq = sender.next
    sender.next += 1
    sender.answers.set(id, { seq, answer })
    const dropped = [...sender.answers].slice(0, Math.max(0, sender.answers.size - REMEMBERED))
    dropped.forEach(([old]) => sender.answers.delete(old))
    try {
      await files.writeAtomic(pathOf(from, seq), encoder.encode(JSON.stringify({ id, answer })))
      await Promise.all(dropped.map(([, held]) => files.remove(pathOf(from, held.seq))))
    } catch (error) {
      report(`${id} from ${from} was applied, and this daemon could not keep that it was, so a restart would apply it again`, error)
    }
  }

  const ran = async (from: MachineId, id: string, signal: AbortSignal, run: () => Promise<Answer>): Promise<Answer> => {
    const key = `${from}/${id}`
    const settled = Promise.withResolvers<void>()
    runs.set(key, settled.promise)
    try {
      const answer = await run()
      if (answer.kind === "answered" && !signal.aborted) await remember(from, id, answer.value)
      return answer
    } finally {
      runs.delete(key)
      settled.resolve()
    }
  }

  const once = async (from: MachineId, id: string, signal: AbortSignal, run: () => Promise<Answer>): Promise<Answer> => {
    await loaded
    const known = senders.get(from)?.answers.get(id)
    if (known !== undefined) return { kind: "answered", value: known.answer }
    const running = runs.get(`${from}/${id}`)
    if (running === undefined) return ran(from, id, signal, run)
    await running
    return once(from, id, signal, run)
  }

  return { once }
}
