/**
 * ⌘K’s index: Needs you / Verbs / Actions / Sessions / authored navigation
 * / Contexts, a section only when it has matches; a typed verb shows
 * Actions alone; a typed word ranks the sections by their best match
 * (CK-01) — Needs you stays first while it has rows: what needs the
 * person across every context, each row drawn there alone. Verbs
 * (CK-04) are what the focused thing can do right now — the session under
 * the ring or in front of the pane, the authored row the pane holds, the
 * pane's own tabs — off the same lists the ⋯ menus draw from.
 * Pure: the board and the panes go in, rows with what they run come out.
 */

import { STATE_WORD, type IconName, type LifeState } from "../../../kit/src/index"
import type { TendBoardContext } from "../../../protocol/src/client"
import type { ContextSearchPreview, ContextSearchRow } from "../../../protocol/src/presentation"
import { searchScorer } from "./search-match"
import { ageOf } from "../sessions/subagents"
import { isOwnedContext, ownerOf } from "../contexts/owned-context"
import type { SplitEdge } from "../boards/workspace-layout"
import { sessionVerbs, tabCloseVerbs, type SessionMenuFacts, type SessionVerbId, type TabCloseFacts, type TabCloseVerbId } from "./menus"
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
   *  when the schema needs nothing, else the page (its intake). A row's
   *  verb (CK-04) is bare with the row's own `input`. */
  | { readonly kind: "action"; readonly contextId: string; readonly action: string; readonly bare: boolean; readonly input?: object }
  /** One of the session's menu verbs, on the session ⌘K was opened over
   *  (CK-04): the shell runs it through the functions the ⋯ menu runs. */
  | { readonly kind: "session-verb"; readonly sessionId: string; readonly verb: SessionVerbId }
  /** One of the focused tab's close verbs (CK-04): the shell runs it as the
   *  tab menu's item of the same name does. */
  | { readonly kind: "tab-verb"; readonly verb: TabCloseVerbId }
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
  /** The sub names the verb's subject, not the row (CK-04): a query
   *  matches the verb — 'arch' finds Archive — never the subject, or a
   *  session's name would list its whole menu above the session. */
  readonly subjectSub?: true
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
  /** What Verbs act on (CK-04): the session ⌘K was opened over — the row
   *  under the ring, else the focused pane's — with the facts its menu
   *  reads; the focused pane's tab, whose authored row may carry its own
   *  presses; and what that tab's close block can do (Close tab · Close
   *  others · Close to the right · Close all, off menus.ts's one list).
   *  Absent, no Verbs. */
  readonly session?: { readonly id: string; readonly menu: SessionMenuFacts } | null
  readonly tab?: string | null
  readonly tabClose?: TabCloseFacts | null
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

/** A row's sub (CK-03), the one grammar for a session row and an authored
 *  one — `source · state word · age` — from what the row says: its subtitle
 *  (the context's title when it says none), its own `word` (else its
 *  state's), its age. A row that says nothing but a subtitle prints exactly
 *  that. */
export const authoredSub = (row: Pick<ContextSearchRow, "subtitle" | "word" | "age" | "state">, source: string): string =>
  [row.subtitle ?? source, row.word ?? (row.state === undefined ? undefined : STATE_WORD[row.state]), row.age || undefined]
    .filter((part) => part !== undefined)
    .join(" · ")

/** The session ⌘K's Verbs act on, wherever it lives. */
const heldSession = (contexts: readonly TendBoardContext[], sessionId: string): TendBoardContext["sessions"][number] | undefined => {
  for (const context of contexts) {
    const session = context.sessions.find((candidate) => candidate.id === sessionId)
    if (session !== undefined) return session
  }
  return undefined
}

/** The authored row a tab stands for (CK-04): a desk tab's row is the one
 *  whose target is that desk. Only search rows carry verbs; navigation
 *  rows are destinations alone. */
const authoredRowOfTab = (
  context: TendBoardContext,
  tab: string,
): ContextSearchRow | undefined => {
  const search = context.presentation?.search
  if (search === undefined) return undefined
  for (const section of search) {
    for (const row of section.rows) {
      const target = "session" in row.target ? sessionDeskTab(context.id, row.target.session) : deskTab(context.id, row.target.desk)
      if (target === tab) return row
    }
  }
  return undefined
}

export const paletteSections = (
  rawQuery: string,
  world: PaletteWorld,
): readonly PaletteSectionModel[] => {
  const query = rawQuery.trim()
  const score = searchScorer(query)
  /* Navigation is authored explicitly; the draw remains opaque. */
  const worlds = world.contexts.map((context) => ({ context, navigation: context.presentation?.navigation }))
  /* Verbs (CK-04), the focused thing's: the session's menu list, the same
     data the ⋯ draws (menus.ts — a submenu verb has no row here); then the
     authored row the focused pane holds, its own presses ('Stop fixing'
     over '#3467 …', decided by the context's view, never invented here);
     then the pane's tabs. Each row names its subject in the sub, so
     'Archive' is never a bare word. Built only once a word is typed: at
     rest the section is not drawn (see `ranked`). */
  const verbsOf = (): PaletteEntry[] => {
    const focusedSession = world.session ?? null
    const held = focusedSession === null ? undefined : heldSession(world.contexts, focusedSession.id)
    const sessionVerbRows: PaletteEntry[] = held === undefined || focusedSession === null ? [] : sessionVerbs(focusedSession.menu)
      .filter((verb) => verb.submenu !== true)
      .map((verb) => ({
        id: `verb-${verb.verb}`,
        icon: "leaf" as const,
        label: verb.label,
        sub: held.displayName.length > 0 ? held.displayName : held.id,
        ...(verb.kbd === undefined ? {} : { kbd: verb.kbd }),
        state: sessionState(held),
        subjectSub: true as const,
        run: { kind: "session-verb" as const, sessionId: held.id, verb: verb.verb },
      }))
    const focusedTab = world.tab ?? null
    const rowVerbRows: PaletteEntry[] = focusedTab === null ? [] : world.contexts.flatMap((context) => {
      const row = authoredRowOfTab(context, focusedTab)
      if (row === undefined) return []
      return (row.verbs ?? []).map((verb) => ({
        id: `verb-${context.id}-${row.id}-${verb.id}`,
        icon: contextIcon(context),
        label: verb.label,
        sub: row.title,
        ...(row.state === undefined ? {} : { state: row.state }),
        subjectSub: true as const,
        run: { kind: "action" as const, contextId: context.id, action: verb.action, bare: true, input: verb.input ?? {} },
      }))
    })
    /* The tab's close block, the menu's list verbatim (a verb it dims stays
       printed, dimmed — ledger 249); the sub is the tab it acts around, or
       the item's own title where the menu gives one. */
    const pane = world.panes[world.focused]
    const tabClose = world.tabClose ?? null
    const tabVerbRows: PaletteEntry[] = tabClose === null ? [] : tabCloseVerbs(tabClose).map((verb) => ({
      id: `tab-${verb.verb}`,
      icon: "x" as const,
      label: verb.label,
      sub: verb.title ?? pane?.label ?? "",
      ...(verb.kbd === undefined ? {} : { kbd: verb.kbd }),
      ...(verb.disabled ? { disabled: true } : {}),
      keywords: ["tab", "pane"],
      subjectSub: true as const,
      run: { kind: "tab-verb" as const, verb: verb.verb },
    }))
    return [...sessionVerbRows, ...rowVerbRows, ...tabVerbRows]
  }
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
          /* The literal display name labels the session; M6's sub is
             'Workers · needs you · 41m' (ledger 254). */
          const state = sessionState(session)
          const age = session.createdAt === undefined ? undefined : ageOf(session.createdAt, world.now ?? Date.now())
          return {
            id: `session-${session.id}`,
            icon: "leaf" as const,
            label: session.displayName.length > 0 ? session.displayName : session.id,
            sub: authoredSub({ subtitle: session.subtitle, state, age }, contextLabel(context, world.contexts) ?? context.title),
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
      rows: section.rows.map((row): PaletteEntry => {
        const targetSessionId = "session" in row.target ? row.target.session : undefined
        const targetSession = targetSessionId === undefined
          ? undefined
          : context.sessions.find((session) => session.id === targetSessionId)
        const subtitle = "subtitle" in row && typeof row.subtitle === "string"
          ? row.subtitle
          : targetSession?.subtitle
        return ({
        id: `item-${context.id}-${row.id}`, icon: contextIcon(context), label: row.title,
        /* The row's sub says its state and age (CK-03), as a session row's does. */
        sub: authoredSub({ ...row, ...(subtitle === undefined ? {} : { subtitle }) }, context.title),
        ...("keywords" in row ? { keywords: row.keywords } : {}),
        ...("preview" in row ? { preview: row.preview } : {}),
        ...(row.state === undefined ? {} : { state: row.state }),
        run: { kind: "open", tab: "session" in row.target ? sessionDeskTab(context.id, row.target.session) : deskTab(context.id, row.target.desk) },
        })
      }),
    })))
  /* Needs you (L1), across contexts: the author's rows that say `needs`
     wherever a context publishes rows, and the sessions the core reads as
     needs where it publishes none. A row here leaves its home section, so
     it is drawn once. */
  const needsYou: PaletteEntry[] = [
    ...sessions.filter(isNeedsYou),
    ...authored.flatMap((list) => list.rows.filter(isNeedsYou)),
  ]
  const drawnAsNeedsYou = new Set(needsYou.map((row) => row.id))
  const isDrawnAtHome = (row: PaletteEntry): boolean => !drawnAsNeedsYou.has(row.id)
  /* A context a session owns is listed under its owner's name — `Extract ›
     Review` — never as a context of its own; with its owner gone from the
     snapshot it is not listed at all, as the sidebar draws nothing of it. */
  const pages: PaletteEntry[] = world.contexts.flatMap((context) => {
    const label = contextLabel(context, world.contexts)
    return label === undefined ? [] : [{
      id: `page-${context.id}`,
      icon: contextIcon(context),
      label,
      sub: sessionCount(context.sessions.length),
      run: { kind: "open" as const, tab: pageTab(context.id) },
    }]
  })
  /* A section carries its best row's score (CK-01): with a word typed, the
     sections rank by it, so a context or action whose title IS the query —
     the scorer's exact tier, then its prefix tier, each above any contains
     or metadata match — sorts first; ties keep the authored order. Rows are
     scored exactly as before; only the sections move. */
  const section = (label: string, rows: readonly PaletteEntry[]): PaletteSectionModel & { readonly best: number } => {
    if (query.length === 0) return { label, rows: rows.slice(0, ROWS_PER_SECTION), best: 0 }
    const scored = rows.map((row) => ({ row, score: score(row.label, row.subjectSub === true ? undefined : row.sub, row.keywords) }))
      .filter((entry): entry is { row: PaletteEntry; score: number } => entry.score !== null)
      .sort((a, b) => b.score - a.score)
    return { label, rows: scored.slice(0, ROWS_PER_SECTION).map(({ row }) => row), best: scored[0]?.score ?? 0 }
  }
  /* Verbs answer a typed word and stand first in the fixed order (CK-04):
     a typed verb that ties with a row's title — 'arch' against Archive and
     a session named 'Archive old logs' — keeps the verb on top. At rest
     (the Home page, nothing typed) the index is the board's, not the
     focused thing's menu. */
  const ranked = [
    ...(query.length === 0 ? [] : [section("Verbs", verbsOf())]),
    section("Actions", actions),
    section("Sessions", sessions.filter(isDrawnAtHome)),
    ...authored.map(({ label, rows }) => section(label, rows.filter(isDrawnAtHome))),
    section("Contexts", pages),
  ].filter((entry) => entry.rows.length > 0)
  /* At rest (Home tab, nothing typed) the fixed order stands: Actions ›
     Sessions › authored lists › Contexts. */
  if (query.length > 0) ranked.sort((a, b) => b.best - a.best)
  /* Needs you stands first, typed or not, and only while it has rows. */
  const first = section("Needs you", needsYou)
  return [...(first.rows.length === 0 ? [] : [first]), ...ranked].map(({ label, rows }) => ({ label, rows }))
}

const isNeedsYou = (row: PaletteEntry): boolean => row.state === "needs"

/** What ⌘K calls a context: its title; `<owner> › <title>` for one a
 *  session owns; nothing for an owned context whose owner has left. */
export const contextLabel = (context: TendBoardContext, contexts: readonly TendBoardContext[]): string | undefined => {
  if (!isOwnedContext(context)) return context.title
  const owner = ownerOf(context, contexts)
  if (owner === undefined) return undefined
  return `${owner.displayName.length > 0 ? owner.displayName : owner.id} › ${context.title}`
}
