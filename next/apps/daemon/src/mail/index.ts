import {
  answer as answerCodec,
  closest,
  decodeWith,
  hand as handCodec,
  list,
  nullable,
  struct,
  TendyId,
  text,
  type Answer,
  type Decoder,
  type Hand,
  type Json,
  type Refusal,
} from "../../../../packages/protocol/src/index"
import { done, queued, refusal, refused } from "../../../../packages/tend/src/answers"
import { nameKey, type RoleBook, type RosterEntry, type TendyLookup } from "../../../../packages/tend/src/ports"
import { sleep, type MachineId, type World } from "../../../../packages/world/src/index"
import type { Link } from "../link/index"
import type { Report } from "../scope/task"
import type { Woken } from "../tendies/index"
import { parsePartKey, type Doc, type PartKey, type Writer } from "../state/index"
import type { Conversations, Delivered } from "../turns/index"

export const INLINE_BYTES = 16 * 1024

export const PREVIEW_CHARS = 600

export const COLLECT_EVERY_MS = 5_000

export const MAIL_DELIVER = "mail.deliver"

export const MAIL_COLLECT = "mail.collect"

export const OUTBOX = parsePartKey("mail/outbox") as PartKey

export type MailOptions = {
  readonly world: Pick<World, "clock" | "ids" | "files">
  readonly lookup: TendyLookup
  readonly roles: Pick<RoleBook, "roles">
  readonly conversations: Pick<Conversations, "of">
  readonly wake: (tendy: TendyId) => Promise<Woken>
  readonly links: (machine: MachineId) => Link | null
  readonly writer: Writer
  readonly under: string
  readonly machine: MachineId
  readonly home: MachineId
  readonly life: AbortSignal
  readonly report: Report
}

export type Addressed = { readonly kind: "address"; readonly tendy: TendyId } | { readonly kind: "refused"; readonly refusal: Refusal }

export type Mail = {
  address(to: string): Addressed
  send(from: Hand, to: string, body: string, key: string | null): Promise<Answer>
  deliver(by: Hand, input: Json): Promise<Answer>
  collect(by: Hand, input: Json): Promise<Answer>
  courier(signal: AbortSignal): Promise<void>
}

type Letter = { readonly to: string; readonly from: TendyId; readonly body: string; readonly key: string }

type Outbox = { readonly letters: readonly Letter[] }

type Receipt = { readonly body: string; readonly answer: Answer }

type Parked = { readonly by: Hand; readonly words: string }

type Forward = { readonly to: string; readonly from: Hand; readonly sender: string; readonly body: string; readonly key: string | null }

const letterCodec = struct<Letter>({ to: text, from: TendyId, body: text, key: text })

const outboxCodec = struct<Outbox>({ letters: list(letterCodec) })

const receiptCodec = struct<Receipt>({ body: text, answer: answerCodec })

const parkedCodec = list(struct<Parked>({ by: handCodec, words: text }))

const forwardCodec = struct<Forward>({ to: text, from: handCodec, sender: text, body: text, key: nullable(text) })

const collectCodec = struct<{ readonly done: readonly string[] }>({ done: list(text) })

const PERSON_WORDS = new Set(["person", "the person"])

const TEND: Hand = { kind: "tend" }

const encoder = new TextEncoder()

const decoder = new TextDecoder()

const asJson = (value: unknown): Json => value as Json

const hex = (key: string): string => [...encoder.encode(key)].map((byte) => byte.toString(16).padStart(2, "0")).join("")

const folderOf = (hand: Hand): string => {
  if (hand.kind === "tendy") return hand.tendy
  if (hand.kind === "machine") return `_machine-${hand.machine}`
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
  const { world, lookup, roles, conversations, wake, links, writer, under, machine, home, life, report } = options
  const { files, clock, ids } = world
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
      return { kind: "refused", refusal: refusal("invalid", `${to} is a role, not a Tendy: hand it work with a hand-off, and whoever wears it takes it`) }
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
    if (from.kind === "machine") return `the machine ${from.machine}`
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

  const outboxOf = (doc: Doc): Outbox => {
    const kept = doc.part(OUTBOX)
    if (kept === null) return { letters: [] }
    const read = decodeWith(outboxCodec, kept)
    if (read.kind === "refused") throw new Error(`the outbox does not read: ${read.why}`)
    return read.value
  }

  const handUp = async (from: TendyId, to: string, body: string, key: string | null): Promise<Answer> => {
    const letter: Letter = { to, from, body, key: key ?? ids.mint() }
    try {
      await writer.commit((doc) => new Map([[OUTBOX, asJson({ letters: [...outboxOf(doc).letters, letter] })]]))
    } catch (error) {
      return refused("unreachable", `this machine's state document did not keep the mail, so it was not sent: ${String(error)}`)
    }
    return queued(`Home (${home}) to collect it for ${to}`, "delivery")
  }

  const hostedHere = (from: Hand): TendyId | null => {
    if (from.kind !== "tendy") return null
    return lookup.get(from.tendy)?.machine === machine ? from.tendy : null
  }

  const forward = async (link: Link, from: Hand, entry: RosterEntry, body: string, key: string | null): Promise<Answer> => {
    const input: Forward = { to: entry.id, from, sender: senderName(from), body, key }
    const forwarded = await link.request(from, MAIL_DELIVER, asJson(input), null)
    if (forwarded.kind === "fault") return refused("unreachable", `${entry.machine} did not take the mail for ${entry.id}: ${forwarded.fault.reason}`)
    const read = decodeWith(answerCodec, forwarded.value)
    return read.kind === "decoded" ? read.value : refused("invalid", `${entry.machine} answered something that is not an answer: ${read.why}`)
  }

  const route = async (from: Hand, to: string, body: string, key: string | null): Promise<Answer> => {
    const resolved = resolve(to)
    const away = machine !== home ? hostedHere(from) : null
    if (resolved.kind === "refused") {
      if (away !== null && resolved.refusal.kind.kind === "unknown") return handUp(away, to, body, key)
      return resolved
    }
    const { entry } = resolved
    if (entry.machine === machine) return here(from, senderName(from), entry.id, body)
    const link = links(entry.machine)
    if (link !== null) return forward(link, from, entry, body, key)
    if (away !== null) return handUp(away, to, body, key)
    return refused("unreachable", `${entry.id} lives on ${entry.machine}, which this machine has no link to`)
  }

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

  const send = (from: Hand, to: string, body: string, key: string | null): Promise<Answer> => {
    if (from.kind === "person") return Promise.resolve(refused("invalid", "the person's words go to a Tendy as their own prompt, never as mail"))
    if (key === null) return route(from, to, body, null)
    return keyed(from, to, body, key, () => route(from, to, body, key))
  }

  const fromHome = (by: Hand): boolean => by.kind === "machine" && by.machine === home && machine !== home

  const deliver = async (by: Hand, input: Json): Promise<Answer> => {
    if (!fromHome(by)) return refused("denied", `only Home (${home}) forwards mail to this machine`)
    const read = decodeWith(forwardCodec, input)
    if (read.kind === "refused") return refused("invalid", `that is not mail: ${read.why}`)
    const { to, from, sender, body, key } = read.value
    const entry = lookup.find(to)
    if (entry === null || entry.machine !== machine) return refused("unreachable", `${to} is not hosted on ${machine}`)
    const arrive = (): Promise<Answer> => here(from, sender, entry.id, body)
    return key === null ? arrive() : keyed(from, to, body, key, arrive)
  }

  const collect = async (by: Hand, input: Json): Promise<Answer> => {
    if (!fromHome(by)) return refused("denied", `only Home (${home}) collects this machine's mail`)
    const read = decodeWith(collectCodec, input)
    if (read.kind === "refused") return refused("invalid", `that is not a collection: ${read.why}`)
    const dropped = new Set(read.value.done)
    try {
      const doc = await writer.commit((now) => {
        const letters = outboxOf(now).letters.filter((letter) => !dropped.has(letter.key))
        return new Map([[OUTBOX, letters.length === 0 ? null : asJson({ letters })]])
      })
      return done("letters", asJson(outboxOf(doc).letters))
    } catch (error) {
      return refused("unreachable", `this machine's outbox could not be read: ${String(error)}`)
    }
  }

  const handedUp = async (from: MachineId, letter: Letter): Promise<void> => {
    const sender = lookup.get(letter.from)
    if (sender === null || sender.machine !== from) {
      report(`${from} handed up mail from ${letter.from}, a Tendy it does not host`, letter.key)
      return
    }
    const answer = await send({ kind: "tendy", tendy: sender.id }, letter.to, letter.body, letter.key)
    if (answer.kind !== "refused") return
    const told = await send(TEND, sender.id, undelivered(letter.to, answer.refusal.why), `undelivered-${letter.key}`)
    if (told.kind === "refused") report(`${sender.id} could not hear that its mail was not delivered`, told.refusal.why)
  }

  const collectFrom = async (from: MachineId, link: Link, delivered: readonly string[], signal: AbortSignal): Promise<readonly string[]> => {
    const forwarded = await link.request(TEND, MAIL_COLLECT, asJson({ done: delivered }), signal)
    if (forwarded.kind === "fault") throw new Error(forwarded.fault.reason)
    const read = decodeWith(answerCodec, forwarded.value)
    if (read.kind === "refused") throw new Error(read.why)
    if (read.value.kind !== "done") throw new Error(JSON.stringify(read.value))
    const letters = decodeWith(list(letterCodec), read.value.done["letters"] ?? null)
    if (letters.kind === "refused") throw new Error(letters.why)
    for (const letter of letters.value) await handedUp(from, letter)
    return letters.value.map((letter) => letter.key)
  }

  const courier = async (signal: AbortSignal): Promise<void> => {
    if (machine !== home) return
    const delivered = new Map<MachineId, readonly string[]>()
    while (!signal.aborted) {
      const slept = await sleep(clock, COLLECT_EVERY_MS, signal).then(() => true, () => false)
      const away = slept ? [...new Set(lookup.now().entries.map((entry) => entry.machine))].filter((each) => each !== machine) : []
      for (const each of away) {
        const link = links(each)
        if (link !== null && link.state().kind === "connected") {
          await collectFrom(each, link, delivered.get(each) ?? [], signal).then(
            (keys) => { delivered.set(each, keys) },
            (error: unknown) => report(`Home could not collect the mail of ${each}`, error),
          )
        }
      }
    }
  }

  return { address, send, deliver, collect, courier }
}
