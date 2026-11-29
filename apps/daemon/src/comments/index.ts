import {
  closest,
  decodeWith,
  letterRefusal,
  letterWords,
  othersThreadWords,
  list,
  replyRefusal,
  replyWords,
  struct,
  text,
  thread as threadCodec,
  threadAboutOf,
  ThreadId,
  titleOf,
  RegionId,
  type AskId,
  type AskKept,
  type Answer,
  type CardNaming,
  type Decoder,
  type Hand,
  type HeldPage,
  type Json,
  type Letter,
  type MailAbout,
  type CommentAbout,
  type PageId,
  type TendyId,
  type Thread,
  type Titled,
} from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import { wordsOf } from "../../../../packages/tend/src/tend"
import type { DrawnPage } from "../../../../packages/view/src/index"
import { nowAt, stampOf, type World } from "../../../../packages/world/src/index"
import type { Place } from "../boards/index"
import { partKey } from "../runtime/stores"
import type { Report } from "../scope/task"
import type { Doc, PartKey, Writer } from "../state/index"

export const PART_BYTES = 256 * 1024

export type CommentsOptions = {
  readonly world: Pick<World, "clock" | "ids">
  readonly writer: Writer
  readonly place: (tendy: TendyId) => Place
  readonly pages: () => readonly DrawnPage[]
  readonly regionName: (tendy: TendyId, page: PageId) => string
  readonly regions: (tendy: TendyId) => readonly Titled[]
  readonly asked: (ask: AskId) => AskKept | null
  readonly mail: (from: Hand, to: TendyId, body: string, key: string, about: MailAbout) => Promise<Answer>
  readonly touched: () => void
  readonly report: Report
}

export type Comments = {
  deliver(by: Hand, letter: Letter, key: string): Promise<Answer>
  reply(by: Hand, thread: ThreadId, body: string): Promise<Answer>
  resolve(by: Hand, thread: ThreadId, resolved: boolean): Promise<Answer>
  threads(tendy: TendyId): readonly Thread[]
  shown(): readonly Thread[]
  belongsTo(thread: ThreadId): TendyId | null
}

type Send = { readonly key: string; readonly threads: readonly ThreadId[] }

type Part = { readonly threads: readonly Thread[]; readonly sends: readonly Send[] }

type Held = { readonly kind: "kept"; readonly part: Part } | { readonly kind: "unread" }

type Found = { readonly kind: "found"; readonly tendy: TendyId; readonly name: string; readonly thread: Thread } | { readonly kind: "refused"; readonly answer: Answer }

const partCodec: Decoder<Part> = struct<Part>({ threads: list(threadCodec), sends: list(struct<Send>({ key: text, threads: list(ThreadId) })) })

const EMPTY: Part = { threads: [], sends: [] }

const PREFIX = "comments"

const TEND: Hand = { kind: "tend" }

const PERSONS_OWN = refused("denied", "a comment is the person's: a Tendy answers one with board.reply")

export const commentsKey = (tendy: TendyId): PartKey => partKey([PREFIX, tendy])

const bytesOf = (part: Part): number => new TextEncoder().encode(JSON.stringify(part)).length

const unreadWords = (name: string): string => `${name}'s comment threads are kept in a shape this version cannot read, so they are left as they are`

const heldAt = (doc: Doc, tendy: TendyId): Held => {
  const part = doc.part(commentsKey(tendy))
  if (part === null) return { kind: "kept", part: EMPTY }
  const read = decodeWith(partCodec, part)
  return read.kind === "decoded" ? { kind: "kept", part: read.value } : { kind: "unread" }
}

const tendiesKept = (doc: Doc): readonly TendyId[] =>
  doc
    .keys()
    .filter((key) => key.startsWith(`${PREFIX}/`))
    .map((key) => key.slice(PREFIX.length + 1) as TendyId)

const heldPages = (pages: readonly DrawnPage[], tendy: TendyId): readonly HeldPage[] => pages.filter((one) => one.tendy === tendy).map((one) => ({ page: one.page, kind: one.format }))

export const comments = ({ world, writer, place, pages, regionName, regions, asked, mail, touched, report }: CommentsOptions): Comments => {
  const reported = new Set<TendyId>()

  const namingOf = (tendy: TendyId, titled: readonly Titled[]): CardNaming => ({ page: (page) => regionName(tendy, page), region: (region) => titleOf(titled, region), ask: asked })

  const unread = (tendy: TendyId, name: string): string => {
    const words = unreadWords(name)
    if (!reported.has(tendy)) {
      reported.add(tendy)
      report(words, new Error(`${commentsKey(tendy)} does not read as a Tendy's comment threads`))
    }
    return words
  }

  const nameOf = (tendy: TendyId): string => {
    const placed = place(tendy)
    return placed.kind === "unknown" ? tendy : placed.name
  }

  const keptOf = (doc: Doc, tendy: TendyId): readonly Thread[] => {
    const held = heldAt(doc, tendy)
    if (held.kind === "kept") return held.part.threads
    unread(tendy, nameOf(tendy))
    return []
  }

  const sizeRefusal = (name: string, part: Part): Answer | null => {
    const size = bytesOf(part)
    return size > PART_BYTES ? refused("invalid", `${name}'s comment threads would keep ${size} bytes, and a Tendy keeps at most ${PART_BYTES} (256 KiB) of them: say it in fewer words`) : null
  }

  const write = async (tendy: TendyId, change: (doc: Doc) => Part | Answer): Promise<Part | Answer> => {
    const outcome: { made: Part | Answer; wrote: boolean } = { made: refused("unreachable", "the comment threads were not written"), wrote: false }
    await writer.commit((doc) => {
      const made = change(doc)
      outcome.made = made
      if ("kind" in made) return new Map()
      outcome.wrote = true
      return new Map([[commentsKey(tendy), made as unknown as Json]])
    })
    if (outcome.wrote) touched()
    return outcome.made
  }

  const isPart = (made: Part | Answer): made is Part => !("kind" in made)

  const deliver = async (by: Hand, letter: Letter, key: string): Promise<Answer> => {
    if (by.kind !== "person") return PERSONS_OWN
    const to = letter.to
    const placed = place(to)
    if (placed.kind === "unknown") return refused({ kind: "unknown", closest: [] }, `no Tendy ${to} is kept here, so no comment reaches it`)
    if (placed.kind === "ended") return refused("gone", `${placed.name} has ended, so no comment reaches it`)
    const name = placed.name
    const titled = regions(to)
    const asks = letter.comments.flatMap((one) => (one.about.kind === "ask" && asked(one.about.ask)?.from === to ? [one.about.ask] : []))
    const shown = { pages: heldPages(pages(), to), regions: titled.map((one) => RegionId.spelled(one.id)), asks }
    const made = await write(to, (doc) => {
      const held = heldAt(doc, to)
      if (held.kind === "unread") return refused("invalid", unread(to, name))
      const part = held.part
      if (part.sends.some((one) => one.key === key)) return part
      const wrong = letterRefusal(letter, shown, name, part.threads.length)
      if (wrong !== null) return refused("invalid", wrong)
      const from = Math.max(world.clock.now(), ...part.threads.map((one) => Date.parse(one.at) + 1))
      const minted = letter.comments.map((one, after): Thread => ({ id: ThreadId.spelled(`th-${world.ids.mint()}`), tendy: to, about: one.about, body: one.body, at: stampOf(from + after), replies: [], resolved: null }))
      const next: Part = { threads: [...part.threads, ...minted], sends: [...part.sends, { key, threads: minted.map((one) => one.id) }] }
      return sizeRefusal(name, next) ?? next
    })
    if (!isPart(made)) return made
    const send = made.sends.find((one) => one.key === key)!
    const sent = made.threads.filter((one) => send.threads.includes(one.id))
    const mailed = await mail(TEND, to, letterWords(sent, namingOf(to, titled)), `comments-${to}-${key}`, { kind: "comments", threads: sent.map(threadAboutOf) }).catch((error: unknown): Answer => {
      report(`the comments to ${name} were kept and not handed to mail`, error)
      return refused("unreachable", `the comments were kept, and the letter to ${name} was not handed to mail: ${wordsOf(error)}; send them again and they go once`)
    })
    return mailed.kind === "refused" ? mailed : done("sent", sent.length)
  }

  const allKept = (): readonly Thread[] => {
    const doc = writer.doc()
    return tendiesKept(doc).flatMap((tendy) => keptOf(doc, tendy))
  }

  const found = (by: Hand, id: ThreadId): Found => {
    const kept = allKept()
    const thread = kept.find((one) => one.id === id)
    if (thread === undefined) return { kind: "refused", answer: refused({ kind: "unknown", closest: closest(id, kept.map((one) => one.id)) }, `no comment thread ${id} is kept`) }
    const tendy = thread.tendy
    const placed = place(tendy)
    const name = nameOf(tendy)
    const own = by.kind === "person" || (by.kind === "tendy" && by.tendy === tendy)
    if (!own) return { kind: "refused", answer: refused("denied", othersThreadWords(thread, name)) }
    if (placed.kind === "ended" || placed.kind === "unknown") return { kind: "refused", answer: refused("gone", `${name} has ended, so its threads are closed to replies and resolves`) }
    return { kind: "found", tendy, name, thread }
  }

  const isThread = (made: Thread | Answer): made is Thread => "id" in made

  const changed = async (seen: Extract<Found, { readonly kind: "found" }>, change: (thread: Thread) => Thread | Answer): Promise<Thread | Answer> => {
    const result: { thread: Thread | Answer } = { thread: seen.thread }
    const made = await write(seen.tendy, (doc) => {
      const held = heldAt(doc, seen.tendy)
      if (held.kind === "unread") return refused("invalid", unread(seen.tendy, seen.name))
      const now = held.part.threads.find((one) => one.id === seen.thread.id) ?? seen.thread
      const next = change(now)
      result.thread = next
      if (!isThread(next)) return next
      const part: Part = { ...held.part, threads: held.part.threads.map((one) => (one.id === now.id ? next : one)) }
      return sizeRefusal(seen.name, part) ?? part
    })
    return isPart(made) ? result.thread : made
  }

  const reply = async (by: Hand, id: ThreadId, body: string): Promise<Answer> => {
    const seen = found(by, id)
    if (seen.kind === "refused") return seen.answer
    const made = await changed(seen, (thread) => {
      const last = thread.replies.at(-1)
      if (by.kind === "person" && last !== undefined && last.from.kind === "person" && last.body === body) return thread
      const wrong = replyRefusal(thread, body)
      return wrong === null ? { ...thread, replies: [...thread.replies, { from: by, body, at: nowAt(world.clock) }] } : refused("invalid", wrong)
    })
    if (!isThread(made)) return made
    if (by.kind !== "person") return done("replied", id)
    const mailed = await mail(TEND, seen.tendy, replyWords(made, body, namingOf(seen.tendy, regions(seen.tendy))), `comment-reply-${id}-${made.replies.length}`, { kind: "reply", thread: threadAboutOf(made), reply: body }).catch((error: unknown): Answer => {
      report(`the person's reply on ${id} was kept and not handed to mail`, error)
      return refused("unreachable", `the reply was kept on the page, and ${seen.name} was not told of it: ${wordsOf(error)}`)
    })
    return mailed.kind === "refused" ? mailed : done("replied", id)
  }

  const resolve = async (by: Hand, id: ThreadId, resolved: boolean): Promise<Answer> => {
    const seen = found(by, id)
    if (seen.kind === "refused") return seen.answer
    const answer = done(resolved ? "resolved" : "reopened", id)
    if ((seen.thread.resolved !== null) === resolved) return answer
    const made = await changed(seen, (thread) => ({ ...thread, resolved: resolved ? { by, at: nowAt(world.clock) } : null }))
    return isThread(made) ? answer : made
  }

  return {
    deliver,
    reply,
    resolve,
    threads: (tendy) => keptOf(writer.doc(), tendy),
    belongsTo: (id) => allKept().find((one) => one.id === id)?.tendy ?? null,
    shown: () => {
      const doc = writer.doc()
      const held = pages()
      const showing = (tendy: TendyId, about: CommentAbout): boolean => {
        if (about.kind === "page") return held.some((page) => page.tendy === tendy && page.page === about.page)
        if (about.kind === "region") return regions(tendy).some((one) => one.id === about.region)
        return place(tendy).kind === "here"
      }
      return tendiesKept(doc).flatMap((tendy) => keptOf(doc, tendy).filter((one) => showing(tendy, one.about)))
    },
  }
}
