/**
 * The sidebar, read off the snapshot (h2): one section per context —
 * chevron · icon · name · machine · count · + — and rows that are
 * sessions or the navigation rows their authored view supplies.
 * Pure: a snapshot and this person's folds go in, sections come out.
 *
 * Authored navigation keeps its declared row order. The generic fallback
 * orders rows needs you, then live, then resting. A section shows up to
 * `budget` top-level rows and counts the rest as '+ N more'.
 */

import { ICONS, type IconName, type LifeState } from "../../../kit/src/index"
import type {
  TendBoardContext,
  TendBoardMachinePin,
  TendBoardSession,
  TendContextAction,
} from "../../../protocol/src/client"
import type { ViewFailureReport } from "../contexts/view-failures"
import { ageOf, childrenIndexOf } from "../sessions/subagents"
import { deskTab, sessionDeskTab } from "./tab-id"

export const SIDEBAR_ROW_BUDGET = 6
/** h2: 'up to 6 top-level rows on desktop, 4 on phone' (M2, ledger 243). */
export const PHONE_SIDEBAR_ROW_BUDGET = 4

export type SidebarRowModel = {
  /** The tab the row opens. */
  readonly tab: string
  readonly name: string
  readonly subtitle?: string
  readonly state: LifeState
  /** '5h' · '41m' — the session's age off the wire (ledger 18 a); empty
   *  for an authored row and for a record without its clock. */
  readonly age?: string
  /** The clocks, for the row's tooltip. */
  readonly title?: string
  /** The represented session, including authored desks that declare one. */
  readonly sessionId?: string
  /** shapes while the session has a board; external while it is detached. */
  readonly glyph?: "shapes" | "external"
  /** Background workers under this session, folded as indented rows (h2). */
  readonly children?: readonly SidebarRowModel[]
}

/** A context's own grouping of its rows, as the column draws it: the
 *  headers a section folds its rows under. Empty groups are not drawn —
 *  the column is narrow, and a header with nothing under it is noise. */
export type SidebarGroupModel = {
  readonly id: string
  readonly label: string
  readonly rows: readonly SidebarRowModel[]
}

export type SidebarSectionModel = {
  readonly contextId: string
  readonly title: string
  readonly icon: IconName
  readonly machine?: string
  readonly count: number
  readonly rows: readonly SidebarRowModel[]
  /** The rows filed under the context's own groups, when it publishes
   *  them (`presentation.grouping`). The flat `rows` above stay the
   *  section's order and its budget; these are the same rows, grouped. */
  readonly groups?: readonly SidebarGroupModel[]
  /** Top-level rows past the budget, folded behind '+ N more'. */
  readonly hidden: number
  /** Only a declared primary action provides a +. */
  readonly add: boolean
  readonly pending: boolean
  readonly frame: TendBoardContext["frame"]
  /** The navigation cue (UX-09, TDA-01): the context's view failed in the
   *  renderer — the dot beside the count, the sentence as its tooltip. */
  readonly cue?: { readonly state: "broken"; readonly word: string; readonly sentence: string }
  readonly open: boolean
  readonly expanded: boolean
}

export { sessionState } from "../sessions/session-state"
import { sessionState } from "../sessions/session-state"

/** The words a state prints beside its dot. */
export const stateWord = (state: LifeState): string =>
  state === "needs" ? "needs you" : state

const STATE_RANK: Readonly<Record<LifeState, number>> = {
  needs: 0,
  working: 1,
  settled: 1,
  queued: 1,
  returned: 1,
  broken: 1,
  lost: 1,
  resting: 2,
  gone: 2,
}

/** The declared icon, with a neutral fallback for missing or unknown names. */
export const contextIcon = (context: Pick<TendBoardContext, "id" | "title" | "icon">): IconName => {
  if (context.icon !== undefined && Object.hasOwn(ICONS, context.icon)) return context.icon as IconName
  return "leaf"
}

/** One LIVE child inside a session: the seat it took, when the snapshot
 *  already carries one — a worker just delegated is live with no session
 *  row yet, and the pane lists it under its supervisor all the same. */
export type InsideChild = {
  readonly sessionId: string | null
  readonly session?: TendBoardSession
}

/**
 * The children that count as 'inside' one session (ledger 119 a, 280): the
 * LIVE ones — every one the roster hangs there, seated or not. One rule for
 * the whole screen: the page's chip, the sidebar's indented rows, the
 * default view's folds and the plate's count all read this, so a child is
 * never counted by one surface and dropped by the next.
 */
export const insideOf = (
  context: Pick<TendBoardContext, "presentation" | "sessions">,
  parentSessionId: string,
): readonly InsideChild[] => {
  const tree = childrenIndexOf(context.presentation, context.sessions)
  const known = new Set(context.sessions.map((session) => session.id))
  const seated: InsideChild[] = context.sessions.flatMap((session) => {
    const child = tree.get(session.id)
    return child !== undefined && child.live && child.parent === parentSessionId && child.parent !== session.id && known.has(child.parent)
      ? [{ sessionId: session.id, session }]
      : []
  })
  /* A roster child whose seat is not on the snapshot yet (a pending
     delegation carries `sessionId: null`) is still inside its supervisor:
     the pane draws its row, so the chip counts it. */
  const waiting: InsideChild[] = (context.presentation?.relatedSessions ?? []).flatMap((related) =>
    related.parent === parentSessionId && related.live && related.parent !== related.sessionId && (related.sessionId === null || !known.has(related.sessionId))
      ? [{ sessionId: related.sessionId }]
      : [],
  )
  return [...seated, ...waiting]
}

/** The live children a surface can draw a session row for — `insideOf`
 *  without the seats the snapshot has not opened yet. */
export const insideChildrenOf = (
  context: Pick<TendBoardContext, "presentation" | "sessions">,
  parentSessionId: string,
): readonly TendBoardSession[] =>
  insideOf(context, parentSessionId).flatMap((child) => (child.session === undefined ? [] : [child.session]))

/** The context's + (ledger 177): the action it declares primary. */
export const primaryActionOf = (context: Pick<TendBoardContext, "actions">): TendContextAction | undefined =>
  context.actions?.find((action) => action.primary === true)

/** The declared primary title, or the generic session affordance. */
export const addVerbOf = (context: Pick<TendBoardContext, "id" | "title" | "icon" | "actions">): string => {
  const primary = primaryActionOf(context)
  if (primary !== undefined) return primary.title
  return "New session…"
}

/* ——— sections ——— */

export const sidebarSections = ({
  contexts,
  machinePins,
  folded,
  expanded,
  detachedSessionIds = new Set(),
  budget = SIDEBAR_ROW_BUDGET,
  now,
  viewFailures,
}: {
  readonly contexts: readonly TendBoardContext[]
  readonly machinePins: ReadonlyMap<string, TendBoardMachinePin>
  /** Sections folded shut. */
  readonly folded: ReadonlySet<string>
  /** Sections whose '+ N more' is open. */
  readonly expanded: ReadonlySet<string>
  readonly detachedSessionIds?: ReadonlySet<string>
  readonly budget?: number
  /** The clock, for the rows' ages. */
  readonly now?: number
  /** The renderer's failed views, by context: a cue only while the context
   *  still names the bundle that failed. */
  readonly viewFailures?: ReadonlyMap<string, ViewFailureReport>
}): readonly SidebarSectionModel[] =>
  contexts.map((context) => {
    const navigation = context.presentation?.navigation
    /* The wire’s parentId (and explicit presentation, for older sessions) names each
       child's parent: a live child rides under it and does not count (h2);
       a returned one leaves the tree (page 1). */
    const tree = childrenIndexOf(context.presentation, context.sessions)
    const known = new Set(context.sessions.map((session) => session.id))
    const clock = now ?? Date.now()
    const rowOf = (session: TendBoardSession): SidebarRowModel => ({
      /* One way in (DK-09): the row opens the session's own desk. */
      tab: sessionDeskTab(context.id, session.id),
      name: session.displayName.length > 0 ? session.displayName : session.id,
      ...(session.subtitle === undefined ? {} : { subtitle: session.subtitle }),
      state: sessionState(session),
      sessionId: session.id,
      ...(session.createdAt === undefined ? {} : { age: ageOf(session.createdAt, clock) }),
      ...(session.createdAt === undefined
        ? {}
        : {
            title: `since ${ageOf(session.createdAt, clock)}${session.lastActiveAt === undefined ? "" : ` · active ${ageOf(session.lastActiveAt, clock)} ago`}`,
          }),
      ...(session.conversation?.boards !== undefined && Object.keys(session.conversation.boards).length > 0
        ? { glyph: detachedSessionIds.has(session.id) ? "external" : "shapes" }
        : {}),
    })
    const isChild = (session: TendBoardSession): boolean => {
      const parent = tree.get(session.id)?.parent
      return parent !== undefined && parent !== session.id && known.has(parent)
    }
    const authoredRows: SidebarRowModel[] = (navigation?.rows ?? []).map((row) => {
      const targetSessionId = "session" in row.target ? row.target.session : undefined
      const targetSession = targetSessionId === undefined
        ? undefined
        : context.sessions.find((session) => session.id === targetSessionId)
      return {
      tab: "session" in row.target ? sessionDeskTab(context.id, row.target.session) : deskTab(context.id, row.target.desk),
      name: row.title,
      ...(row.subtitle !== undefined
        ? { subtitle: row.subtitle }
        : targetSession?.subtitle === undefined ? {} : { subtitle: targetSession.subtitle }),
      state: row.state ?? "settled",
      ...("session" in row.target ? { sessionId: row.target.session } : row.sessionId === undefined ? {} : { sessionId: row.sessionId }),
      }
    })
    const authoredIds = new Set(authoredRows.flatMap(row => row.sessionId === undefined ? [] : [row.sessionId]))
    const authoredParent = (row: SidebarRowModel): string | undefined => {
      if (row.sessionId === undefined) return undefined
      const parent = tree.get(row.sessionId)?.parent
      if (parent === undefined || !authoredIds.has(parent)) return undefined
      const seen = new Set([row.sessionId])
      let ancestor: string | undefined = parent
      while (ancestor !== undefined && authoredIds.has(ancestor)) {
        if (seen.has(ancestor)) return undefined
        seen.add(ancestor)
        ancestor = tree.get(ancestor)?.parent
      }
      return parent
    }
    const nestAuthored = (row: SidebarRowModel): SidebarRowModel => {
      if (row.sessionId === undefined) return row
      const children = authoredRows.filter(child => authoredParent(child) === row.sessionId && tree.get(child.sessionId!)?.live === true).map(nestAuthored)
      return children.length ? { ...row, children } : row
    }
    const rows: SidebarRowModel[] =
      navigation === undefined
        ? context.sessions
            .filter((session) => !isChild(session))
            .map((session) => {
              /* The same rule the page's chip and the plate count read. */
              const children = insideChildrenOf(context, session.id).map(rowOf)
              return children.length === 0 ? rowOf(session) : { ...rowOf(session), children }
            })
        : authoredRows.filter(row => authoredParent(row) === undefined).map(nestAuthored)
    const ordered = navigation === undefined
      ? [...rows].sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state])
      : rows
    const isExpanded = expanded.has(context.id)
    const shown = isExpanded ? ordered : ordered.slice(0, budget)
    /* The context's own grouping, over the rows this section is showing.
       Each group keeps the row order chosen above; a row no group names
       keeps its place after the declared groups. */
    const grouping = context.presentation?.grouping
    const groups: SidebarGroupModel[] | undefined =
      grouping === undefined
        ? undefined
        : (() => {
            /* The group a session was filed under, by the context. A session
               named twice belongs to the first group that named it. */
            const where = new Map<string, string>()
            for (const group of grouping) {
              for (const id of group.sessions) if (!where.has(id)) where.set(id, group.id)
            }
            const held = new Map(grouping.map((group) => [group.id, [] as SidebarRowModel[]]))
            const loose: SidebarRowModel[] = []
            /* Rows keep the column order chosen above while the context says
               where each one is filed. */
            for (const row of shown) {
              const group = row.sessionId === undefined ? undefined : where.get(row.sessionId)
              if (group === undefined) loose.push(row)
              else held.get(group)!.push(row)
            }
            return [
              ...grouping.flatMap((group) =>
                held.get(group.id)!.length === 0 ? [] : [{ id: group.id, label: group.label, rows: held.get(group.id)! }],
              ),
              ...(loose.length === 0 ? [] : [{ id: "", label: "", rows: loose }]),
            ]
          })()
    const pin = machinePins.get(context.id)
    return {
      contextId: context.id,
      title: context.title,
      icon: contextIcon(context),
      ...(pin === undefined ? {} : { machine: pin.pinned }),
      count: rows.length,
      rows: shown,
      ...(groups === undefined ? {} : { groups }),
      hidden: ordered.length - shown.length,
      /* Only the author declares which action opens the intake. */
      add: primaryActionOf(context) !== undefined,
      pending: context.pendingVersion !== null,
      frame: context.frame,
      ...cueOf(context, viewFailures?.get(context.id)),
      /* An empty section draws folded (page 1): there is nothing under it. */
      open: !folded.has(context.id) && rows.length > 0,
      expanded: isExpanded,
    }
  })

const cueOf = (
  context: Pick<TendBoardContext, "view">,
  failure: ViewFailureReport | undefined,
): Pick<SidebarSectionModel, "cue"> =>
  failure === undefined || context.view?.href !== failure.href
    ? {}
    : { cue: { state: "broken", word: failure.word, sentence: failure.sentence } }
