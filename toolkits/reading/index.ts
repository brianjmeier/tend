import { actsFor, atRest, CallName, decodedOr, decodeWith, defineToolkit, doneAll, getTendy, json, list, nullable, refused, shownKey, struct, tendyAbove, text, TOOL_DEADLINE_MS, union, valueOf, whole, words, type Answer, type Ending, type Json, type Tend, type TendyId, type WorkState } from "tend"

type Under = "caller" | "garden"

type Item = { readonly id: string; readonly words: string; readonly asks: string; readonly about: Json }

type Starting = { readonly by: string; readonly at: number; readonly once: string }

type Receiving = { readonly item: string; readonly at: number }

type Answered = { readonly id: string; readonly digest: string }

type Kept = {
  readonly parent: string
  readonly then: string
  readonly reader: string | null
  readonly starting: Starting | null
  readonly receiving: Receiving | null
  readonly waiting: readonly Item[]
  readonly answered: readonly Answered[]
  readonly told: readonly string[]
  readonly shown: string | null
}

const UNDERS: readonly Under[] = ["caller", "garden"]

export const READER_ROLE = "reader"

export const READER_BRIEF = "Read the items waiting for you with `reading.next`, and answer each with `reading.answer`."

const ANSWERED_AT_MOST = 200

const itemCodec = struct<Item>({ id: text, words: text, asks: text, about: json })

const keptCodec = struct<Kept>({
  parent: text,
  then: text,
  reader: nullable(text),
  starting: nullable(struct<Starting>({ by: text, at: whole, once: text })),
  receiving: nullable(struct<Receiving>({ item: text, at: whole })),
  waiting: list(itemCodec),
  answered: list(struct<Answered>({ id: text, digest: text })),
  told: list(text),
  shown: nullable(text),
})

const ASSIGNED = "assigned/"

const READER = "reader/"

const assignedKey = (parent: string, key: string): string => `${ASSIGNED}${parent}/${key}`

const keyIn = (stored: string, parent: string): string => stored.slice(assignedKey(parent, "").length)

const readerKey = (tendy: TendyId): string => `${READER}${tendy}`

const keptIn = (raw: Json | null): Kept | null => decodedOr(keptCodec, raw, null)

const keptAt = async (tend: Tend, stored: string): Promise<Kept | null> => keptIn(await tend.store.get(stored))

const keyOf = async (tend: Tend, tendy: TendyId): Promise<string | null> => decodedOr(text, await tend.store.get(readerKey(tendy)), null)

const EMPTY_KEY = "the key cannot be empty: it names the work to read"

export const ITEM_WORDS = "items are [{ id, words, asks, about }], each a non-empty id, the words to read, what is asked of them with the shape of the answer, and what the assigner is handed back with the answer, and no id twice"

export const thenWords = (then: string): string => `then names the tool that receives each answer as toolkit.tool, and ${then} is not one`

export const NOT_A_READER = "only the Reader reading.assign started reads with reading.next and answers with reading.answer, and you were assigned nothing to read"

export const NOTHING_SHOWN = "reading.next has shown you no item yet: read the next one with reading.next, and answer only that one"

const KEPT_NOTHING = "reading could not keep that the item was answered, so nothing changed: answer it again"

const UNKEPT_START = "reading could not keep who reads the key, so nothing started: assign it again"

export const notShownWords = (item: string, shown: string): string => `${item} is not the item reading.next last showed you, ${shown}: answer only that one, and read the next with reading.next`

export const receivingWords = (item: string): string => `your answer to ${item} is being received in a call still running: answer again once it answers`

type ReadingState =
  | { readonly kind: "reading" }
  | { readonly kind: "starting" }
  | { readonly kind: "idle" }
  | { readonly kind: "failed"; readonly why: string; readonly items: readonly string[] }
  | { readonly kind: "unstarted"; readonly why: string }

export const readingState = union<ReadingState>({ reading: {}, starting: {}, idle: {}, failed: { why: text, items: list(text) }, unstarted: { why: text } })

export const ENDED_WHY = "nothing waits for you to read any more"

export type Received = { readonly key: string; readonly item: string; readonly about: Json; readonly answer: Json }

export const THEN_INPUT = { key: "string", item: "string", about: { type: "schema", schema: {} }, answer: { type: "schema", schema: { type: "object" } } } as const

export const readerCalling = (tend: Tend): TendyId | null => (tend.caller.kind === "tendy" && String(tend.caller.role) === READER_ROLE ? tend.caller.who.tendy : null)

export const moreLetter = (count: number): string => `${count === 1 ? "One more item waits" : `${count} more items wait`} to be read. Read each with \`reading.next\`, and answer it with \`reading.answer\`.`

const failedWhy = (state: WorkState, turns: number): string | null => {
  if (state.kind === "held") return "its Reader's model refused it or reached a limit"
  if (state.kind === "stoppedByDaemon") return "its Reader was stopped"
  return atRest(state) && turns > 0 ? "its Reader ended its turn without answering what it was shown" : null
}

const alive = (tend: Tend, tendy: string | null): tendy is TendyId => tendy !== null && getTendy(tend.roster(), tendy as TendyId) !== null

const sameItem = (one: Item, other: Item): boolean => one.id === other.id && one.words === other.words && one.asks === other.asks

const answeredOf = (item: Item): Answered => ({ id: item.id, digest: shownKey(JSON.stringify([item.words, item.asks])) })

const wasAnswered = (answered: readonly Answered[], item: Item): boolean => {
  const mark = answeredOf(item)
  return answered.some((one) => one.id === mark.id && one.digest === mark.digest)
}

export const READ_CLAIM_MS = 60_000

type Asked = { readonly stored: string; readonly parent: string; readonly items: readonly Item[]; readonly then: string }

type Claimed =
  | { readonly kind: "tell"; readonly reader: TendyId; readonly kept: Kept }
  | { readonly kind: "start"; readonly kept: Kept; readonly once: string }
  | { readonly kind: "starting"; readonly waiting: number }
  | { readonly kind: "end"; readonly reader: TendyId; readonly kept: Kept }
  | { readonly kind: "nothing"; readonly kept: Kept | null }

const fresh = (asked: Asked): Kept => ({ parent: asked.parent, then: asked.then, reader: null, starting: null, receiving: null, waiting: [], answered: [], told: [], shown: null })

const claimedOf = (tend: Tend, now: Kept, asked: Asked, by: string, at: number, minted: string): Claimed => {
  const waiting = asked.items.filter((one) => !wasAnswered(now.answered, one))
  const shown = waiting.some((one) => one.id === now.shown && now.waiting.some((was) => sameItem(was, one))) ? now.shown : null
  const answered = now.answered.filter((one) => asked.items.some((item) => item.id === one.id)).slice(-ANSWERED_AT_MOST)
  const updated: Kept = { ...now, then: asked.then, waiting, answered, shown, told: now.told.filter((id) => waiting.some((one) => one.id === id)) }
  if (alive(tend, now.reader)) return asked.items.length === 0 && asked.parent === by ? { kind: "end", reader: now.reader, kept: updated } : { kind: "tell", reader: now.reader, kept: updated }
  if (asked.items.length === 0) return { kind: "nothing", kept: updated.starting === null ? null : updated }
  if (waiting.length === 0) return { kind: "nothing", kept: updated }
  const held = now.starting !== null && at - now.starting.at < READ_CLAIM_MS ? now.starting : null
  if (held !== null && held.by !== by) return { kind: "starting", waiting: waiting.length }
  const starting = held ?? { by, at, once: minted }
  return { kind: "start", once: starting.once, kept: { ...updated, parent: asked.parent, reader: null, told: [], shown: null, receiving: null, starting } }
}

const claim = async (tend: Tend, asked: Asked): Promise<Claimed | null> => {
  const by = actsFor(tend.caller)
  const at = tend.world.clock.now()
  const minted = tend.world.ids.mint()
  const seen: { claimed: Claimed | null } = { claimed: null }
  const written = await tend.store.update(asked.stored, (raw) => {
    const now = keptIn(raw)
    const claimed = claimedOf(tend, now ?? fresh(asked), asked, by, at, minted)
    seen.claimed = claimed
    if (claimed.kind === "starting") return raw
    return JSON.stringify(claimed.kept) === JSON.stringify(now) ? raw : (claimed.kept as unknown as Json)
  })
  return written.kind === "written" ? seen.claimed : null
}

const settled = async (tend: Tend, stored: string, change: (now: Kept) => Kept): Promise<boolean> => {
  const written = await tend.store.update(stored, (raw) => {
    const now = keptIn(raw)
    const next = now === null ? null : change(now)
    return next === null || next === now ? raw : (next as unknown as Json)
  })
  return written.kind === "written"
}

const orphanOf = async (tend: Tend, parent: string): Promise<TendyId | null> => {
  const readers = tend.roster().entries.filter((one) => tendyAbove(one) === parent && one.helping === null && String(one.role) === READER_ROLE)
  for (const one of readers) {
    const stored = await keyOf(tend, one.id)
    if (stored === null || (await keptAt(tend, stored))?.reader !== one.id) return one.id
  }
  return null
}

const answerOf = (reader: TendyId | null, waiting: number, state: ReadingState): Answer => doneAll({ reader, waiting, state })

const told = async (tend: Tend, stored: string, reader: TendyId, kept: Kept): Promise<Answer> => {
  const entry = getTendy(tend.roster(), reader)
  const why = entry === null ? null : failedWhy(entry.state, entry.turns)
  const state: ReadingState = why !== null && kept.told.length > 0 ? { kind: "failed", why, items: kept.told } : { kind: "reading" }
  const untold = kept.waiting.filter((one) => !kept.told.includes(one.id)).map((one) => one.id)
  if (untold.length === 0) return answerOf(reader, kept.waiting.length, state)
  const mailed = await tend.mail(reader, moreLetter(untold.length))
  if (mailed.kind === "refused") return mailed
  const marked = await settled(tend, stored, (now) => ({ ...now, told: [...now.told, ...untold.filter((id) => !now.told.includes(id))] }))
  return marked ? answerOf(reader, kept.waiting.length, state) : refused("unreachable", UNKEPT_START)
}

const startedBy = (now: Kept, once: string): boolean => now.starting !== null && now.starting.once === once

const indexed = async (tend: Tend, stored: string, reader: TendyId, once: string, told: readonly string[]): Promise<boolean> => {
  const put = await tend.store.put(readerKey(reader), stored)
  return put.kind === "written" && (await settled(tend, stored, (now) => (startedBy(now, once) ? { ...now, reader, starting: null, told: [...told] } : now)))
}

const start = async (tend: Tend, stored: string, kept: Kept, once: string): Promise<Answer> => {
  const orphan = await orphanOf(tend, kept.parent)
  if (orphan !== null) return (await indexed(tend, stored, orphan, once, [])) ? told(tend, stored, orphan, { ...kept, told: [] }) : refused("unreachable", UNKEPT_START)
  const started = await tend.start({ role: READER_ROLE, parent: kept.parent as TendyId, name: null, brief: READER_BRIEF, machine: null, route: null, works: { kind: "garden" }, once: `${stored}@${once}`, reads: { kind: "tip" }, tells: "nobody" })
  const reader = valueOf(started, "started", text)
  if (reader.kind !== "value") {
    await settled(tend, stored, (now) => (startedBy(now, once) ? { ...now, starting: null } : now))
    return answerOf(null, kept.waiting.length, { kind: "unstarted", why: started.kind === "refused" ? started.refusal.why : "the start answered no Tendy" })
  }
  const id = reader.value as TendyId
  return (await indexed(tend, stored, id, once, kept.waiting.map((one) => one.id))) ? answerOf(id, kept.waiting.length, { kind: "reading" }) : refused("unreachable", UNKEPT_START)
}

const released = async (tend: Tend, stored: string, reader: TendyId): Promise<void> => {
  await tend.store.update(stored, (raw) => {
    const now = keptIn(raw)
    if (now === null || now.reader !== reader) return raw
    const left: Kept = { ...now, reader: null, told: [], shown: null, receiving: null }
    return left.waiting.length === 0 && left.starting === null ? null : (left as unknown as Json)
  })
  await tend.store.remove(readerKey(reader))
}

const ended = async (tend: Tend, stored: string, reader: TendyId): Promise<Answer> => {
  const end = await tend.end(reader, ENDED_WHY)
  if (end.kind === "refused") return end
  await released(tend, stored, reader)
  return answerOf(null, 0, { kind: "idle" })
}

const itemsRefusal = (items: readonly Item[]): string | null => {
  const blank = items.some((one) => one.id.trim() === "" || one.words.trim() === "" || one.asks.trim() === "")
  return blank || new Set(items.map((one) => one.id)).size !== items.length ? ITEM_WORDS : null
}

const assign = async (tend: Tend, input: { readonly key: string; readonly under: string; readonly items: Json; readonly then: string }): Promise<Answer> => {
  if (input.key.trim() === "") return refused("invalid", EMPTY_KEY)
  const under = decodeWith(words<Under>(UNDERS), input.under)
  if (under.kind === "refused") return refused("invalid", `under is "caller" or "garden": ${under.why}`)
  const items = decodeWith(list(itemCodec), input.items)
  if (items.kind === "refused") return refused("invalid", `${ITEM_WORDS}: ${items.why}`)
  const wrong = itemsRefusal(items.value)
  if (wrong !== null) return refused("invalid", wrong)
  if (CallName.parse(input.then).kind === "refused") return refused("invalid", thenWords(input.then))
  const parent = under.value === "caller" ? actsFor(tend.caller) : tend.caller.garden
  const stored = assignedKey(parent, input.key)
  const claimed = await claim(tend, { stored, parent, items: items.value, then: input.then })
  if (claimed === null) return refused("unreachable", UNKEPT_START)
  if (claimed.kind === "starting") return answerOf(null, claimed.waiting, { kind: "starting" })
  if (claimed.kind === "nothing") return answerOf(null, 0, { kind: "idle" })
  if (claimed.kind === "end") return ended(tend, stored, claimed.reader)
  if (claimed.kind === "tell") return told(tend, stored, claimed.reader, claimed.kept)
  return start(tend, stored, claimed.kept, claimed.once)
}

type Mine = { readonly me: TendyId; readonly stored: string; readonly kept: Kept }

const mineOf = async (tend: Tend): Promise<Mine | null> => {
  const me = tend.caller.kind === "tendy" ? tend.caller.who.tendy : null
  const stored = me === null ? null : await keyOf(tend, me)
  const kept = stored === null ? null : await keptAt(tend, stored)
  return me === null || stored === null || kept === null || kept.reader !== me ? null : { me, stored, kept }
}

const next = async (tend: Tend): Promise<Answer> => {
  const mine = await mineOf(tend)
  if (mine === null) return refused("denied", NOT_A_READER)
  const item = mine.kept.waiting[0] ?? null
  const shown = item?.id ?? null
  if (mine.kept.shown !== shown && !(await settled(tend, mine.stored, (now) => (now.reader === mine.me ? { ...now, shown } : now)))) return refused("unreachable", "reading could not keep which item it showed you: read it again")
  return doneAll({ item: shown, words: item?.words ?? null, asks: item?.asks ?? null, waiting: mine.kept.waiting.length })
}

type Receipt = { readonly kind: "claimed"; readonly item: Item; readonly receiving: Receiving } | { readonly kind: "answer"; readonly answer: Answer }

const receiptOf = (now: Kept, me: TendyId, item: string, at: number): Receipt => {
  if (now.reader !== me) return { kind: "answer", answer: refused("denied", NOT_A_READER) }
  if (now.shown === null) return { kind: "answer", answer: refused("invalid", NOTHING_SHOWN) }
  if (now.shown !== item) return { kind: "answer", answer: refused("invalid", notShownWords(item, now.shown)) }
  const waiting = now.waiting.find((one) => one.id === item)
  if (waiting === undefined) return { kind: "answer", answer: refused("invalid", NOTHING_SHOWN) }
  if (now.receiving !== null && now.receiving.item === item && at - now.receiving.at < TOOL_DEADLINE_MS) return { kind: "answer", answer: refused("invalid", receivingWords(item)) }
  return { kind: "claimed", item: waiting, receiving: { item, at } }
}

const claimReceipt = async (tend: Tend, stored: string, me: TendyId, item: string, at: number): Promise<Receipt> => {
  const seen: { receipt: Receipt } = { receipt: { kind: "answer", answer: refused("denied", NOT_A_READER) } }
  const written = await tend.store.update(stored, (raw) => {
    const now = keptIn(raw)
    if (now === null) return raw
    seen.receipt = receiptOf(now, me, item, at)
    return seen.receipt.kind === "claimed" ? ({ ...now, receiving: seen.receipt.receiving } as unknown as Json) : raw
  })
  return written.kind === "written" ? seen.receipt : { kind: "answer", answer: refused("unreachable", KEPT_NOTHING) }
}

const mineReceiving = (now: Kept, receiving: Receiving): boolean => now.receiving !== null && now.receiving.item === receiving.item && now.receiving.at === receiving.at

const answer = async (tend: Tend, input: { readonly item: string; readonly answer: Json }): Promise<Answer> => {
  const mine = await mineOf(tend)
  if (mine === null) return refused("denied", NOT_A_READER)
  const { me, stored, kept } = mine
  const claimed = await claimReceipt(tend, stored, me, input.item, tend.world.clock.now())
  if (claimed.kind === "answer") return claimed.answer
  const { item, receiving } = claimed
  const handed: Received = { key: keyIn(stored, kept.parent), item: item.id, about: item.about, answer: input.answer }
  const received = await tend.call(kept.then, handed)
  const gone = received.kind === "refused" && received.refusal.kind.kind === "gone" ? received.refusal.why : null
  if (received.kind !== "done" && gone === null) {
    await settled(tend, stored, (now) => (mineReceiving(now, receiving) ? { ...now, receiving: null } : now))
    return received
  }
  const left: { waiting: number } = { waiting: 0 }
  const save = () =>
    settled(tend, stored, (now) => {
      const waiting = now.waiting.filter((one) => !sameItem(one, item))
      left.waiting = waiting.length
      return {
        ...now,
        waiting,
        answered: gone === null ? [...now.answered.filter((one) => one.id !== item.id), answeredOf(item)].slice(-ANSWERED_AT_MOST) : now.answered,
        told: now.told.filter((id) => id !== item.id),
        shown: now.shown === item.id ? null : now.shown,
        receiving: mineReceiving(now, receiving) ? null : now.receiving,
      }
    })
  if (!(await save()) && !(await save())) return refused("unreachable", KEPT_NOTHING)
  return gone === null ? doneAll({ kept: true, waiting: left.waiting }) : doneAll({ kept: false, gone, waiting: left.waiting })
}

const readerEnded = async (tend: Tend, ending: Ending): Promise<void> => {
  const stored = await keyOf(tend, ending.tendy)
  if (stored !== null) await released(tend, stored, ending.tendy)
  const assigned = (await tend.store.keys()).filter((one) => one.startsWith(assignedKey(ending.tendy, "")))
  for (const one of assigned) await tend.store.remove(one)
}

export default defineToolkit({
  id: "reading",
  name: "Reading",
  needs: "Carried by the Tendy that assigns words to read; a Reader starts in the reader role and answers each item to the tool its assigner named.",
  settings: [],
  secrets: [],
  tools: {
    assign: {
      says: 'Gives items to one Reader under a key. items is the whole list that waits under the key now, [{ id, words, asks, about }]: words to read, a stranger\'s, what is asked of them with the shape of the answer, and about, anything you are handed back with its answer and the Reader never sees; it replaces what waited, and items already answered with the same words are left out. Each key is yours: the first assign starts one Reader, telling nobody, under you when under is "caller", or under your garden when under is "garden"; a later one mails that Reader once with how many more wait, and one with no items ends the Reader that stands under you. then names the tool that receives each answer as { key, item, about, answer }. Its answer is { reader, waiting, state }: state is reading, starting while another call starts the Reader, idle when nothing waits and none reads, failed with why the Reader failed to answer what it was shown and items, the ids it was told, or unstarted with why no Reader could start.',
      input: {
        key: "string",
        under: { type: "string", enum: UNDERS },
        items: { type: "schema", schema: { type: "array" }, description: "[{ id, words, asks, about }]" },
        then: "string",
      },
      onlyReads: false,
      calledBy: "anyone",
      call: assign,
    },
    next: {
      says: "The next item waiting for you to read: { item, words, asks, waiting }, its id, the words to read, what is asked of them and the shape of the answer, and how many wait. item is null when nothing waits.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: (tend) => next(tend),
    },
    answer: {
      says: "Answers the item reading.next last showed you, in the shape its asks says. It goes to the tool that assigned it: an item that tool says is gone is dropped, answered as { kept: false, gone, waiting } with why, so read the next; any other refusal comes back to you with why, and the item stays yours to answer again. Its answer is { kept, waiting }.",
      input: {
        item: "string",
        answer: { type: "schema", schema: {}, description: "the answer, in the shape the item asks" },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: (tend, input) => answer(tend, input as { readonly item: string; readonly answer: Json }),
    },
  },
  listens: [],
  base: false,
  supervises: null,
  words: {},
  publishes: {},
  skills: [],
  components: {},
  results: [],
  ended: (tend, ending) => readerEnded(tend, ending),
})
