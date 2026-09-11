/**
 * ⌘K’s index: Actions / Sessions / authored navigation / Contexts,
 * a section only when it has matches; a typed verb shows Actions alone;
 * a typed word ranks the sections by their best match (CK-01).
 * Pure: the board and the panes go in, rows with what they run come out.
 */

import { STATE_WORD, type IconName, type LifeState } from "../../../kit/src/index"
import type { TendBoardContext } from "../../../protocol/src/client"
import type { ContextSearchPreview } from "../../../protocol/src/presentation"
import { searchScorer } from "./search-match"
import { goalOfName } from "../sessions/names"
import { ageOf } from "../sessions/subagents"
import type { SplitEdge } from "../boards/workspace-layout"
import { addVerbOf, contextIcon, primaryActionOf, sessionState } from "./sidebar-model"
import {
  ARCHIVE_TAB,
  deskTab,
  pageTab,
  sessionDeskTab,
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
  /** The one 'New context…' affordance (CB-01, TDA-04 / TDA-18): the
   *  shipped Context builder's page once it is discovered, else Settings ›
   *  Contexts, where installing it is offered — the row names where it
   *  goes, never a result. */
  | { readonly kind: "add-context" }
  | { readonly kind: "reload" }
  /** Keep the tree as it stands as Home (ledger 51 b). */
  | { readonly kind: "save-home" }
  /** The saved layout comes back (rulings 4: the Home row is gone). */
  | { readonly kind: "home-layout" }
  /** The docs, in the browser (FixEmptyStage 2: off the resting stage,
   *  reachable from the palette and Settings). */
  | { readonly kind: "docs" }

export type PaletteEntry = {
  readonly id: string
  readonly icon: IconName
  readonly label: string
  readonly sub?: string
  readonly kbd?: string
  readonly state?: LifeState
  /** Words the row also answers to (page 1: 'split' lists Move to pane). */
  readonly keywords?: readonly string[]
  readonly preview?: ContextSearchPreview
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
  /** A Home layout is saved (ledger 51 b): the row says what it restores.
   *  Absent reads as none saved. */
  readonly homeSaved?: boolean
  /** The clock the ages read against (ledger 254). */
  readonly now?: number
}

const ROWS_PER_SECTION = 12

/** The documentation, the one door out the shell offers everywhere: this
 *  repository's `docs/` (the repository is private — signed-in readers). */
export const DOCS_HREF = "https://github.com/brianjmeier/tend/tree/main/docs"

/** The shipped Context builder template's declared context id
 *  (examples/contexts/context-builder): discovered under that id, it is
 *  where 'New context…' goes. */
export const BUILDER_CONTEXT_ID = "context-builder"

/** Whether the shipped builder stands on the board. */
export const builderInstalled = (contexts: readonly Pick<TendBoardContext, "id">[]): boolean =>
  contexts.some((context) => context.id === BUILDER_CONTEXT_ID)

/** Where 'Add a context…' goes, said on its row. */
export const addContextSub = (contexts: readonly Pick<TendBoardContext, "id">[]): string =>
  builderInstalled(contexts) ? "the Context builder" : "Settings › Contexts"

/** What 'Home layout' does right now (ledger 25 c / 51 b): the saved panes,
 *  or — none saved — one empty pane. Printed, never implied. */
export const homeLayoutSub = (homeSaved: boolean): string =>
  homeSaved ? "the saved panes" : "nothing saved yet · one empty pane"

/** 'N sessions', with the one-session case spelled right. */
export const sessionCount = (count: number): string => `${count} ${count === 1 ? "session" : "sessions"}`

export { addVerbOf }

export const paletteSections = (
  rawQuery: string,
  world: PaletteWorld,
): readonly PaletteSectionModel[] => {
  const query = rawQuery.trim()
  const score = searchScorer(query)
  /* Navigation is authored explicitly; the draw remains opaque. */
  const worlds = world.contexts.map((context) => ({ context, navigation: context.presentation?.navigation }))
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
       that declares no actions contributes no invented verbs. */
    ...world.contexts.flatMap((context) => {
      if (context.actions === undefined) return []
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
    { id: "home-layout", icon: "home", label: "Home layout", sub: homeLayoutSub(world.homeSaved === true), run: { kind: "home-layout" } },
    /* The ellipsis and the sub say the truth (TDA-04, CB-01): the row opens
       the builder's page or Settings › Contexts; it adds nothing itself. */
    { id: "add-context", icon: "plus", label: "Add a context…", sub: addContextSub(world.contexts), keywords: ["new context", "create", "builder"], run: { kind: "add-context" } },
    world.pending > 0
      ? { id: "reload", icon: "refresh" as const, label: "Reload contexts", sub: `${world.pending} outdated`, kbd: "⌘⇧R", run: { kind: "reload" as const } }
      : { id: "reload", icon: "refresh" as const, label: "Reload contexts", sub: "Every context is current", kbd: "⌘⇧R", disabled: true, run: { kind: "reload" as const } },
    { id: "archive", icon: "archive", label: "Restore from archive", run: { kind: "open", tab: ARCHIVE_TAB } },
    { id: "settings", icon: "settings", label: "Settings", kbd: "⌘,", run: { kind: "open", tab: SETTINGS_TAB } },
    { id: "docs", icon: "external", label: "Documentation", sub: "in the browser", keywords: ["help", "docs"], run: { kind: "docs" } },
  ]
  const sessions: PaletteEntry[] = worlds.flatMap(({ context, navigation }) =>
    navigation === undefined && context.presentation?.search === undefined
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
            /* One way in (DK-09): ⌘K lands on the session's desk, the same
               tab its row and its sidebar entry open. */
            run: { kind: "open" as const, tab: sessionDeskTab(context.id, session.id) },
          }
        })
      : [],
  )
  const authored = worlds.flatMap(({ context, navigation }) =>
    (context.presentation?.search ?? (navigation === undefined ? [] : [navigation])).map((section) => ({
      label: section.label,
      rows: section.rows.map((row): PaletteEntry => ({
        id: `item-${context.id}-${row.id}`, icon: contextIcon(context), label: row.title,
        sub: "subtitle" in row && typeof row.subtitle === "string" ? row.subtitle : context.title,
        ...("keywords" in row ? { keywords: row.keywords } : {}),
        ...("preview" in row ? { preview: row.preview } : {}),
        ...(row.state === undefined ? {} : { state: row.state }),
        run: { kind: "open", tab: "session" in row.target ? sessionDeskTab(context.id, row.target.session) : deskTab(context.id, row.target.desk) },
      })),
    })))
  const pages: PaletteEntry[] = world.contexts.map((context) => ({
    id: `page-${context.id}`,
    icon: contextIcon(context),
    label: context.title,
    sub: sessionCount(context.sessions.length),
    run: { kind: "open" as const, tab: pageTab(context.id) },
  }))
  /* A section carries its best row's score (CK-01): with a word typed, the
     sections rank by it, so a context or action whose title IS the query —
     the scorer's exact tier, then its prefix tier, each above any contains
     or metadata match — sorts first; ties keep the authored order. Rows are
     scored exactly as before; only the sections move. */
  const section = (label: string, rows: readonly PaletteEntry[]): PaletteSectionModel & { readonly best: number } => {
    if (query.length === 0) return { label, rows: rows.slice(0, ROWS_PER_SECTION), best: 0 }
    const scored = rows.map((row) => ({ row, score: score(row.label, row.sub, row.keywords) }))
      .filter((entry): entry is { row: PaletteEntry; score: number } => entry.score !== null)
      .sort((a, b) => b.score - a.score)
    return { label, rows: scored.slice(0, ROWS_PER_SECTION).map(({ row }) => row), best: scored[0]?.score ?? 0 }
  }
  const ranked = [
    section("Actions", actions),
    section("Sessions", sessions),
    ...authored.map(({ label, rows }) => section(label, rows)),
    section("Contexts", pages),
  ].filter((entry) => entry.rows.length > 0)
  /* At rest (Home tab, nothing typed) the fixed order stands: Actions ›
     Sessions › authored lists › Contexts. */
  if (query.length > 0) ranked.sort((a, b) => b.best - a.best)
  return ranked.map(({ label, rows }) => ({ label, rows }))
}
