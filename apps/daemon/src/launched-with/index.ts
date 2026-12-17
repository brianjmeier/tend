import { createHash } from "node:crypto"

import { declaredIn, decodeWith, dict, struct, text, type Decoder, type ProgramTools, type RoleId, type Skill, type TendyId } from "../../../../packages/protocol/src/index"
import { toolsHeld, type Described, type Held } from "../../../../packages/tend/src/holding"
import type { Files } from "../../../../packages/world/src/index"
import { launchGuidance } from "../runs/index"
import { serially } from "../scope/serial"

export type Word = { readonly word: string; readonly says: string }

export type Guidance = {
  readonly tools: readonly { readonly call: string; readonly tool: Described }[]
  readonly words: readonly Word[]
  readonly skills: readonly Skill[]
  readonly launch: readonly string[]
}

export const guidanceHeld = (held: Held, programTools: ProgramTools, words: readonly Word[]): Guidance => ({
  tools: toolsHeld(held),
  words,
  skills: programTools === "none" ? [] : held.skills,
  launch: launchGuidance({ skills: held.skills, brief: "" }, programTools).items,
})

export type Fingerprint = { readonly [piece: string]: string }

export type Released = { readonly release: string; readonly shared: Fingerprint; readonly roles: { readonly [role: string]: Fingerprint } }

const releasedCodec: Decoder<Released> = struct<Released>({ release: text, shared: dict(text, text), roles: dict(text, dict(text, text)) })

export const releasedRead = (json: unknown): Released => {
  const read = decodeWith(releasedCodec, json)
  if (read.kind === "refused") throw new Error(`the guidance of the last release does not read: ${read.why}`)
  return read.value
}

const digest = (said: string): string => createHash("sha256").update(said).digest("hex").slice(0, 16)

const LAUNCH = "launch"

const toolKey = (call: string): string => `tool ${call}`
const wordKey = (word: string): string => `word ${word}`
const skillKey = (name: string): string => `skill ${name}`

export const fingerprintOf = (guidance: Guidance): Fingerprint =>
  Object.fromEntries([
    ...guidance.tools.map(({ call, tool }) => [toolKey(call), digest(JSON.stringify([tool.says, tool.input]))]),
    ...guidance.words.map(({ word, says }) => [wordKey(word), digest(says)]),
    ...guidance.skills.map(({ name, body }) => [skillKey(name), digest(body)]),
    ...(guidance.launch.length === 0 ? [] : [[LAUNCH, digest(guidance.launch.join("\n\n"))]]),
  ])

const shared = (piece: string): boolean => piece.startsWith("tool ") || piece.startsWith("word ")

const picked = (print: Fingerprint, keep: (piece: string) => boolean): Fingerprint => Object.fromEntries(Object.entries(print).filter(([piece]) => keep(piece)))

export const releasedOf = (release: string, roles: readonly { readonly role: RoleId; readonly guidance: Guidance }[]): Released => {
  const prints = roles.map(({ role, guidance }) => ({ role, print: fingerprintOf(guidance) }))
  return {
    release,
    shared: Object.fromEntries(prints.flatMap(({ print }) => Object.entries(picked(print, shared))).sort(([one], [other]) => one.localeCompare(other))),
    roles: Object.fromEntries(prints.map(({ role, print }) => [role, picked(print, (piece) => !shared(piece))])),
  }
}

export type Change = { readonly piece: string; readonly kind: "changed" | "added" | "removed" }

export const changesBetween = (was: Fingerprint, now: Fingerprint, additions: boolean): readonly Change[] => [
  ...Object.keys(now).flatMap((piece): Change[] => {
    if (!Object.hasOwn(was, piece)) return additions ? [{ piece, kind: "added" }] : []
    return was[piece] === now[piece] ? [] : [{ piece, kind: "changed" }]
  }),
  ...Object.keys(was).filter((piece) => !Object.hasOwn(now, piece)).map((piece): Change => ({ piece, kind: "removed" })),
]

const quoted = (said: string): string => said.split("\n").map((line) => `> ${line}`).join("\n")

const lineOf = (change: Change, guidance: Guidance): string => {
  const [kind, ...rest] = change.piece.split(" ")
  const name = rest.join(" ")
  if (change.piece === LAUNCH) return `Your launch words now read:\n${quoted(guidance.launch.join("\n\n"))}`
  if (kind === "tool") {
    if (change.kind === "removed") return `You no longer hold \`${name}\`.`
    const says = guidance.tools.find((one) => one.call === name)?.tool.says ?? ""
    return `${change.kind === "added" ? "You now hold" : "What Tend says of"} \`${name}\`${change.kind === "added" ? ", which" : ""} now reads:\n${quoted(says)}`
  }
  if (kind === "word") return change.kind === "removed" ? `\`garden.about\` no longer has the word ${name}.` : `The word ${name} says something new: read it with \`garden.about\` and the word \`${name}\`.`
  if (change.kind === "removed") return `You no longer have the skill \`${name}\`.`
  const body = guidance.skills.find((one) => one.name === name)?.body ?? ""
  return `${change.kind === "added" ? "You now have" : "Your"} skill \`${name}\`${change.kind === "added" ? ", which" : ""} now reads:\n${quoted(body)}`
}

export const noticeWords = (changes: readonly Change[], guidance: Guidance): string =>
  [
    "Tend changed some of what you read when you started. Behave by what follows from now on; everything not named here is as you read it.",
    ...changes.map((change) => lineOf(change, guidance)),
  ].join("\n\n")

export type Heard = { readonly kind: "continued" } | { readonly kind: "fresh" }

export type LaunchedWithOptions = {
  readonly files: Pick<Files, "kind" | "read" | "writeAtomic">
  readonly under: string
  readonly released: Released
  readonly tell: (tendy: TendyId, words: string) => Promise<void>
}

export type LaunchedWith = {
  heard(tendy: TendyId, role: RoleId, guidance: Guidance, how: Heard): Promise<void>
}

type Record = { readonly role: string; readonly read: Fingerprint }

const recordCodec = struct<Record>({ role: text, read: dict(text, text) })

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export const launchedWith = ({ files, under, released, tell }: LaunchedWithOptions): LaunchedWith => {
  const inTurn = serially<TendyId>().on
  const pathOf = (tendy: TendyId): string => `${under}/${tendy}.json`

  const kept = async (tendy: TendyId): Promise<Record | null> => {
    const path = pathOf(tendy)
    if ((await files.kind(path)).kind === "missing") return null
    const read = decodeWith(recordCodec, JSON.parse(decoder.decode(await files.read(path))))
    if (read.kind === "refused") throw new Error(`${path} does not read: ${read.why}`)
    return read.value
  }

  const releasedFor = (role: RoleId): Fingerprint | null => {
    const own = declaredIn(released.roles, role)
    return own === null ? null : { ...released.shared, ...own }
  }

  const heard = (tendy: TendyId, role: RoleId, guidance: Guidance, how: Heard): Promise<void> =>
    inTurn(tendy, async () => {
      const now = fingerprintOf(guidance)
      const record = await kept(tendy)
      const before = record !== null && record.role === role ? record.read : null
      const was = how.kind === "fresh" || (record !== null && before === null) ? null : (before ?? releasedFor(role))
      const changes = was === null ? [] : changesBetween(was, now, before !== null)
      if (changes.length > 0) await tell(tendy, noticeWords(changes, guidance))
      if (before === null || changesBetween(before, now, true).length > 0) await files.writeAtomic(pathOf(tendy), encoder.encode(JSON.stringify({ role, read: now })))
    })

  return { heard }
}
