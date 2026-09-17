/**
 * The line grammar a conversation widget is read with. An extension speaks
 * in terminal marks — a heading with a count, a state glyph before a word,
 * a clock before an event — and Tend prints each in its own vocabulary: the
 * eyebrow, the state dot, the faint stamp. The grammar is glyph-deep only:
 * no widget key, extension or workflow is known here, and a line that fits
 * nothing prints as it came.
 */

import type { DotState } from "./primitives"

export type WidgetLine =
  | { readonly kind: "heading"; readonly title: string; readonly count: string | null }
  | { readonly kind: "state"; readonly state: DotState; readonly word: string; readonly text: string }
  | { readonly kind: "stamped"; readonly time: string; readonly text: string }
  | { readonly kind: "more"; readonly text: string }
  | { readonly kind: "plain"; readonly text: string }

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

const HEADING = /^(.+?)\s*\((\d+\s+[^()]+)\)$/u
const STATE = /^([◉●○◯✓✔✗✘⚠])\s+(\S+)(?:\s+(.*))?$/u
const STAMPED = /^(\d{2}:\d{2}(?::\d{2})?)\s+(.+)$/u
const MORE = /^(?:…|\.{3})\s*(\+\d+\s+more\b.*)$/u

const capitalized = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1)

const readLine = (line: string): WidgetLine => {
  const state = STATE.exec(line)
  if (state !== null) return { kind: "state", state: DOT_OF_GLYPH[state[1]!]!, word: capitalized(state[2]!), text: state[3] ?? "" }
  const stamped = STAMPED.exec(line)
  if (stamped !== null) return { kind: "stamped", time: stamped[1]!, text: stamped[2]! }
  const more = MORE.exec(line)
  if (more !== null) return { kind: "more", text: more[1]! }
  return { kind: "plain", text: line }
}

/** A heading is only ever the first line, and only when lines follow it. */
const readHeading = (line: string): WidgetLine => {
  const heading = HEADING.exec(line)
  return heading === null ? readLine(line) : { kind: "heading", title: heading[1]!, count: heading[2]! }
}

export const readWidgetLines = (lines: readonly string[]): readonly WidgetLine[] =>
  lines.map((line, index) => (index === 0 && lines.length > 1 ? readHeading(line) : readLine(line)))
