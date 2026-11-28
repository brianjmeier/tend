import type { Json, Tend, World } from "tend"

import { client, type Client } from "../github/client"
import { fresh, isMissing, type PrRef, type Refused } from "./reads"
import { change, readRecord, type Progress } from "./record"
import { blank, commentPath, commentsPath, invalid, postedOf, sentOnce, wrote, wroteRefusal, type Posted, type Wrote } from "./send"

export const VOICE = "Tend"
export const LEAVES = { underway: "🌱", done: "🌿" } as const
export const SIGN_OFFS: readonly string[] = ["༄🍃", "༄🍂🍃", "🍃༄🍂", "༄˖°🍂", "༄🍃🍂"]
export const LOADING_PHRASES: readonly string[] = [
  "turning over the diff",
  "following the threads",
  "listening to the tests",
  "tracing the roots",
  "reading between the lines",
  "walking the paths",
  "sifting through the changes",
  "watching the checks settle",
  "raking through the commits",
  "looking under the leaves",
  "following the grain",
  "turning the soil",
]
export const CLOSING_VERBS: readonly string[] = ["drift", "wander", "float", "blow", "rustle", "flutter", "tumble", "sway", "scatter", "whirl", "twirl", "glide", "spin", "sail"]

const STOOD = "this line is your standing too, so do not set it again"

export const LINE_CAP = 200
export const LINES_KEPT = 40

const pick = (from: readonly string[], at: number): string => from[at % from.length] ?? ""

export const capped = (words: string): string => {
  const flat = words.replace(/\s+/g, " ").trim().replace(/</g, "&lt;")
  const chars = [...flat]
  return chars.length <= LINE_CAP ? flat : `${chars.slice(0, LINE_CAP - 1).join("").trimEnd()}…`
}

export const phraseOf = (seed: number, edit: number): string => pick(LOADING_PHRASES, seed + edit)

export const goodbyeOf = (seed: number): string => `Bye for now, I'll ${pick(CLOSING_VERBS, seed)} away ${pick(SIGN_OFFS, seed)}`

const sentence = (words: string): string => words.replace(/[.\s]+$/, "")

export const bodyOf = (seed: number, edit: number, lines: readonly string[], ended: string | null): string => {
  const header = ended === null ? `${LEAVES.underway} ${VOICE} is ${phraseOf(seed, edit)}` : `${LEAVES.done} ${VOICE} finished: ${sentence(capped(ended))}.`
  const shown = lines.length === 0 ? [] : [lines.join("\n")]
  const goodbye = ended === null ? [] : [goodbyeOf(seed)]
  return [header, ...shown, ...goodbye].join("\n\n")
}

export const drawSeed = (world: Pick<World, "random">): number => {
  const bytes = new Uint8Array(4)
  world.random.fill(bytes)
  return new DataView(bytes.buffer).getUint32(0)
}

export const handOf = (caller: Tend["caller"]): string => (caller.who.kind === "tendy" ? `tendy:${caller.who.tendy}` : caller.who.kind)

type Shown = ({ readonly kind: "shown" } & Posted) | Refused

const shown = (value: Json, ref: PrRef): Shown => {
  const posted = postedOf(value)
  return posted === null ? { kind: "refused", refusing: "unreachable", why: `GitHub's answer for the progress comment on ${ref.owner}/${ref.repo}#${ref.number} named no comment id, so it cannot be kept` } : { kind: "shown", ...posted }
}

const show = async (tend: Tend, github: Client, ref: PrRef, standing: Progress | null, body: string): Promise<Shown> => {
  if (standing !== null) {
    const edited = await sentOnce(tend, github, (within) => within.rest("PATCH", commentPath(ref, standing.comment), { body }))
    if (edited.kind === "read") return shown(edited.value, ref)
    if (!isMissing(edited.fault)) return wroteRefusal(edited.fault, ref, "the progress comment's edit")
  }
  if (standing === null) {
    const found = await fresh(github, ref)
    if (found.kind !== "found") return found
  }
  const posted = await sentOnce(tend, github, (within) => within.rest("POST", commentsPath(ref), { body }))
  return posted.kind === "read" ? shown(posted.value, ref) : wroteRefusal(posted.fault, ref, "the progress comment")
}

export const progress = async (tend: Tend, ref: PrRef, line: string, ended: string | null): Promise<Wrote> => {
  if (blank(line)) return invalid("pr.progress needs a line saying where the work stands")
  if (ended !== null && blank(ended)) return invalid("ended must say how the work ended")
  const by = handOf(tend.caller)
  const kept = await readRecord(tend, ref)
  if (kept.kind === "refused") return kept
  const standing = kept.record.progress.find((one) => one.by === by) ?? null
  const seed = standing?.seed ?? drawSeed(tend.world)
  const edits = standing?.edits ?? 0
  const lines = [...(standing?.lines ?? []), capped(line)].slice(-LINES_KEPT)
  const comment = await show(tend, client(tend), ref, standing, bodyOf(seed, edits, lines, ended))
  if (comment.kind === "refused") return comment
  const changed = await change(tend, ref, (record) => {
    const others = record.progress.filter((one) => one.by !== by)
    const next = ended === null ? [...others, { by, comment: comment.id, seed, edits: edits + 1, lines }] : others
    return { record: { ...record, progress: next }, value: null }
  })
  if (changed.kind === "refused") return changed
  const stood = await tend.stand(line)
  return wrote({ comment: comment.url, ended: ended !== null, standing: stood.kind === "refused" ? stood.refusal.why : STOOD })
}

export type Standing = { readonly kind: "standing"; readonly by: string; readonly progress: Progress | null } | Refused

export const standingOf = async (tend: Tend, ref: PrRef): Promise<Standing> => {
  const by = handOf(tend.caller)
  const kept = await readRecord(tend, ref)
  if (kept.kind === "refused") return kept
  return { kind: "standing", by, progress: kept.record.progress.find((one) => one.by === by) ?? null }
}

export const retire = async (tend: Tend, github: Client, ref: PrRef, by: string, standing: Progress | null): Promise<string> => {
  if (standing === null) return "none"
  const removed = await sentOnce(tend, github, (within) => within.rest("DELETE", commentPath(ref, standing.comment), null))
  if (removed.kind === "fault" && !isMissing(removed.fault)) return `kept: ${wroteRefusal(removed.fault, ref, "deleting the progress comment").why}`
  const changed = await change(tend, ref, (record) => ({ record: { ...record, progress: record.progress.filter((one) => !(one.by === by && one.comment === standing.comment)) }, value: null }))
  return changed.kind === "refused" ? `deleted, but not forgotten: ${changed.why}` : "deleted"
}
