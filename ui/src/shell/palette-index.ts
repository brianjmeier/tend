/**
 * ⌘K's index (h2): Actions / Sessions / Pull requests / Plans / Contexts,
 * a section only when it has matches; a typed verb shows Actions alone.
 * Pure: the board and the panes go in, rows with what they run come out.
 */

import { STATE_WORD, type IconName, type LifeState } from "../kit"
import type { TendBoardContext } from "../client"
import { goalOfName } from "../session/names"
import { ageOf } from "../session/subagents"
import type { SplitEdge } from "../workspace-layout"
import { addVerbOf, contextIcon, primaryActionOf, prName, prRowsOf, sessionState } from "./sidebar-model"
import {
  ARCHIVE_TAB,
  deskTab,
  pageTab,
  sessionTab,
  SETTINGS_TAB,
} from "./tab-id"

export type PaletteRun =
  | { readonly kind: "split"; readonly edge: SplitEdge }
  | { readonly kind: "move-to-pane"; readonly path: readonly number[] }
  | { readonly kind: "open"; readonly tab: string }
  | { readonly kind: "new-session"; readonly contextId: string }
  /** A context's own verb, off its declared actions (ledger 177): bare
   *  when the schema needs nothing, else the page (its intake). */
  | { readonly kind: "action"; readonly contextId: string; readonly action: string; readonly bare: boolean }
  | { readonly kind: "add-context" }
  | { readonly kind: "reload" }
  /** Keep the tree as it stands as Home (ledger 51 b). */
  | { readonly kind: "save-home" }
  /** The saved layout comes back (rulings 4: the Home row is gone). */
  | { readonly kind: "home-layout" }

export type PaletteEntry = {
  readonly id: string
  readonly icon: IconName
  readonly label: string
  readonly sub?: string
  readonly kbd?: string
  readonly state?: LifeState
  /** Words the row also answers to (page 1: 'split' lists Move to pane). */
  readonly keywords?: readonly string[]
  /** A verb with nothing to do right now stays printed, dimmed, its sub the
   *  reason (ledger 249) — never a row that comes and goes. */
  readonly disabled?: boolean
  readonly run: PaletteRun
}

export type PaletteSectionModel = {
  readonly label: string
  readonly rows: readonly PaletteEntry[]
}

export type PaletteWorld = {
  readonly contexts: readonly TendBoardContext[]
  /** Every pane in reading order, named by its active tab. */
  readonly panes: readonly { readonly path: readonly number[]; readonly label: string }[]
  /** The focused pane's index in `panes`. */
  readonly focused: number
  /** Contexts with a version waiting to load. */
  readonly pending: number
  /** The clock the ages read against (ledger 254). */
  readonly now?: number
}

const ROWS_PER_SECTION = 12

export { addVerbOf }

const matches = (query: string, ...texts: readonly (string | undefined)[]): boolean =>
  query.length === 0 ||
  texts.some((text) => text !== undefined && text.toLowerCase().includes(query))

const rowMatches = (query: string, row: PaletteEntry): boolean =>
  matches(query, row.label, row.sub, ...(row.keywords ?? []))

export const paletteSections = (
  rawQuery: string,
  world: PaletteWorld,
): readonly PaletteSectionModel[] => {
  const query = rawQuery.trim().toLowerCase()
  /* A context holds either sessions or PRs — read once, used by three
     sections. */
  const worlds = world.contexts.map((context) => ({ context, prs: prRowsOf(context.draw) }))
  const actions: PaletteEntry[] = [
    { id: "split-right", icon: "split", label: "Split right", sub: "current pane", kbd: "⌘\\", run: { kind: "split", edge: "right" } },
    { id: "split-down", icon: "split", label: "Split down", sub: "current pane", kbd: "⌘⇧\\", run: { kind: "split", edge: "bottom" } },
    ...world.panes.flatMap((pane, index) =>
      index === world.focused
        ? []
        : [
            {
              id: `move-${pane.path.join(".")}`,
              icon: "split" as const,
              label: `Move to pane ${index + 1} →`,
              sub: pane.label,
              keywords: ["split", "pane"],
              run: { kind: "move-to-pane" as const, path: pane.path },
            },
          ],
    ),
    /* Every context's verbs come from its declared actions (ledger 177): the
       primary one is the + (an intake); a titled action whose schema needs
       nothing runs bare; one that needs a form opens the page. A context
       that declares no actions keeps the old + by its icon. */
    ...worlds.flatMap(({ context, prs }) => {
      if (context.actions === undefined) {
        return prs === null
          ? [{ id: `new-${context.id}`, icon: contextIcon(context), label: addVerbOf(context), sub: context.title, run: { kind: "new-session" as const, contextId: context.id } }]
          : []
      }
      const primary = primaryActionOf(context)
      return context.actions.map((action) =>
        action === primary
          ? { id: `new-${context.id}`, icon: contextIcon(context), label: action.title, sub: context.title, run: { kind: "new-session" as const, contextId: context.id } }
          : {
              id: `action-${context.id}-${action.name}`,
              icon: contextIcon(context),
              label: action.title,
              sub: context.title,
              run: { kind: "action" as const, contextId: context.id, action: action.name, bare: !action.takesInput },
            },
      )
    }),
    { id: "save-home", icon: "home", label: "Save layout as Home", sub: "the panes as they stand", run: { kind: "save-home" } },
    { id: "home-layout", icon: "home", label: "Home layout", sub: "the saved panes", run: { kind: "home-layout" } },
    { id: "add-context", icon: "plus", label: "Add a context", run: { kind: "add-context" } },
    world.pending > 0
      ? { id: "reload", icon: "refresh" as const, label: "Reload contexts", sub: `${world.pending} outdated`, kbd: "⌘⇧R", run: { kind: "reload" as const } }
      : { id: "reload", icon: "refresh" as const, label: "Reload contexts", sub: "Every context is current", kbd: "⌘⇧R", disabled: true, run: { kind: "reload" as const } },
    { id: "archive", icon: "archive", label: "Restore from archive", run: { kind: "open", tab: ARCHIVE_TAB } },
    { id: "settings", icon: "settings", label: "Settings", kbd: "⌘,", run: { kind: "open", tab: SETTINGS_TAB } },
  ]
  const sessions: PaletteEntry[] = worlds.flatMap(({ context, prs }) =>
    prs === null
      ? context.sessions.map((session) => {
          /* The goal, never the join key (ledger 84, 248); M6's sub is
             'Workers · needs you · 41m' (ledger 254). */
          const state = sessionState(session)
          const age = session.createdAt === undefined ? undefined : ageOf(session.createdAt, world.now ?? Date.now())
          return {
            id: `session-${session.id}`,
            icon: "leaf" as const,
            label: session.displayName.length > 0 ? goalOfName(session.displayName) : session.id,
            sub: [context.title, STATE_WORD[state], age].filter((part) => part !== undefined).join(" · "),
            state,
            run: { kind: "open" as const, tab: sessionTab(session.id) },
          }
        })
      : [],
  )
  const prs: PaletteEntry[] = worlds.flatMap(({ context, prs: rows }) =>
    rows === null
      ? []
      : rows.map((row) => ({
          id: `pr-${context.id}-${row.number}`,
          icon: "git" as const,
          label: prName(row),
          sub: context.title,
          state: row.state,
          run: { kind: "open" as const, tab: deskTab(context.id, String(row.number)) },
        })),
  )
  /* The planner publishes its tickets on the draw ({ tickets: [{identifier,
     title}] }); a ticket opens as the context's desk key. */
  const plans: PaletteEntry[] = worlds.flatMap(({ context }) => {
    if (contextIcon(context) !== "list") return []
    const draw = context.draw as { tickets?: readonly { identifier: string; title: string }[] } | null
    return (draw?.tickets ?? []).map((ticket) => ({
      id: `plan-${context.id}-${ticket.identifier}`,
      icon: "list" as const,
      label: `${ticket.identifier} ${ticket.title}`,
      sub: context.title,
      run: { kind: "open" as const, tab: deskTab(context.id, ticket.identifier) },
    }))
  })
  const pages: PaletteEntry[] = world.contexts.map((context) => ({
    id: `page-${context.id}`,
    icon: contextIcon(context),
    label: context.title,
    sub: `${context.sessions.length} sessions`,
    run: { kind: "open" as const, tab: pageTab(context.id) },
  }))
  const section = (label: string, rows: readonly PaletteEntry[]): PaletteSectionModel => ({
    label,
    rows: rows.filter((row) => rowMatches(query, row)).slice(0, ROWS_PER_SECTION),
  })
  return [
    section("Actions", actions),
    section("Sessions", sessions),
    section("Pull requests", prs),
    section("Plans", plans),
    section("Contexts", pages),
  ].filter((entry) => entry.rows.length > 0)
}
