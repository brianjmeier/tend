import type { Answer, Described, PressDone, SetValue } from "../../protocol/src/index"
import { doneAll, refused } from "./answers"

export type Merged =
  | { readonly kind: "described"; readonly text: string; readonly kit: number; readonly statements: readonly string[]; readonly dropped: readonly string[] }
  | { readonly kind: "refused"; readonly reasons: readonly string[] }

export type Sets = "words" | "one of" | "whole number" | "on or off" | "list" | "said" | "secret"

export type Act = { readonly kind: "pressed" } | { readonly kind: "set"; readonly sets: Exclude<Sets, "one of"> } | { readonly kind: "set"; readonly sets: "one of"; readonly options: readonly string[] }

type Setting = Extract<Act, { readonly kind: "set" }>

export type Pressable = { readonly word: string; readonly what: string; readonly act: Act }

export type Describer = {
  readonly merged: (kept: string, statements: string) => Merged
  readonly pressesIn: (text: string) => readonly Pressable[]
  readonly valueChars: number
  readonly kit: number
}

export type Pressing = { readonly word: string; readonly what: string; readonly done: PressDone }

export const keptText = (described: Described): string => (described.kind === "described" ? described.text : "")

export const describedFrom = (merged: Merged & { readonly kind: "described" }): Described => ({ kind: "described", text: merged.text, kit: merged.kit })

export const describedAnswer = (merged: Merged): Answer =>
  merged.kind === "described"
    ? doneAll({ statements: [...merged.statements], dropped: [...merged.dropped] })
    : refused("invalid", `The description was refused, so nothing was kept and your garden still shows what it did: ${merged.reasons.join("; ")}.`)

const quoted = (words: string): string => JSON.stringify(words)

const listed = (items: readonly string[]): string => {
  const said = items.map(quoted)
  if (said.length === 0) return "nothing"
  if (said.length === 1) return said[0]!
  return `${said.slice(0, -1).join(", ")} and ${said[said.length - 1]!}`
}

const setWords = (word: string, sets: Sets, value: SetValue): string => {
  if (sets === "on or off") return `turned ${word} ${value === true ? "on" : "off"}`
  if (sets === "said") return `wrote ${quoted(String(value))} and pressed ${word}`
  if (sets === "whole number") return `set ${word} to ${String(value)}`
  if (Array.isArray(value)) return value.length === 0 ? `emptied ${word}` : `set ${word} to ${listed(value)}`
  return value === "" ? `emptied ${word}` : `set ${word} to ${quoted(String(value))}`
}

const toldWords = (press: Pressable, done: PressDone): string => {
  const word = quoted(press.word)
  if (done.kind === "pressed" || press.act.kind === "pressed") return `The person pressed ${word} in your garden: ${press.what}`
  if (done.kind === "set secret") return `The person set ${word} in your garden, and its value is kept from you: ${press.what}`
  return `The person ${setWords(word, press.act.sets, done.value)} in your garden: ${press.what}`
}

const SETS_WORDS: Readonly<Record<Exclude<Sets, "one of">, string>> = {
  words: "is set to words",
  "whole number": "is set to a whole number",
  "on or off": "is turned on or off",
  list: "is set to a list of words",
  said: "sends the words the person wrote",
  secret: "is a secret the person sets",
}

const charsOf = (value: SetValue): number => {
  if (typeof value === "string") return value.length
  if (Array.isArray(value)) return value.reduce((sum, one) => sum + one.length, 0)
  return String(value).length
}

const setsWords = (act: Setting): string => (act.sets === "one of" ? `is set to one of ${listed(act.options)}` : SETS_WORDS[act.sets])

const wrongValue = (act: Setting, value: SetValue): string | null => {
  const shown = JSON.stringify(value)
  const sets = act.sets
  if (sets === "one of") return typeof value === "string" && act.options.includes(value) ? null : `${shown} is not one of them`
  if (sets === "words") return typeof value === "string" ? null : `${shown} is not words`
  if (sets === "whole number") return typeof value === "number" && Number.isInteger(value) && value >= 0 ? null : `${shown} is not one`
  if (sets === "on or off") return typeof value === "boolean" ? null : `${shown} is neither`
  if (sets === "list") return Array.isArray(value) ? null : `${shown} is not one`
  if (typeof value !== "string") return `${shown} is not words`
  return value.trim() === "" ? "none were written" : null
}

const NOTHING_TOLD = "nothing was told"

const refusedPress = (press: Pressable, done: PressDone, most: number): Answer | null => {
  const word = quoted(press.word)
  if (press.act.kind === "pressed") return done.kind === "pressed" ? null : refused("invalid", `${word} is pressed, not set, so it carries no value: ${NOTHING_TOLD}`)
  const act = press.act
  const sets = act.sets
  if (sets === "secret" && done.kind === "set") return refused("denied", `${word} is a secret, and a secret's value never leaves the page: ${NOTHING_TOLD}`)
  if (sets === "secret") return done.kind === "set secret" ? null : refused("invalid", `${word} ${SETS_WORDS.secret}, and this press does not say it was set: ${NOTHING_TOLD}`)
  if (done.kind !== "set") return refused("invalid", `${word} ${setsWords(act)}, and this press carries none: ${NOTHING_TOLD}`)
  const chars = charsOf(done.value)
  if (chars > most) return refused("invalid", `the value set for ${word} is ${chars} characters, and a value holds at most ${most}, so ${NOTHING_TOLD}`)
  const wrong = wrongValue(act, done.value)
  return wrong === null ? null : refused("invalid", `${word} ${setsWords(act)}, and ${wrong}: ${NOTHING_TOLD}`)
}

export type PressFound = { readonly kind: "told"; readonly words: string } | { readonly kind: "refused"; readonly answer: Answer }

export const pressFoundIn = (describer: Describer, name: string, described: Described, pressing: Pressing): PressFound => {
  if (described.kind === "none") return { kind: "refused", answer: refused("denied", `${name}'s garden has no description, so it holds no press: ${NOTHING_TOLD}`) }
  const press = describer.pressesIn(described.text).find((one) => one.word === pressing.word && one.what === pressing.what)
  if (press === undefined) return { kind: "refused", answer: refused("denied", `${name}'s garden holds no press ${quoted(pressing.word)} that tells ${quoted(pressing.what)}, so ${NOTHING_TOLD}`) }
  const wrong = refusedPress(press, pressing.done, describer.valueChars)
  return wrong === null ? { kind: "told", words: toldWords(press, pressing.done) } : { kind: "refused", answer: wrong }
}
