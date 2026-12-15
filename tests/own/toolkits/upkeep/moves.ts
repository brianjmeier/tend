import type { Work } from "./work"
import type { Read, Written } from "./written"

export const ASK_SEEN = ["open", "not open", "not readable"] as const

export type AskSeen = (typeof ASK_SEEN)[number]

export const WAITS = ["him", "building", "ready", "closed", "unreadable", "keeper"] as const

export type Waits = (typeof WAITS)[number]

const FILE_ALONE: { readonly [Word in Written]: Waits } = {
  "needs-triage": "keeper",
  "needs-info": "keeper",
  "ready-for-agent": "ready",
  "ready-for-human": "him",
  "in-review": "keeper",
  done: "closed",
  wontfix: "closed",
}

export const waitsOn = (read: Read, ask: AskSeen, work: Work): Waits => {
  if (read.kind === "unreadable") return "unreadable"
  const alone = FILE_ALONE[read.written]
  if (alone === "closed") return alone
  if (ask === "open") return "him"
  if (alone !== "ready" || work.kind === "none") return alone
  return work.kind === "building" ? "building" : "keeper"
}
