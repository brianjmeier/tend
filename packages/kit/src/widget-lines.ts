/**
 * The line grammar a conversation widget is read with. An extension speaks
 * in terminal marks — a state glyph before a word, a clock before an event,
 * a first line that names the widget and counts it — and Tend prints each
 * in its own vocabulary. The grammar is glyph-deep only: no widget key,
 * extension or workflow is known here, and a line that fits nothing prints
 * as it came.
 */

import type { DotState } from "./primitives"

export type WidgetLine =
  | { readonly kind: "state"; readonly state: DotState; readonly word: string; readonly text: string }
  | { readonly kind: "stamped"; readonly time: string; readonly text: string }
  | { readonly kind: "more"; readonly text: string }
  | { readonly kind: "plain"; readonly text: string }

/** `Tasks (3 pending)` as the fold prints it: the title, then `pending 3`. */
export type WidgetHeading = {
  readonly title: string
  readonly facts: readonly { readonly word: string; readonly count: number }[]
}

/** The widget split at its heading: the fold's facts and the raw lines
 *  under it, read one at a time as they paint. */
export type WidgetReading = {
  readonly heading: WidgetHeading | null
  readonly body: readonly string[]
}

/** The terminal marks and the dot each one is (h1: working pulses, settled
 *  is still, queued is the one hollow, needs you is amber, broken is red). */
const DOT_OF_GLYPH: Readonly<Record<string, DotState>> = {
  "◉": "working",
  "●": "settled",
  "○": "queued",
  "◯": "queued",
  "✓": "returned",
  "✔": "returned",
  "✗": "broken",
  "✘": "broken",
  "⚠": "needs",
}

/* Bounded before any backtracking pattern sees it: a line may legally be
   64 KiB, and a heading is a short line by nature. */
const HEADING_MAX_LENGTH = 512
const HEADING = /^(.+?)\s*\((\d+)\s+([^()]+)\)$/u
const STATE = /^([◉●○◯✓✔✗✘⚠])\s+(\S+)(?:\s+(.*))?$/u
const STAMPED = /^(\d{2}:\d{2}(?::\d{2})?)\s+(.+)$/u
const MORE = /^(?:…|\.{3})\s*(\+\d+\s+more\b.*)$/u

export const readWidgetLine = (line: string): WidgetLine => {
  const state = STATE.exec(line)
  if (state !== null) return { kind: "state", state: DOT_OF_GLYPH[state[1]!]!, word: state[2]!, text: state[3] ?? "" }
  const stamped = STAMPED.exec(line)
  if (stamped !== null) return { kind: "stamped", time: stamped[1]!, text: stamped[2]! }
  const more = MORE.exec(line)
  if (more !== null) return { kind: "more", text: more[1]! }
  return { kind: "plain", text: line }
}

/** A heading is only ever the first line, and only when lines follow it. */
export const readWidgetHeading = (lines: readonly string[]): WidgetReading => {
  const [first = "", ...body] = lines
  const heading = body.length > 0 && first.length <= HEADING_MAX_LENGTH ? HEADING.exec(first) : null
  if (heading === null) return { heading: null, body: lines }
  return { heading: { title: heading[1]!, facts: [{ word: heading[3]!.trim(), count: Number(heading[2]) }] }, body }
}
