import {
  answer as answerCodec,
  closest,
  decodeWith,
  hand as handCodec,
  list,
  PROCEDURES,
  struct,
  TendyId,
  text,
  type Answer,
  type At,
  type Decoder,
  type Hand,
  type Json,
  type Mailing,
  type Refusal,
} from "../../../../packages/protocol/src/index"
import { done, queued, refusal, refused } from "../../../../packages/tend/src/answers"
import { nameKey, type RoleBook, type RosterEntry, type TendyLookup } from "../../../../packages/tend/src/ports"
import type { MachineId, World } from "../../../../packages/world/src/index"
import type { Report } from "../scope/task"
import type { Woken } from "../tendies/index"
import type { Conversations, Delivered } from "../turns/index"

export const INLINE_BYTES = 16 * 1024

export const PREVIEW_CHARS = 600

export type MailOptions = {
  readonly world: Pick<World, "ids" | "files">
  readonly lookup: TendyLookup
  readonly roles: Pick<RoleBook, "roles">
  readonly conversations: Pick<Conversations, "of">
  readonly wake: (tendy: TendyId) => Promise<Woken>
  readonly asked: (by: Hand, letter: Mailing) => Promise<Answer | Waited>
  readonly under: string
  readonly machine: MachineId
  readonly life: AbortSignal
  readonly report: Report
}

export type Waited = { readonly kind: "waits"; readonly machine: MachineId }

export type Addressed = { readonly kind: "address"; readonly tendy: TendyId } | { readonly kind: "refused"; readonly refusal: Refusal }

export type Mail = {
  address(to: string): Addressed
  send(from: Hand, to: string, body: string, key: string | null): Promise<Answer>
  deliver(by: Hand, letter: Mailing): Promise<Answer>
  untold(by: Hand, letter: Json, machine: MachineId, since: At, why: Refusal): Promise<void>
}

type Receipt = { readonly body: string; readonly answer: Answer }

type Parked = { readonly by: Hand; readonly words: string }

const receiptCodec = struct<Receipt>({ body: text, answer: answerCodec })

const parkedCodec = list(struct<Parked>({ by: handCodec, words: text }))

const PERSON_WORDS = new Set(["person", "the person"])

const TEND: Hand = { kind: "tend" }

const encoder = new TextEncoder()

const decoder = new TextDecoder()

const hex = (key: string): string => [...encoder.encode(key)].map((byte) => byte.toString(16).padStart(2, "0")).join("")

const folderOf = (hand: Hand): string => {
  if (hand.kind === "tendy") return hand.tendy
  return `_${hand.kind}`
}

const heldWords = (why: Extract<Delivered, { readonly kind: "held" }>["why"]): string => {
  if (why === "stopped") return "to be continued by the person, who stopped it"
  if (why === "stopping") return "to finish stopping its turn"
  if (why === "compacting") return "to finish compacting its context"
  return "to finish moving to another program"
}

const answerOf = (to: TendyId, delivered: Delivered): Answer => {
  if (delivered.kind === "refused") return { kind: "refused", refusal: delivered.refusal }
  if (delivered.kind === "held") return queued(`${to} ${heldWords(delivered.why)}`, "tendy")
  return done("mailed", to)
}

const undelivered = (to: string, why: string): string => `Your mail to ${to} was not delivered: ${why}.`

export const mail = (options: MailOptions): Mail => {
  const { world, lookup, roles, conversations, wake, asked, under, machine, life, report } = options
  const { files, ids } = world
  const chains = new Map<string, Promise<unknown>>()
  const parked = new Set<TendyId>()

  const inTurn = <T>(on: string, work: () => Promise<T>): Promise<T> => {
    const next = (chains.get(on) ?? Promise.resolve()).then(work)
    chains.set(on, next.catch(() => undefined))
    return next
  }

  const readJson = async <T>(path: string, codec: Decoder<T>): Promise<T | null> => {
    if ((await files.kind(path)).kind === "missing") return null
    const read = decodeWith(codec, JSON.parse(decoder.decode(await files.read(path))))
    if (read.kind === "refused") throw new Error(`${path} does not read: ${read.why}`)
    return read.value
  }

  const writeJson = (path: string, value: unknown): Promise<void> => files.writeAtomic(path, encoder.encode(JSON.stringify(value)))

  const parkedAt = (tendy: TendyId): string => `${under}/${tendy}/parked.json`

  const missing = (to: string): Refusal => {
    const ambiguous = lookup.ambiguous(to)
    if (ambiguous !== null) return refusal("invalid", ambiguous)
    if (lookup.ended(to)) return refusal("gone", `${to} has ended; mail to it is not delivered`)
    return refusal({ kind: "unknown", closest: closest(to, lookup.now().entries.map((entry) => entry.id)) }, `no Tendy is called ${to}`)
  }

  const resolve = (to: string): { readonly kind: "entry"; readonly entry: RosterEntry } | { readonly kind: "refused"; readonly refusal: Refusal } => {
    if (PERSON_WORDS.has(nameKey(to))) return { kind: "refused", refusal: refusal("invalid", "the person is not mailed: raise an ask, and the person answers it") }
    const found = lookup.find(to)
    if (found !== null) return { kind: "entry", entry: found }
    if (roles.roles().some((role) => nameKey(role) === nameKey(to))) {
      return { kind: "refused", refusal: refusal("invalid", `${to} is a role, not a Tendy: mail a Tendy by its name, as tendy.peers lists them`) }
    }
    return { kind: "refused", refusal: missing(to) }
  }

  const address = (to: string): Addressed => {
    const resolved = resolve(to)
    return resolved.kind === "entry" ? { kind: "address", tendy: resolved.entry.id } : resolved
  }

  const senderName = (from: Hand): string => {
    if (from.kind === "tendy") {
      const entry = lookup.get(from.tendy)
      return entry === null ? from.tendy : `${entry.name} (${entry.id})`
    }
    return from.kind === "tend" ? "Tend" : "the person"
  }

  const wordsFor = async (to: TendyId, sender: string, body: string): Promise<string> => {
    if (encoder.encode(body).length <= INLINE_BYTES) return `Mail from ${sender}:\n\n${body}`
    const path = `${under}/${to}/mail/${ids.mint()}.txt`
    await files.writeAtomic(path, encoder.encode(body))
    const preview = [...body].slice(0, PREVIEW_CHARS).join("")
    return `Mail from ${sender}. It is long, so the whole of it is in ${path}. It begins:\n\n${preview}`
  }

  const tell = (tellings: readonly { readonly sender: TendyId; readonly words: string }[]): void => {
    tellings.forEach(({ sender, words }) => {
      void send(TEND, sender, words, null).then(
        (told) => {
          if (told.kind === "refused") report(`${sender} could not hear what became of its mail`, told.refusal.why)
        },
        (error: unknown) => report(`${sender} could not hear what became of its mail`, error),
      )
    })
  }

  const flush = async (tendy: TendyId): Promise<{ readonly sender: TendyId; readonly words: string }[]> => {
    const conversation = conversations.of(tendy)
    if (!parked.has(tendy) || conversation === null) return []
    const waiting = (await readJson(parkedAt(tendy), parkedCodec)) ?? []
    const tellings: { readonly sender: TendyId; readonly words: string }[] = []
    for (const { by, words } of waiting) {
      const delivered = await conversation.deliver({ by, words, kind: "mail" })
      if (delivered.kind === "refused" && by.kind === "tendy") tellings.push({ sender: by.tendy, words: undelivered(tendy, delivered.refusal.why) })
    }
    await files.remove(parkedAt(tendy))
    parked.delete(tendy)
    return tellings
  }

  const flushing = (tendy: TendyId): Promise<void> => inTurn(tendy, () => flush(tendy)).then(tell)

  const found = (async (): Promise<void> => {
    if ((await files.kind(under)).kind === "missing") return
    for (const folder of await files.list(under)) {
      const tendy = folder.slice(folder.lastIndexOf("/") + 1) as TendyId
      if ((await files.kind(parkedAt(tendy))).kind === "file") parked.add(tendy)
    }
  })()

  lookup.watch(() => {
    void found
      .then(() => Promise.all([...parked].filter((tendy) => conversations.of(tendy) !== null).map(flushing)))
      .catch((error: unknown) => report("parked mail was not delivered", error))
  }, life)

  const here = (by: Hand, sender: string, to: TendyId, body: string): Promise<Answer> =>
    inTurn(to, async () => {
      await found
      const words = await wordsFor(to, sender, body)
      const woken = await wake(to)
      const conversation = woken.kind === "awake" ? conversations.of(to) : null
      if (conversation === null) {
        const waiting = (await readJson(parkedAt(to), parkedCodec)) ?? []
        await writeJson(parkedAt(to), [...waiting, { by, words }])
        parked.add(to)
        return queued(`${to} to have a run on ${machine}${woken.kind === "asleep" ? `: ${woken.why}` : ""}`, "tendy")
      }
      tell(await flush(to))
      return answerOf(to, await conversation.deliver({ by, words, kind: "mail" }))
    })

  const keyed = async (from: Hand, to: string, body: string, key: string, deliver: () => Promise<Answer>): Promise<Answer> => {
    const path = `${under}/${folderOf(from)}/sent/${hex(key)}.json`
    return inTurn(path, async () => {
      const before = await readJson(path, receiptCodec)
      if (before !== null) {
        return before.body === body ? before.answer : refused("invalid", `the key ${key} was used already for other mail to ${to}`)
      }
      const answer = await deliver()
      const receipt: Receipt = { body, answer }
      await writeJson(path, receipt).catch((error: unknown) => report(`the receipt for the key ${key} was not kept`, error))
      return answer
    })
  }

  const send = async (from: Hand, to: string, body: string, key: string | null): Promise<Answer> => {
    if (from.kind === "person") return refused("invalid", "the person's words go to a Tendy as their own prompt, never as mail")
    const resolved = resolve(to)
    if (resolved.kind === "refused") return resolved
    const recipient = resolved.entry.id
    const sent = await asked(from, { to: recipient, body, key })
    return sent.kind === "waits" ? queued(`the link to ${sent.machine} to carry it to ${recipient}`, "delivery") : sent
  }

  const deliver = async (by: Hand, letter: Mailing): Promise<Answer> => {
    if (by.kind === "person") return refused("invalid", "the person's words go to a Tendy as their own prompt, never as mail")
    const { to, body, key } = letter
    const entry = lookup.get(to)
    if (entry === null) return { kind: "refused", refusal: missing(to) }
    if (entry.machine !== machine) return refused("unreachable", `${to} is not hosted on ${machine}, so mail to it is not delivered here`)
    const delivering = (): Promise<Answer> => here(by, senderName(by), entry.id, body)
    return key === null ? delivering() : keyed(by, to, body, key, delivering)
  }

  const untold = async (by: Hand, input: Json, on: MachineId, since: At, why: Refusal): Promise<void> => {
    const read = decodeWith(PROCEDURES["mail.deliver"].input, input)
    if (read.kind === "refused") {
      report(`mail kept for ${on} was refused, and it no longer reads to tell whose it was`, new Error(read.why))
      return
    }
    const { to, key } = read.value
    const words = `Your mail to ${to}, kept since ${since} because the link to ${on} gave no answer, was not delivered: ${why.why}.`
    if (by.kind !== "tendy") {
      report(`${senderName(by)}'s mail to ${to}, kept since ${since} for ${on}, was not delivered`, new Error(why.why))
      return
    }
    const told = await send(TEND, by.tendy, words, key === null ? null : `undelivered-${key}`)
    if (told.kind === "refused") report(`${by.tendy} could not hear that its mail was not delivered`, told.refusal.why)
  }

  return { address, send, deliver, untold }
}
