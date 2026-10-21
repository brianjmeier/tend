
import type { TendBoardSession } from "../../../protocol/src/client"
import { shortModel } from "../sessions/names"

export const sessionStateWord = (session: TendBoardSession): string => {
  const conversation = session.conversation
  if (conversation !== undefined && session.alive) {
    if (conversation.status === "stopping") return "stopping"
    if (conversation.status === "waiting" || conversation.asks.waiting > 0) return "needs you"
    if (
      conversation.status === "running" ||
      conversation.status === "compacting"
    ) return "working"
    if (conversation.status === "failed") return "failed"
    return "settled"
  }
  return session.alive ? "working" : "resting"
}

export type GlanceTone = "running" | "stopping" | "needs-you" | "settled" | "failed" | "resting" | "gone"

export type Glance = {
  readonly tone: GlanceTone
  readonly name: string
  readonly subtitle?: string
  readonly line: string
  readonly beneath: string
  readonly word: string
  readonly hand?: string
  readonly eyebrow: string
  readonly gone: boolean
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

const placeSaid = (place: string | undefined, within: string | undefined): place is undefined =>
  place === undefined || place.length === 0 || place.trim() === within?.trim()

export const GLANCE_CHAR_PX = 6.3

export const fitLine = (text: string, widthPx: number): string => {
  const room = Math.max(1, Math.floor(widthPx / GLANCE_CHAR_PX))
  if (text.length <= room) return text
  return room <= 1 ? "…" : `${text.slice(0, room - 1).trimEnd()}…`
}
