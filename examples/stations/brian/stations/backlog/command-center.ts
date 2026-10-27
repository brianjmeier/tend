
import { type CommandCenterItem, type CommandCenterMode, type CommandCenterSection, type IconName, searchTerms, searchText } from "tend/kit"

import { pressInputOf, PRIORITY_WORD, prRefOf, RAIL, STATUS_OF_PLATE, STATUS_WORD, ticketName, type BacklogDrawLike, type DrawnRow } from "./presentation"
import { PLATE_LABEL, PRESS_LABEL } from "./view-presentation"
import { stepOf } from "./priority"
import { PRIORITIES, type Priority } from "./sources/contract"
import type { Plate } from "./view"

export type Folds = { readonly later: boolean; readonly notNow: boolean }

export type CommandCenterOptions = {
  readonly draw: BacklogDrawLike
  readonly highlighted: DrawnRow | null
  readonly folds: Folds
  readonly dispatch: (action: string, input: object) => void
  readonly open: (id: string, how?: "beside") => void
  readonly openPr: (row: DrawnRow) => void
  readonly openOutside: (url: string) => void
  readonly copy: (text: string) => void
  readonly fold: (plate: Plate) => void
}

const matches = (text: string, terms: readonly string[]): boolean => {
  const folded = searchText(text)
  return terms.every((term) => folded.includes(term))
}


export function backlogCommandCenter(options: CommandCenterOptions): CommandCenterMode {
  const { draw, highlighted, folds, dispatch, open, openPr, openOutside, copy, fold } = options

  const needsRows = (terms: readonly string[]): CommandCenterItem[] =>
    draw.rows.filter((row) => row.state === "needs" && (terms.length === 0 || matches(`${ticketName(row)} ${row.headline}`, terms))).map((row) => ({
      id: `needs:${row.id}`, title: ticketName(row), subtitle: row.headline, icon: "list" as const, onSelect: () => open(row.id),
    }))

  const buildRows = (terms: readonly string[]): CommandCenterItem[] =>
    draw.rows.filter((row) => row.buildsOnceSpecced && (terms.length === 0 || matches(`${ticketName(row)} ${row.headline}`, terms))).map((row) => ({
      id: `builds:${row.id}`, title: ticketName(row), subtitle: row.headline, icon: "wrench" as const, onSelect: () => open(row.id),
    }))

  const jumpRows = (terms: readonly string[]): CommandCenterItem[] =>
    draw.rows.filter((row) => terms.length === 0 || matches(`${ticketName(row)} ${row.project?.name ?? ""} ${PLATE_LABEL[row.plate]}`, terms)).map((row) => ({
      id: `jump:${row.id}`, title: ticketName(row), subtitle: `${PLATE_LABEL[row.plate]} · ${row.headline}`, icon: "list" as const, onSelect: () => open(row.id),
    }))

  const pageRows = (terms: readonly string[]): CommandCenterItem[] => {
    const rows: CommandCenterItem[] = [
      ...(["speccing", "starting"] as const).flatMap((name) => (["off", "on"] as const).map((mode) => ({
        id: `${name}:${mode}`, title: `${RAIL[name].label} · ${mode}`, icon: RAIL[name].icon,
        checked: draw.switches[name] === mode,
        onSelect: () => { dispatch("setSwitch", { name, mode }) },
      }))),
      { id: "refresh", title: "Refresh", icon: "refresh", onSelect: () => { dispatch("refresh", {}) } },
      { id: "fold:later", title: folds.later ? "Unfold Later" : "Fold Later", icon: "chevron_d", onSelect: () => { fold("later") } },
      { id: "fold:notNow", title: folds.notNow ? "Unfold Not now" : "Fold Not now", icon: "chevron_d", onSelect: () => { fold("notNow") } },
    ]
    return rows.filter((row) => terms.length === 0 || matches(row.title, terms))
  }

  return {
    title: "Backlog",
    placeholder: "A ticket · a verb…",
    search: (text) => {
      const terms = searchTerms(text)
      const needs = needsRows(terms)
      const builds = buildRows(terms)
      const sections: CommandCenterSection[] = [
        ...(needs.length === 0 ? [] : [{ label: "Needs you", rows: needs }]),
        ...(builds.length === 0 ? [] : [{ label: "Builds once specced", rows: builds }]),
        ...(highlighted === null ? [] : [{ label: "This ticket", rows: ticketRows(highlighted, terms, { dispatch, open, openPr, openOutside, copy }) }]),
        { label: "Page", rows: pageRows(terms) },
        { label: "Jump to", rows: jumpRows(terms) },
      ]
      return sections
    },
  }
}


type TicketHands = Pick<CommandCenterOptions, "dispatch" | "open" | "openPr" | "openOutside" | "copy">

const PRESS_ICON: Readonly<Record<NonNullable<DrawnRow["press"]>, IconName>> = { spec: "pencil", start: "bolt", open: "git", answer: "send", post: "send", stop: "square", unmute: "bell_off", retry: "refresh", retrySpec: "refresh" }
const MOVE_PLATES: readonly (keyof typeof STATUS_OF_PLATE)[] = ["now", "next", "later"]

export const ticketRows = (row: DrawnRow, terms: readonly string[], hands: TicketHands): CommandCenterItem[] => {
  const { dispatch, open, openPr, openOutside, copy } = hands
  const pr = prRefOf(row)
  const step = (direction: "up" | "down"): Priority | null => stepOf(row.priority, direction)
  const rows: CommandCenterItem[] = [
    ...(row.press === null || row.press === "answer" ? [] : [{ id: `verb:${row.press}`, title: PRESS_LABEL[row.press], icon: PRESS_ICON[row.press], onSelect: () => { dispatch(row.press as string, pressInputOf(row)) } }]),
    ...(row.press === "answer" ? [{ id: "verb:answer", title: "Answer", subtitle: "On the desk", icon: "send" as const, onSelect: () => open(row.id) }] : []),
    ...(!row.isInLoop && row.press !== "spec" && row.plate !== "notNow" ? [{ id: "verb:spec", title: row.isSpecced ? "Spec again" : "Spec", icon: "pencil" as const, onSelect: () => { dispatch("spec", { id: row.id }) } }] : []),
    ...(row.press !== "start" && row.whyNot.start.length === 0 && row.plate !== "notNow" ? [{ id: "verb:start", title: "Start", icon: "bolt" as const, onSelect: () => { dispatch("start", { id: row.id }) } }] : []),
    ...(row.draft === null ? [] : [{ id: "verb:discard", title: "Discard the draft", icon: "x" as const, onSelect: () => { dispatch("discard", { id: row.id }) } }]),
    ...(row.session?.running === true && row.press !== "stop" ? [{ id: "verb:stop", title: "Stop", icon: "square" as const, onSelect: () => { dispatch("stop", { id: row.id }) } }] : []),
    ...MOVE_PLATES.filter((plate) => plate !== row.plate).map((plate) => ({ id: `move:${plate}`, title: `Move to ${PLATE_LABEL[plate]}`, subtitle: STATUS_WORD[STATUS_OF_PLATE[plate]], icon: "list" as const, onSelect: () => { dispatch("update", { id: row.id, patch: { status: STATUS_OF_PLATE[plate] } }) } })),
    ...(["up", "down"] as const).flatMap((direction) => {
      const next = step(direction)
      return next === null ? [] : [{ id: `priority:${direction}`, title: `Priority ${direction} · ${PRIORITY_WORD[next]}`, subtitle: `${PRIORITY_WORD[row.priority]} → ${PRIORITY_WORD[next]}`, icon: (direction === "up" ? "chevron_r" : "chevron_d") as IconName, onSelect: () => { dispatch("update", { id: row.id, patch: { priority: next } }) } }]
    }),
    ...PRIORITIES.filter((priority) => priority !== row.priority).map((priority) => ({ id: `priority:${priority}`, title: `Priority · ${PRIORITY_WORD[priority]}`, icon: "list" as const, onSelect: () => { dispatch("update", { id: row.id, patch: { priority } }) } })),
    row.plate === "notNow"
      ? { id: "verb:unmute", title: "Unmute", icon: "bell_off" as const, onSelect: () => { dispatch("unmute", { id: row.id }) } }
      : { id: "verb:notNow", title: "Not now", subtitle: "Off the page until you unmute it", icon: "bell_off" as const, onSelect: () => { dispatch("notNow", { id: row.id }) } },
    { id: "open:beside", title: "Open beside", icon: "split", onSelect: () => open(row.id, "beside") },
    ...(row.url === null ? [] : [{ id: "open:linear", title: "Open in Linear", icon: "external" as const, onSelect: () => openOutside(row.url as string) }]),
    ...(pr === null ? [] : [{ id: "open:pr", title: `Open ${pr.id}`, icon: "git" as const, onSelect: () => openPr(row) }]),
    { id: "copy:id", title: "Copy id", subtitle: row.id, icon: "type", onSelect: () => copy(row.id) },
  ]
  return rows.filter((entry) => terms.length === 0 || matches(`${entry.title} ${entry.subtitle ?? ""}`, terms))
}
