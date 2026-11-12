import type { BoardRecord, BoardsRecord, BoardShape } from "../../../../packages/boards/src/board-geometry"
import { boardDrawingBounds } from "../../../../packages/boards/src/board-fit"
import { ASK_OPEN_TEXT_WORDS, ASKS_WIDGET_ANSWERED_SHOWN, askBlockElementOf, askHoldsSecret, askOpenElementOf, askQuestionElementOf, askTextElementOf, ASKS_WIDGET_CHANGED, ASKS_WIDGET_SHAPE, ASKS_WIDGET_WIDTH, type AskAnswerer, type SessionAsk } from "../../../../packages/protocol/src/session-ask"
import { TEND_STATION_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { speakably } from "../../../../packages/protocol/src/errors"
import type { Report } from "../runtime/report"
import type { StateWriter } from "../state/state-writer"
import { tendiesIn } from "../state/tendies"
import { findLive, isBoardRevisionClash, type BoardCaller, type SessionBoards } from "./session-boards"

export { ASKS_WIDGET_CHANGED }

export const ASKS_WIDGET_OPEN_SHOWN = 8
export const ASKS_WIDGET_BUDGET_CHARS = 120_000
const VALUE_CHARS = 300
const SQUEEZED_CHARS = 100
const LINES = ' style="white-space:pre-wrap"'

const WIDGET_HEIGHT = 400
const WIDGET_GAP = 40
const WIDGET_HAND = "tend"
const DRAW_TRIES = 3
const TEND_HANDS: BoardCaller = { kind: "station", stationId: TEND_STATION_ID }
const ESCAPES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }

const escaped = (text: string): string => text.replace(/[&<>"']/g, (character) => ESCAPES[character]!)

const clipped = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

const clockOf = (stamp: string): string => `${stamp.slice(11, 16)} UTC`

const deliveryWords = (answer: NonNullable<SessionAsk["answer"]>): string => {
  if (answer.by.kind === "asker") return "withdrawn by the one who asked"
  if (answer.by.kind === "closed" && answer.by.closedBy === null) return answer.by.why
  if (answer.delivery.kind === "delivered") return "delivered"
  if (answer.delivery.kind === "pending") return "waiting to deliver"
  return `not delivered: ${answer.delivery.detail}`
}

type Fit = (text: string) => string

const whole: Fit = escaped

const squeezed: Fit = (text) => escaped(clipped(text, SQUEEZED_CHARS))

const textHtml = (ask: SessionAsk, field: string, text: string, fit: Fit): string =>
  ask.files?.[field] === undefined
    ? fit(text)
    : `${fit(text)} <button type="button" id="${escaped(askTextElementOf(ask.id, field))}" class="tend-chip">${ASK_OPEN_TEXT_WORDS}</button>`

const standingWords = (ask: SessionAsk, fit: Fit): string =>
  ask.wait.waits ? "waiting on you" : `going on assuming: ${textHtml(ask, "assumption", ask.wait.assumption, fit)}`

const reliesOnHtml = (reliesOn: readonly string[], fit: Fit): string =>
  reliesOn.length === 0 ? "" : `<p class="tend-meta">Relies on: ${reliesOn.map(fit).join(" · ")}</p>`

const consequenceHtml = (ask: SessionAsk, index: number, at: number, fit: Fit): string =>
  `<div class="tend-meta"${LINES}>${textHtml(ask, `q${index + 1}.o${at + 1}.consequence`, ask.questions[index]!.options[at]!.consequence, fit)}</div>`

const optionItemHtml = (ask: SessionAsk, index: number, at: number, fit: Fit): string =>
  `<li>${fit(ask.questions[index]!.options[at]!.label)}${at === 0 ? ' <span class="tend-chip">recommended</span>' : ""}${consequenceHtml(ask, index, at, fit)}</li>`

const optionsListHtml = (ask: SessionAsk, index: number, fit: Fit): string => {
  const options = ask.questions[index]!.options
  return options.length === 0 ? "" : `<ul>${options.map((_, at) => optionItemHtml(ask, index, at, fit)).join("")}</ul>`
}

const questionLineHtml = (ask: SessionAsk, question: SessionAsk["questions"][number], index: number, fit: Fit): string =>
  `<p${LINES}><strong>${index + 1}. ${textHtml(ask, `q${index + 1}.question`, question.question, fit)}</strong></p>`

const secretFieldsHtml = (askId: string, index: number): string[] => [
  `<p><label>Code <input type="password" name="q${index}-own" maxlength="4000" autocomplete="off"></label></p>`,
  `<p><button type="button" id="${escaped(askOpenElementOf(askId))}" class="tend-chip">Open the sign-in page</button></p>`,
]

const standingHtml = (ask: SessionAsk, fit: Fit): string =>
  `<p class="tend-meta"${LINES}>${textHtml(ask, "context", ask.context, fit)} · asked ${clockOf(ask.askedAt)} · ${standingWords(ask, fit)}</p>` +
  reliesOnHtml(ask.reliesOn ?? [], fit)

const secretHtmlFitting = (ask: SessionAsk, fit: Fit): string =>
  `<form id="${escaped(ask.id)}" class="tend-callout tend-form${ask.wait.waits ? " is-warn" : ""}">` +
  standingHtml(ask, fit) +
  ask.questions.map((question, index) => [questionLineHtml(ask, question, index, fit), ...secretFieldsHtml(ask.id, index)].join("")).join("") +
  `<p><button type="submit">Answer</button></p></form>`

const blockHtmlFitting = (ask: SessionAsk, fit: Fit): string =>
  `<div id="${escaped(ask.id)}" class="tend-callout${ask.wait.waits ? " is-warn" : ""}">` +
  `<div id="${askBlockElementOf(ask.id)}">${standingHtml(ask, fit)}</div>` +
  ask.questions.map((question, index) => `<div id="${askQuestionElementOf(ask.id, index)}">${questionLineHtml(ask, question, index, fit)}${optionsListHtml(ask, index, fit)}</div>`).join("") +
  `</div>`

const openHtmlFitting = (ask: SessionAsk, fit: Fit): string => (askHoldsSecret(ask) ? secretHtmlFitting(ask, fit) : blockHtmlFitting(ask, fit))

const openHtml = (ask: SessionAsk): string => {
  const shown = openHtmlFitting(ask, whole)
  return shown.length <= ASKS_WIDGET_BUDGET_CHARS ? shown : openHtmlFitting(ask, squeezed)
}

const closedWords = (by: Extract<AskAnswerer, { kind: "closed" }>): string => {
  if (by.closedBy === null) return "closed"
  return by.elsewhere ? `answered elsewhere, passed on by ${by.closedBy.callsign}` : `closed by ${by.closedBy.callsign}: ${by.why}`
}

const answeredWords = (answer: NonNullable<SessionAsk["answer"]>): string => {
  if (answer.by.kind === "session") return `answered by ${answer.by.name}`
  if (answer.by.kind === "closed") return closedWords(answer.by)
  return answer.by.kind === "asker" ? "withdrawn" : "answered"
}

const answeredHtml = (ask: SessionAsk, answer: NonNullable<SessionAsk["answer"]>): string =>
  `<details><summary>${escaped(ask.questions[0]!.question)} · ${escaped(answeredWords(answer))} ${clockOf(answer.at)}</summary>` +
  ask.questions.map((question, index) => `<p${LINES}>${escaped(question.question)} → ${escaped(clipped(answer.values[index] ?? "", VALUE_CHARS))}</p>`).join("") +
  `<p class="tend-meta">${escaped(deliveryWords(answer))}</p></details>`

export const asksWidgetHtmlOf = (asks: readonly SessionAsk[]): string => {
  const open = asks.filter((ask) => ask.answer === null).sort((left, right) => left.askedAt.localeCompare(right.askedAt))
  const answered = asks
    .flatMap((ask) => (ask.answer === null ? [] : [{ ask, answer: ask.answer }]))
    .sort((left, right) => right.answer.at.localeCompare(left.answer.at))
    .slice(0, ASKS_WIDGET_ANSWERED_SHOWN)
  const waiting = open.some((ask) => ask.wait.waits)
  const head = `<h1>Questions <span class="tend-chip${waiting ? " is-warn" : ""}">${open.length} open</span></h1>`
  const parts: string[] = [head]
  let used = head.length
  let hidden = 0
  for (const [index, ask] of open.entries()) {
    const part = openHtml(ask)
    const fits = index === 0 || (index < ASKS_WIDGET_OPEN_SHOWN && used + part.length <= ASKS_WIDGET_BUDGET_CHARS)
    if (fits) {
      parts.push(part)
      used += part.length
    } else hidden += 1
  }
  if (hidden > 0) parts.push(`<p class="tend-meta">and ${hidden} more open ${hidden === 1 ? "question" : "questions"}</p>`)
  for (const { ask, answer } of answered) {
    const part = answeredHtml(ask, answer)
    if (used + part.length <= ASKS_WIDGET_BUDGET_CHARS) {
      parts.push(part)
      used += part.length
    }
  }
  return parts.join("")
}

export type AsksPlacing = "anywhere" | "where-it-stands" | { readonly board: string }

export type AsksWidget = {
  keep(sessionId: string, placing: AsksPlacing): Promise<string | undefined>
  keepAll(): Promise<void>
  assertTends(sessionId: string, board: string, revision: number): Promise<void>
}

type Standing = { readonly asks: readonly SessionAsk[]; readonly boards: BoardsRecord }

const standingOf = (document: Parameters<typeof findLive>[0], sessionId: string): Standing | undefined => {
  const session = findLive(document, sessionId)
  if (session === undefined || session.run?.kind !== "conversation" || session.asks.length === 0) return undefined
  return { asks: session.asks, boards: session.run.boards ?? {} }
}

const holderOf = (boards: BoardsRecord): readonly [string, BoardRecord] | undefined =>
  Object.entries(boards).find(([, candidate]) => candidate.shapes.some((shape) => shape.id === ASKS_WIDGET_SHAPE))

export const createAsksWidget = (options: {
  readonly writer: StateWriter
  readonly boards: Pick<SessionBoards, "patch">
  readonly mintBoardId: () => string
  readonly report: Report
}): AsksWidget => {
  const target = (boards: BoardsRecord, placing: AsksPlacing): readonly [string, BoardRecord | undefined] | undefined => {
    const holder = holderOf(boards)
    if (holder !== undefined) return holder
    if (placing === "where-it-stands") return undefined
    if (placing !== "anywhere") return Object.hasOwn(boards, placing.board) ? [placing.board, boards[placing.board]!] : undefined
    return Object.entries(boards)[0] ?? [options.mintBoardId(), undefined]
  }

  const draw = async (sessionId: string, placing: AsksPlacing): Promise<string | undefined> => {
    const standing = standingOf(options.writer.current(), sessionId)
    if (standing === undefined) return undefined
    const found = target(standing.boards, placing)
    if (found === undefined) return undefined
    const [boardId, board] = found
    const html = asksWidgetHtmlOf(standing.asks)
    const shape = board?.shapes.find((candidate) => candidate.id === ASKS_WIDGET_SHAPE)
    if (shape?.kind === "html" && shape.html === html) return boardId
    const others = board?.shapes.filter((candidate) => candidate.id !== ASKS_WIDGET_SHAPE) ?? []
    const bounds = boardDrawingBounds(others)
    const own = shape === undefined ? undefined : boardDrawingBounds([shape])
    const standingAt = own === undefined ? { x: 0, y: 0 } : { x: own.x, y: own.y }
    const placed = bounds === undefined ? { x: 0, y: 0 } : { x: bounds.x + bounds.w + WIDGET_GAP, y: bounds.y }
    const full = (at: { x: number; y: number }): BoardShape =>
      ({ id: ASKS_WIDGET_SHAPE, kind: "html", ...at, w: ASKS_WIDGET_WIDTH, h: WIDGET_HEIGHT, html, drawnBy: WIDGET_HAND }) as BoardShape
    const ops = (() => {
      if (shape === undefined) return [{ op: "add", shape: full(placed) }]
      if (shape.kind === "html") return [{ op: "set", id: ASKS_WIDGET_SHAPE, fields: { html } }]
      return [{ op: "replace", shape: full(standingAt) }]
    })()
    const naming = board === undefined ? [{ op: "rename", name: "Board 1" }] : []
    await options.boards.patch(
      { session: sessionId, board: boardId, create: board === undefined, expectedRevision: board?.revision ?? 0, ops: [...naming, ...ops] },
      TEND_HANDS,
    )
    return boardId
  }

  const drawWithin = async (sessionId: string, placing: AsksPlacing, tries: number): Promise<string | undefined> => {
    try {
      return await draw(sessionId, placing)
    } catch (error) {
      if (tries <= 1 || !isBoardRevisionClash(error)) throw error
      await options.writer.writeIfChanged(() => undefined)
      return drawWithin(sessionId, placing, tries - 1)
    }
  }

  const keep = (sessionId: string, placing: AsksPlacing): Promise<string | undefined> => drawWithin(sessionId, placing, DRAW_TRIES)

  const keepAll = async (): Promise<void> => {
    const sessions = tendiesIn(options.writer.current()).map((held) => held.session).filter((session) => session.asks.length > 0)
    for (const session of sessions) {
      await keep(session.id, "where-it-stands").catch((error: unknown) => options.report("[tend] the questions widget could not be drawn:", error))
    }
  }

  const assertTends = async (sessionId: string, boardId: string, revision: number): Promise<void> => {
    const standing = standingOf(options.writer.current(), sessionId)
    const board = standing !== undefined && Object.hasOwn(standing.boards, boardId) ? standing.boards[boardId] : undefined
    const shape = board?.shapes.find((candidate) => candidate.id === ASKS_WIDGET_SHAPE)
    if (standing !== undefined && board?.revision === revision && shape?.kind === "html" && shape.html === asksWidgetHtmlOf(standing.asks)) return
    await keep(sessionId, "where-it-stands").catch((error: unknown) => options.report("[tend] the questions widget could not be drawn again:", error))
    speakably(ASKS_WIDGET_CHANGED)
  }

  return { keep, keepAll, assertTends }
}

const patchedSession = (input: unknown, caller: BoardCaller): string | undefined => {
  if (typeof input !== "object" || input === null) return undefined
  const asked = input as { readonly session?: unknown; readonly station?: unknown }
  if (typeof asked.station === "string") return undefined
  if (typeof asked.session === "string") return asked.session
  return caller.kind === "agent" ? caller.sessionId : undefined
}

const placingAfter = (input: unknown): AsksPlacing => {
  const patch = input as { readonly board?: unknown; readonly ops?: unknown }
  const ops = Array.isArray(patch.ops) ? (patch.ops as readonly { readonly op?: unknown; readonly id?: unknown }[]) : []
  const takesIt = ops.some((op) => op.op === "clear" || (op.op === "remove" && op.id === ASKS_WIDGET_SHAPE))
  return takesIt && typeof patch.board === "string" ? { board: patch.board } : "where-it-stands"
}

export const boardsKeepingAsks = (inner: SessionBoards, widget: AsksWidget, report: Report): SessionBoards => ({
  ...inner,
  patch: async (input, caller, callOptions) => {
    const answer = await inner.patch(input, caller, callOptions)
    const sessionId = patchedSession(input, caller)
    if (sessionId !== undefined) {
      await widget.keep(sessionId, placingAfter(input)).catch((error: unknown) => report("[tend] the questions widget could not be kept in step:", error))
    }
    return answer
  },
})
