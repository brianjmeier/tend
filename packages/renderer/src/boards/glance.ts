/**
 * The glance: what a linked shape prints of its session, as pure logic.
 *
 * The one crossing between the Board and the rest of Tend is a
 * shape's `link.session`. What that link paints is the session's own
 * facts — a state word beside the linked drawing, the agent's hand line
 * (its `setStatus`, the one sanctioned sentence on a glance) — and never
 * a count or a sentence of ours. A link whose session has left the
 * snapshot prints the last name the canvas saw for it, greyed, and the
 * word `gone`; the link itself stands until a hand unlinks it (Q27a). A
 * name never seen is no name at all — never the join key (h11, TDA-14):
 * the drawing's own text says what the link was.
 *
 * The print must stay inside the geometry the author drew, so a line is
 * cut to the width it has, with an ellipsis — mono at the glance's size
 * is about GLANCE_CHAR_PX wide per character, which is enough to know
 * where to cut without measuring.
 */

import type { TendBoardSession } from "../../../protocol/src/client"
import { shortModel } from "../sessions/names"

/** A linked drawing has room for the state as data, unlike the compact
 *  status glyph used by cards and title bars. */
export const sessionStateWord = (session: TendBoardSession): string => {
  const conversation = session.conversation
  if (conversation !== undefined && session.alive) {
    if (conversation.status === "stopping") return "stopping"
    if (conversation.status === "waiting") return "needs you"
    if (
      conversation.status === "running" ||
      conversation.status === "compacting"
    ) return "working"
    if (conversation.status === "failed") return "failed"
    return "settled"
  }
  return session.alive ? "working" : "resting"
}

/** The dot's tone: the living states the card stamps, the quiet ones, and
 *  the one for a session that is no longer on the snapshot. */
export type GlanceTone = "running" | "stopping" | "needs-you" | "settled" | "failed" | "resting" | "gone"

export type Glance = {
  readonly tone: GlanceTone
  /** The session's display name (or id), for the label and the tooltip —
   *  empty for a gone session whose name was never seen. */
  readonly name: string
  readonly subtitle?: string
  /** The line inside a box: the state word and the hand line. */
  readonly line: string
  /** The line beneath a shape with no interior: name and word. */
  readonly beneath: string
  /** The state word alone, and the agent's hand line when it has one —
   *  the card inside a linked box prints them on their own lines. */
  readonly word: string
  readonly hand?: string
  /** The eyebrow beside the dot: the word, then — when the session sits
   *  in a station another session owns — that station's title. */
  readonly eyebrow: string
  readonly gone: boolean
  /** What runs in it, as the program face shows a program anywhere: mark,
   *  model, effort — flat, so an unchanged glance compares equal field by
   *  field. Absent for a session that is no conversation. */
  readonly program?: string
  readonly programLabel?: string
  readonly programIcon?: string
  readonly model?: string
  readonly effort?: string
}

const programOf = (conversation: NonNullable<TendBoardSession["conversation"]>): Pick<Glance, "program" | "programLabel" | "programIcon" | "model" | "effort"> => ({
  program: conversation.program,
  ...(conversation.programLabel === undefined ? {} : { programLabel: conversation.programLabel }),
  ...(conversation.programIcon === undefined ? {} : { programIcon: conversation.programIcon }),
  ...(conversation.model === undefined || conversation.model.length === 0 ? {} : { model: shortModel(conversation.model) }),
  ...(conversation.thinkingLevel === undefined || conversation.thinkingLevel.length === 0 ? {} : { effort: conversation.thinkingLevel }),
})

/** A session's glance — or, for a session the snapshot no longer holds,
 *  the last name seen for it (no name when never seen) and `gone`. `place`
 *  is the title of the session-owned station the session sits in, when it
 *  sits in one: the eyebrow says where the session is — unless the shape
 *  it is linked to already says so (`within`, the shape's own text): a
 *  box titled Review does not print `working · Review` inside itself. */
export const glanceOf = (
  sessionId: string,
  session: TendBoardSession | undefined,
  lastKnownName: string | undefined,
  place?: string,
  within?: string,
): Glance => {
  if (session === undefined) {
    const name = lastKnownName ?? ""
    const said = name.length === 0 ? "gone" : `${name} · gone`
    return { tone: "gone", name, line: said, beneath: said, word: "gone", eyebrow: "gone", gone: true }
  }
  const name = session.displayName.length > 0 ? session.displayName : session.id
  const word = sessionStateWord(session)
  const hand = session.conversation?.statusLine
  const tone: GlanceTone = word === "needs you" ? "needs-you" : word === "working" ? "running" : (word as GlanceTone)
  return {
    tone,
    name,
    ...(session.subtitle === undefined ? {} : { subtitle: session.subtitle }),
    line: hand === undefined || hand.length === 0 ? word : `${word} · ${hand}`,
    beneath: `${name} · ${word}`,
    word,
    ...(hand === undefined || hand.length === 0 ? {} : { hand }),
    eyebrow: placeSaid(place, within) ? word : `${word} · ${place}`,
    gone: false,
    ...(session.conversation === undefined ? {} : programOf(session.conversation)),
  }
}

/** Nothing to add to the word: no place, or a place the shape's own text already names. */
const placeSaid = (place: string | undefined, within: string | undefined): place is undefined =>
  place === undefined || place.length === 0 || place.trim() === within?.trim()

/** Mono at the glance's size is about this wide per character. */
export const GLANCE_CHAR_PX = 6.3

/** The line cut to a width, with an ellipsis when it does not fit. */
export const fitLine = (text: string, widthPx: number): string => {
  const room = Math.max(1, Math.floor(widthPx / GLANCE_CHAR_PX))
  if (text.length <= room) return text
  return room <= 1 ? "…" : `${text.slice(0, room - 1).trimEnd()}…`
}
