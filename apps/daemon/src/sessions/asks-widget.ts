import type { BoardsRecord } from "../../../../packages/boards/src/board-geometry"
import { boardDrawingBounds } from "../../../../packages/boards/src/board-fit"
import { ASKS_WIDGET_ANSWERED_SHOWN, ASKS_WIDGET_SHAPE, ASKS_WIDGET_WIDTH, type SessionAsk } from "../../../../packages/protocol/src/session-ask"
import { speakably } from "../../../../packages/protocol/src/errors"
import type { Report } from "../runtime/report"
import type { StateWriter } from "../state/state-writer"
import { findLive, type BoardCaller, type SessionBoards } from "./session-boards"

export const ASKS_WIDGET_CHANGED = "The questions widget was changed; Tend drew it again. Answer there."

const WIDGET_HEIGHT = 400
const WIDGET_GAP = 40
const WIDGET_HAND = "tend"
const TEND_HANDS: BoardCaller = { kind: "user" }
const OWN_WORDS = "Or answer in your own words"
const ESCAPES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }

const escaped = (text: string): string => text.replace(/[&<>"']/g, (character) => ESCAPES[character]!)

const clockOf = (stamp: string): string => `${stamp.slice(11, 16)} UTC`

const deliveryWords = (answer: NonNullable<SessionAsk["answer"]>): string => {
  if (answer.delivery.kind === "delivered") return "delivered"
  if (answer.delivery.kind === "pending") return "waiting to deliver"
  return `not delivered: ${answer.delivery.detail}`
}

const standingWords = (ask: SessionAsk): string =>
  ask.wait.waits ? "waiting on you" : `going on assuming: ${ask.wait.assumption}`

const optionHtml = (index: number, ask: SessionAsk["questions"][number]["options"][number], recommended: boolean): string =>
  `<label><input type="radio" name="q${index}" value="${escaped(ask.label)}"> ${escaped(ask.label)} — ${escaped(ask.consequence)}${recommended ? ' <span class="tend-chip">recommended</span>' : ""}</label>`

const questionHtml = (question: SessionAsk["questions"][number], index: number): string => [
  `<p><strong>${index + 1}. ${escaped(question.question)}</strong></p>`,
  ...question.options.map((option, at) => `<div>${optionHtml(index, option, at === 0)}</div>`),
  `<p><input type="text" name="q${index}-own" maxlength="4000" placeholder="${OWN_WORDS}"></p>`,
].join("")

const openHtml = (ask: SessionAsk): string =>
  `<form id="${escaped(ask.id)}" class="tend-callout${ask.wait.waits ? " is-warn" : ""}">` +
  `<p class="tend-meta">${escaped(ask.context)} · asked ${clockOf(ask.askedAt)} · ${escaped(standingWords(ask))}</p>` +
  ask.questions.map(questionHtml).join("") +
  `<p><button type="submit">Answer</button></p></form>`

const answeredHtml = (ask: SessionAsk, answer: NonNullable<SessionAsk["answer"]>): string =>
  `<details><summary>${escaped(ask.questions[0]!.question)} · answered ${clockOf(answer.at)}</summary>` +
  ask.questions.map((question, index) => `<p>${escaped(question.question)} → ${escaped(answer.values[index] ?? "")}</p>`).join("") +
  `<p class="tend-meta">${escaped(deliveryWords(answer))}</p></details>`

export const asksWidgetHtmlOf = (asks: readonly SessionAsk[]): string => {
  const open = asks.filter((ask) => ask.answer === null).sort((left, right) => left.askedAt.localeCompare(right.askedAt))
  const answered = asks
    .flatMap((ask) => (ask.answer === null ? [] : [{ ask, answer: ask.answer }]))
    .sort((left, right) => right.answer.at.localeCompare(left.answer.at))
    .slice(0, ASKS_WIDGET_ANSWERED_SHOWN)
  const waiting = open.some((ask) => ask.wait.waits)
  return [
    `<h1>Questions <span class="tend-chip${waiting ? " is-warn" : ""}">${open.length} open</span></h1>`,
    ...open.map(openHtml),
    ...answered.map(({ ask, answer }) => answeredHtml(ask, answer)),
  ].join("")
}

export type AsksWidget = {
  keep(sessionId: string): Promise<string | undefined>
  keepAll(): Promise<void>
  assertTends(sessionId: string, board: string): Promise<void>
}

type Standing = { readonly asks: readonly SessionAsk[]; readonly boards: BoardsRecord }

const standingOf = (document: Parameters<typeof findLive>[0], sessionId: string): Standing | undefined => {
  const session = findLive(document, sessionId)
  if (session === undefined || session.run?.kind !== "conversation" || session.asks.length === 0) return undefined
  return { asks: session.asks, boards: session.run.boards ?? {} }
}

export const createAsksWidget = (options: {
  readonly writer: StateWriter
  readonly boards: Pick<SessionBoards, "patch">
  readonly mintBoardId: () => string
  readonly report: Report
}): AsksWidget => {
  const draw = async (sessionId: string): Promise<string | undefined> => {
    const standing = standingOf(options.writer.current(), sessionId)
    if (standing === undefined) return undefined
    const html = asksWidgetHtmlOf(standing.asks)
    const held = Object.entries(standing.boards)
    const [boardId, board] = held.find(([, candidate]) => candidate.shapes.some((shape) => shape.id === ASKS_WIDGET_SHAPE)) ?? held[0] ?? [options.mintBoardId(), undefined]
    const shape = board?.shapes.find((candidate) => candidate.id === ASKS_WIDGET_SHAPE)
    if (shape?.kind === "html" && shape.html === html) return boardId
    const bounds = board === undefined ? undefined : boardDrawingBounds(board.shapes)
    const at = bounds === undefined ? { x: 0, y: 0 } : { x: bounds.x + bounds.w + WIDGET_GAP, y: bounds.y }
    const added = { id: ASKS_WIDGET_SHAPE, kind: "html", ...at, w: ASKS_WIDGET_WIDTH, h: WIDGET_HEIGHT, html, drawnBy: WIDGET_HAND }
    const ops = shape === undefined ? [{ op: "add", shape: added }] : [{ op: "set", id: ASKS_WIDGET_SHAPE, fields: { html } }]
    const naming = board === undefined ? [{ op: "rename", name: "Board 1" }] : []
    await options.boards.patch(
      { session: sessionId, board: boardId, create: board === undefined, expectedRevision: board?.revision ?? 0, ops: [...naming, ...ops] },
      TEND_HANDS,
    )
    return boardId
  }

  const keep = async (sessionId: string): Promise<string | undefined> => {
    try {
      return await draw(sessionId)
    } catch {
      return draw(sessionId)
    }
  }

  const keepAll = async (): Promise<void> => {
    const sessions = options.writer.current().stations.flatMap((station) => station.sessions.filter((session) => session.asks.length > 0))
    for (const session of sessions) {
      await keep(session.id).catch((error: unknown) => options.report("[tend] the questions widget could not be drawn:", error))
    }
  }

  const assertTends = async (sessionId: string, boardId: string): Promise<void> => {
    const standing = standingOf(options.writer.current(), sessionId)
    const board = standing !== undefined && Object.hasOwn(standing.boards, boardId) ? standing.boards[boardId] : undefined
    const shape = board?.shapes.find((candidate) => candidate.id === ASKS_WIDGET_SHAPE)
    if (standing !== undefined && shape?.kind === "html" && shape.html === asksWidgetHtmlOf(standing.asks)) return
    await keep(sessionId)
    speakably(ASKS_WIDGET_CHANGED)
  }

  return { keep, keepAll, assertTends }
}

const sessionOf = (input: unknown, caller: BoardCaller): string | undefined => {
  if (typeof input !== "object" || input === null) return undefined
  const asked = input as { readonly session?: unknown; readonly station?: unknown }
  if (typeof asked.station === "string") return undefined
  if (typeof asked.session === "string") return asked.session
  return caller.kind === "agent" ? caller.sessionId : undefined
}

export const boardsKeepingAsks = (inner: SessionBoards, widget: AsksWidget, report: Report): SessionBoards => ({
  ...inner,
  patch: async (input, caller, callOptions) => {
    const answer = await inner.patch(input, caller, callOptions)
    const sessionId = sessionOf(input, caller)
    if (sessionId !== undefined) {
      await widget.keep(sessionId).catch((error: unknown) => report("[tend] the questions widget could not be kept in step:", error))
    }
    return answer
  },
})
