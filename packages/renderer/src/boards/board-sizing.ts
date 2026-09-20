/**
 * How much of the row a context earns.
 *
 * The board cannot see inside a context's region — an authored view's rows
 * are the context's own drawing (§8), and Tend never looks inside a draw —
 * so a column's width cannot be bought with content. It is bought with the
 * two facts the snapshot carries about a context's own weight, and with
 * nothing else:
 *
 *   - how many of its sessions are ALIVE. Live work is the one honest
 *     "there is something here right now"; a served view, a pending
 *     version, a long resting history are all facts about the context's
 *     files or its past, not about what it is holding.
 *   - whether the machine holding it can be reached — the frame's
 *     `reconnecting` kind, the one condition `snapshot-merge` mints from
 *     `machineUnreachableMessage`.
 *
 * What this cannot express: density. Six resting cards and one resting card
 * are the same width here, because the shell can count sessions and cannot
 * count an authored draw's rows. Nothing in this file guesses at the
 * difference.
 */

import type { TendBoardStation } from "../../../protocol/src/client"

/** Sessions of this context that are running now. */
export const liveSessionsOf = (context: TendBoardStation): number =>
  context.sessions.filter((session) => session.alive).length

/**
 * Tend cannot reach the machine this context is held on. `reconnecting` is
 * the only frame that says so, and it says nothing else — the detail is the
 * unreachable sentence, which the pin's own dimming replaces.
 */
export const isUnreachable = (context: TendBoardStation): boolean =>
  context.frame?.kind === "reconnecting"

/**
 * A context with nothing left to draw: its machine is out of reach and
 * nothing of it is running, so every card it could show is a card nobody
 * can act on. It gives the column back and stands as its name and its
 * dimmed pin. A machine that drops while sessions are still alive is NOT
 * this — live work keeps its column, because losing sight of a machine must
 * never hide the work standing on it.
 */
export const isStubContext = (context: TendBoardStation): boolean =>
  isUnreachable(context) && liveSessionsOf(context) === 0

export type ColumnWidth = "stub" | "wide" | "standard"

/** The width this context earns, by the signals above. */
export const columnWidthOf = (context: TendBoardStation): ColumnWidth =>
  isStubContext(context)
    ? "stub"
    : liveSessionsOf(context) > 0
      ? "wide"
      : "standard"

