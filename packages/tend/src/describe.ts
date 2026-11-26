import { pressesIn, type Merged, type Pressable } from "../../kit/src/index"
import type { Answer, Described } from "../../protocol/src/index"
import { doneAll, refused } from "./answers"

export const describedAnswer = (merged: Merged): Answer =>
  merged.kind === "described"
    ? doneAll({ statements: [...merged.statements], dropped: [...merged.dropped] })
    : refused("invalid", `the description was refused, so nothing was kept and your garden still shows what it did: ${merged.reasons.join("; ")}`)

export const pressedWords = (press: Pressable): string => `The person pressed ${JSON.stringify(press.word)} in your garden, which does ${JSON.stringify(press.what)}.`

export type PressFound = { readonly kind: "press"; readonly press: Pressable } | { readonly kind: "refused"; readonly answer: Answer }

export const pressFoundIn = (name: string, described: Described, what: string): PressFound => {
  if (described.kind === "none") return { kind: "refused", answer: refused("denied", `${name}'s garden has no description, so it holds no press: nothing was told`) }
  const press = pressesIn(described.text).find((one) => one.what === what)
  return press === undefined ? { kind: "refused", answer: refused("denied", `${name}'s garden holds no press that does ${JSON.stringify(what)}, so nothing was told`) } : { kind: "press", press }
}
