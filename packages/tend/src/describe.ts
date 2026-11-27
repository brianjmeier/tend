import type { Answer, Described } from "../../protocol/src/index"
import { doneAll, refused } from "./answers"

export type Merged =
  | { readonly kind: "described"; readonly text: string; readonly kit: number; readonly statements: readonly string[]; readonly dropped: readonly string[] }
  | { readonly kind: "refused"; readonly reasons: readonly string[] }

export type Pressable = { readonly word: string; readonly what: string }

export type Describer = {
  readonly merged: (kept: string, statements: string) => Merged
  readonly pressesIn: (text: string) => readonly Pressable[]
}

export const describedAnswer = (merged: Merged): Answer =>
  merged.kind === "described"
    ? doneAll({ statements: [...merged.statements], dropped: [...merged.dropped] })
    : refused("invalid", `the description was refused, so nothing was kept and your garden still shows what it did: ${merged.reasons.join("; ")}`)

export const pressedWords = (press: Pressable): string => `The person pressed ${JSON.stringify(press.word)} in your garden: ${press.what}`

export type PressFound = { readonly kind: "press"; readonly press: Pressable } | { readonly kind: "refused"; readonly answer: Answer }

export const pressFoundIn = (describer: Describer, name: string, described: Described, pressed: Pressable): PressFound => {
  if (described.kind === "none") return { kind: "refused", answer: refused("denied", `${name}'s garden has no description, so it holds no press: nothing was told`) }
  const press = describer.pressesIn(described.text).find((one) => one.word === pressed.word && one.what === pressed.what)
  return press === undefined ? { kind: "refused", answer: refused("denied", `${name}'s garden holds no press ${JSON.stringify(pressed.word)} that tells ${JSON.stringify(pressed.what)}, so nothing was told`) } : { kind: "press", press }
}
