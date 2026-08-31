/**
 * The phone's walk: where it stands — Home, a context, a session's stage,
 * one whiteboard alone — how a back press lands one depth up, and how the
 * browser's history mirrors the depth so the hardware back button lands on
 * the same step (mobile §2, the responsive pass; the board companion).
 *
 * Nothing new is remembered for the first three depths: the stage's focus
 * and the workspace's current context are the desktop's own memory, read
 * back as a depth by `phoneRouteOf`. The one thing the walk owns is the
 * board opened on the phone (depth 3) and the depth its back returns to —
 * the session it came from, or straight to the context when a card's mark
 * opened it. Renderer state: a launch opens on the session, never
 * mid-drawing, and another stage (or none) drops it.
 */

import { useEffect, useMemo, useRef, useState } from "react"

import type { TendBoardContext, TendBoardSession } from "./client"
import {
  createBrowserPhoneHistory,
  historyPlanFor,
  phoneRouteOf,
  type PhoneHistoryPort,
  type PhoneRoute,
} from "./phone-route"
import { titleOf } from "./tend-ui"

export interface PhoneWalk {
  readonly route: PhoneRoute
  /** One depth up — except a board opened from a card's mark, whose back
   *  returns to the context it was pressed on. */
  readonly back: () => void
  /** Where back lands, as its label: Home from a context; the context's
   *  own name from its stage; the session's from its board. */
  readonly backLabel: string
  /** A whiteboard opened on the phone, and what its back returns to: the
   *  session's stage (2) or the context (1). */
  readonly openBoard: (boardId: string, from: 1 | 2) => void
}

export const usePhoneWalk = ({
  phone,
  focusContextId,
  focusSessionId,
  workspaceActive,
  contextsById,
  focusedContext,
  focusedSession,
  closeFocus,
  openContext,
  history: injectedHistory,
}: {
  /** Off the phone the walk is idle: depth 0, no history mirrored. */
  readonly phone: boolean
  readonly focusContextId: string | null
  readonly focusSessionId: string | null
  /** `workspace.active` — the row last tapped on Home. */
  readonly workspaceActive: string | null
  readonly contextsById: ReadonlyMap<string, TendBoardContext>
  readonly focusedContext: TendBoardContext | undefined
  readonly focusedSession: TendBoardSession | undefined
  /** Folds the stage away (depth 2 → 1). */
  readonly closeFocus: () => void
  /** Makes a context current, or none (depth 1 → 0). */
  readonly openContext: (contextId: string | null) => void
  /** The browser's history behind a port; the window's on the phone when
   *  none is injected, none off the phone. */
  readonly history?: PhoneHistoryPort
}): PhoneWalk => {
  const [board, setBoard] = useState<{
    readonly id: string
    readonly from: 1 | 2
    /** The session the board was opened on, learned from the first render
     *  that sees both — a card's mark opens the stage and the board in one
     *  press, so the focus lands a render after the board does. */
    readonly session?: string
  } | null>(null)
  /* A board stands on its session: another stage, or none, drops it. */
  useEffect(() => {
    setBoard((held) => {
      if (held === null) return held
      if (held.session === undefined) {
        return focusSessionId === null ? null : { ...held, session: focusSessionId }
      }
      return held.session === focusSessionId ? held : null
    })
  }, [focusSessionId])
  const route: PhoneRoute = phone
    ? phoneRouteOf({
        focusContextId,
        openedContextId: workspaceActive,
        contextIds: contextsById,
        /* A board the snapshot no longer holds is no depth at all. */
        boardId:
          board !== null && focusedSession?.conversation?.boards?.[board.id] !== undefined
            ? board.id
            : null,
      })
    : { depth: 0 }

  const walkBackTo = (target: number) => {
    if (route.depth <= target) return
    if (route.depth === 3) setBoard(null)
    if (route.depth >= 2 && target < 2) closeFocus()
    if (target === 0) openContext(null)
  }
  const walkBack = useRef(walkBackTo)
  walkBack.current = walkBackTo

  /* The browser's history mirrors the depth — one entry per step — so the
     hardware back button lands where the app's own back would; a pop that
     finds the app already shallower walks nothing. */
  const history = useMemo(
    () =>
      injectedHistory ?? (phone && typeof window !== "undefined" ? createBrowserPhoneHistory() : undefined),
    [injectedHistory, phone],
  )
  useEffect(() => {
    if (history === undefined) return
    const plan = historyPlanFor(route.depth, history.depth())
    if (plan.kind === "push") {
      for (const step of plan.depths) history.push(step)
    } else if (plan.kind === "go") {
      history.go(plan.delta)
    }
  }, [route.depth, history])
  useEffect(() => {
    if (history === undefined) return
    return history.onPop((popped) => walkBack.current(popped))
  }, [history])

  const backLabel =
    route.depth === 3 && board?.from === 2 && focusedSession !== undefined
      ? titleOf(focusedSession)
      : route.depth === 2 || route.depth === 3
        ? (focusedContext?.title ?? contextsById.get(route.contextId)?.title ?? route.contextId)
        : "Home"

  return {
    route,
    back: () => walkBackTo(route.depth === 3 ? (board?.from ?? 2) : route.depth - 1),
    backLabel,
    openBoard: (boardId, from) => setBoard({ id: boardId, from }),
  }
}
