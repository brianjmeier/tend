/**
 * The person's unsent words stay the person's.
 *
 * A draft board comment rides the snapshot so it reaches every device the
 * person holds — the desk, the phone, a board open on the iPad. A stream
 * opened with a session credential (an agent's `tend board`, its
 * `tend sessions`) is not the person, so it is served the same snapshot with
 * every draft taken out. Nothing else changes: the drawing, sent comments
 * and their threads are the same for every reader.
 *
 * The projection hands back the very snapshot it was given when no board in
 * it holds a draft, and projects each upstream snapshot once however many
 * credentialed streams are open.
 */

import type { BoardsRecord } from "../../../../packages/boards/src/board-geometry"
import { withoutDraftComments } from "../../../../packages/boards/src/board-comments"
import type { WireSnapshot } from "../state/state-document"
import type { SnapshotSource } from "../state/snapshot-merge"

const holdsDraft = (boards: BoardsRecord | undefined): boolean =>
  boards !== undefined &&
  Object.values(boards).some((board) => board.comments?.some((comment) => comment.state === "draft") === true)

const withoutDrafts = (boards: BoardsRecord): BoardsRecord =>
  Object.fromEntries(Object.entries(boards).map(([id, board]) => [id, withoutDraftComments(board)]))

/** The snapshot as a hand that is not the person's reads it: no draft. */
export const withoutDraftCommentsInSnapshot = (snapshot: WireSnapshot): WireSnapshot => {
  const anywhere = snapshot.contexts.some(
    (context) =>
      holdsDraft(context.boards) ||
      context.sessions.some((session) => holdsDraft(session.conversation?.boards)),
  )
  if (!anywhere) return snapshot
  return {
    ...snapshot,
    contexts: snapshot.contexts.map((context) => ({
      ...context,
      ...(context.boards === undefined ? {} : { boards: withoutDrafts(context.boards) }),
      sessions: context.sessions.map((session) =>
        session.conversation?.boards === undefined
          ? session
          : { ...session, conversation: { ...session.conversation, boards: withoutDrafts(session.conversation.boards) } },
      ),
    })),
  }
}

/** A source for credentialed readers: the upstream, drafts taken out, one
 *  projection per upstream snapshot. */
export const withoutDraftCommentsSource = (upstream: SnapshotSource): SnapshotSource => {
  let seen: WireSnapshot | undefined
  let projected: WireSnapshot | undefined
  const project = (snapshot: WireSnapshot): WireSnapshot => {
    if (snapshot !== seen || projected === undefined) {
      seen = snapshot
      projected = withoutDraftCommentsInSnapshot(snapshot)
    }
    return projected
  }
  return {
    current: () => project(upstream.current()),
    subscribe: (subscriber) => upstream.subscribe((snapshot) => subscriber(project(snapshot))),
  }
}
