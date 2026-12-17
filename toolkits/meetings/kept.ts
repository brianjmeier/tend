import { decodedOr, flag, list, nullable, struct, text, union, whole, words, type Json, type Tend } from "tend"

import type { Said, Transcript } from "./fireflies"

export const SECTION_SENTENCES = 30

export const WINDOW_MS = 7 * 24 * 60 * 60_000

export type Kind = "research" | "ticket" | "plan-change" | "fyi"

export const KINDS: readonly Kind[] = ["research", "ticket", "plan-change", "fyi"]

export type To = { readonly kind: "garden"; readonly garden: string } | { readonly kind: "unsure"; readonly gardens: readonly string[] } | { readonly kind: "new" } | { readonly kind: "none" }

export type Verdict = { readonly section: number; readonly to: To; readonly kind: Kind; readonly reason: string }

export type Claim = { readonly by: string; readonly at: number }

export type Route =
  | { readonly kind: "noted" }
  | { readonly kind: "send"; readonly garden: string; readonly claim: Claim | null }
  | { readonly kind: "sent"; readonly garden: string }
  | { readonly kind: "ask"; readonly claim: Claim | null }
  | { readonly kind: "asked"; readonly ask: string }
  | { readonly kind: "started"; readonly tendy: string }
  | { readonly kind: "dropped" }

export type Placed = { readonly verdict: Verdict; readonly route: Route }

export type Offered = { readonly id: string; readonly name: string }

export type Stage = { readonly kind: "unready"; readonly why: string; readonly at: number } | { readonly kind: "reading" } | { readonly kind: "sorted"; readonly offered: readonly Offered[]; readonly placed: readonly Placed[] }

export type Section = { readonly n: number; readonly words: string }

export type Meeting = {
  readonly id: string
  readonly garden: string
  readonly title: string
  readonly date: number
  readonly attendees: readonly string[]
  readonly overview: string
  readonly actions: string
  readonly link: string | null
  readonly sections: readonly Section[]
  readonly stage: Stage
}

export const toCodec = union<To>({ garden: { garden: text }, unsure: { gardens: list(text) }, new: {}, none: {} })

export const verdictCodec = struct<Verdict>({ section: whole, to: toCodec, kind: words(KINDS), reason: text })

const claim = nullable(struct<Claim>({ by: text, at: whole }))

const route = union<Route>({ noted: {}, send: { garden: text, claim }, sent: { garden: text }, ask: { claim }, asked: { ask: text }, started: { tendy: text }, dropped: {} })

export const offeredCodec = struct<Offered>({ id: text, name: text })

const stage = union<Stage>({ unready: { why: text, at: whole }, reading: {}, sorted: { offered: list(offeredCodec), placed: list(struct<Placed>({ verdict: verdictCodec, route })) } })

const meeting = struct<Meeting>({ id: text, garden: text, title: text, date: whole, attendees: list(text), overview: text, actions: text, link: nullable(text), sections: list(struct<Section>({ n: whole, words: text })), stage })

const MEETING = "meeting/"

const keyOf = (garden: string, id: string): string => `${MEETING}${garden}/${id}`

const meetingIn = (raw: Json | null): Meeting | null => decodedOr(meeting, raw, null)

export const meetingOf = async (tend: Tend, garden: string, id: string): Promise<Meeting | null> => meetingIn(await tend.store.get(keyOf(garden, id)))

export const meetingsIn = async (tend: Tend, garden: string): Promise<readonly Meeting[]> => {
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(keyOf(garden, "")))
  const read = await Promise.all(keys.map(async (key) => meetingIn(await tend.store.get(key))))
  return read.flatMap((one) => (one === null ? [] : [one])).sort((left, right) => right.date - left.date)
}

export type Changed = "changed" | "unchanged" | "unkept"

export const changed = async (tend: Tend, garden: string, id: string, change: (now: Meeting | null) => Meeting | null | "same"): Promise<Changed> => {
  const won = { now: false }
  const written = await tend.store.update(keyOf(garden, id), (raw) => {
    const next = change(meetingIn(raw))
    if (next === "same") return raw
    won.now = true
    return next as unknown as Json
  })
  if (written.kind !== "written") return "unkept"
  return won.now ? "changed" : "unchanged"
}

export const withPlaced = (now: Meeting, move: (one: Placed) => Placed): Meeting => (now.stage.kind === "sorted" ? { ...now, stage: { ...now.stage, placed: now.stage.placed.map(move) } } : now)

export const placedIn = (one: Meeting): readonly Placed[] => (one.stage.kind === "sorted" ? one.stage.placed : [])

const lineOf = (said: Said): string => `${said.speaker}: ${said.words}`

export const sectionsOf = (said: readonly Said[]): readonly Section[] =>
  Array.from({ length: Math.ceil(said.length / SECTION_SENTENCES) }, (_, at) => ({ n: at + 1, words: said.slice(at * SECTION_SENTENCES, (at + 1) * SECTION_SENTENCES).map(lineOf).join("\n") }))

export const NOT_READY = "Fireflies has no transcript for it yet, so it is read again each hour until one comes"

export const meetingFrom = (garden: string, transcript: Transcript, at: number): Meeting => {
  const sections = sectionsOf(transcript.said)
  return { id: transcript.id, garden, title: transcript.title, date: transcript.date, attendees: transcript.attendees, overview: transcript.overview, actions: transcript.actions, link: transcript.link, sections, stage: sections.length === 0 ? { kind: "unready", why: NOT_READY, at } : { kind: "reading" } }
}

export type Look = { readonly mark: number | null; readonly why: string | null; readonly cut: boolean }

const lookCodec = struct<Look>({ mark: nullable(whole), why: nullable(text), cut: flag })

const UNLOOKED: Look = { mark: null, why: null, cut: false }

const LOOK = "look/"

const lookKey = (garden: string): string => `${LOOK}${garden}`

export const lookOf = async (tend: Tend, garden: string): Promise<Look> => decodedOr(lookCodec, await tend.store.get(lookKey(garden)), UNLOOKED)

export const looked = async (tend: Tend, garden: string, change: (now: Look) => Look): Promise<boolean> => {
  const written = await tend.store.update(lookKey(garden), (raw) => {
    const now = decodedOr(lookCodec, raw, UNLOOKED)
    const next = change(now)
    return next.mark === now.mark && next.why === now.why && next.cut === now.cut ? raw : (next as unknown as Json)
  })
  return written.kind === "written"
}

export const forgotten = async (tend: Tend, garden: string): Promise<void> => {
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(keyOf(garden, "")) || key === lookKey(garden))
  for (const key of keys) await tend.store.remove(key)
}
