import { list, nullable, struct, text, words, type View } from "tend"

export const REASONS = ["not shown safe", "critical code", "deploy step first"] as const

export type Reason = (typeof REASONS)[number] | "author on your list"

export type Hold = { readonly head: string; readonly reasons: readonly Reason[]; readonly spots: readonly string[]; readonly words: string | null }

export const hold = struct<Hold>({ head: text, reasons: list(words<Reason>([...REASONS, "author on your list"])), spots: list(text), words: nullable(text) })

const REASON_WORDS: Readonly<Record<Reason, string>> = { "not shown safe": "Not proven safe", "critical code": "Critical code", "deploy step first": "Deploy step first", "author on your list": "Author on your list" }

export const reasonWords = (reason: Reason): string => REASON_WORDS[reason]

const NUMBERED = /^\s*\d+[.)]\s*/

const line = (words: string): View => ({ kind: "word", words, tone: "calm" })

const spotsOf = (spots: readonly string[]): View => ({ kind: "stack", items: spots.map((spot, at) => line(`${at + 1}. ${spot.replace(NUMBERED, "")}`)) })

const wordsOf = (words: string): View => ({ kind: "stack", items: words.split("\n").filter((one) => one.trim() !== "").map(line) })

type Pulled = { readonly link: string; readonly title: string }

export const heldCard = (pull: Pulled, held: Hold & { readonly words: string }): View => ({
  kind: "card",
  items: [
    { kind: "heading", text: "Approval held for you", level: 2 },
    { kind: "heading", text: pull.title, level: 1 },
    { kind: "row", items: held.reasons.map((reason) => ({ kind: "word", words: reasonWords(reason), tone: "amber" })) },
    ...(held.spots.length === 0 ? [] : [{ kind: "heading", text: "Weak spots", level: 2 } as const, spotsOf(held.spots)]),
    { kind: "heading", text: "The approval", level: 2 },
    wordsOf(held.words),
  ],
})

export type Settled = "approved" | "changes asked" | "moved"

const SETTLED_HEADINGS: Readonly<Record<Settled, string>> = { approved: "Approved", "changes asked": "Changes asked", moved: "The held approval is out of date" }

const settledWords = (what: Settled): string => (what === "moved" ? "New commits came in after the review, so its Reviewer reads it again." : "Posted on GitHub under your name.")

export const settledCard = (pull: Pulled, what: Settled): View => ({
  kind: "card",
  items: [
    { kind: "heading", text: SETTLED_HEADINGS[what], level: 2 },
    { kind: "heading", text: pull.title, level: 1 },
    { kind: "prose", markdown: settledWords(what) },
  ],
})
