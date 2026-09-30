/**
 * The archive, read whole (h6): archived sessions and closed boards, and
 * the archive actions in flight. A hook so the Archive page and the phone's
 * drawer read the same list the same way.
 */

import { useCallback, useEffect, useRef, useState } from "react"

import type { TendBoardSnapshot, TendClientPort } from "../../../protocol/src/client"

export type ArchiveRow =
  | { readonly kind: "session"; readonly key: string; readonly stationId: string; readonly id: string; readonly title: string; readonly subtitle?: string }
  | { readonly kind: "board"; readonly key: string; readonly sessionId: string; readonly boardId: string; readonly title: string; readonly owner: string }

export type ArchiveSessionRow = Extract<ArchiveRow, { readonly kind: "session" }>

export type ArchiveSurface =
  | { readonly phase: "loading" }
  | { readonly phase: "failed"; readonly message: string }
  | {
      readonly phase: "ready"
      readonly rows: readonly ArchiveRow[]
      readonly restoring: string | null
      readonly deleting: string | null
      readonly clearing: boolean
      /** The machines whose archives could not be read: the rows are the
       *  reachable ones; each prints as a banner with Retry (h8). */
      readonly unreachable: readonly { readonly machineId: string; readonly detail: string }[]
    }

const speakable = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message.length > 0 ? error.message : fallback

/** What a refused verb leaves behind. The stamp moves with it (ledger 300,
 *  5): a listing that was already in the air when the verb refused belongs
 *  to the page before the refusal, and must not land on top of its sentence
 *  with a clean "ready". */
const failedBy = (error: unknown, fallback: string): ArchiveSurface => ({
  phase: "failed",
  message: speakable(error, fallback),
})

export const useArchive = (client: TendClientPort, snapshot: TendBoardSnapshot | undefined) => {
  const [surface, setSurface] = useState<ArchiveSurface>({ phase: "loading" })
  const request = useRef(0)
  const owners = (snapshot?.stations ?? []).flatMap((station) =>
    station.sessions
      .filter((session) => session.conversation !== undefined)
      .map((session) => ({
        id: session.id,
        title: session.displayName.length > 0 ? session.displayName : session.id,
      })),
  )
  const ownersKey = owners.map((owner) => `${owner.id}\u0000${owner.title}`).join("\u0001")
  const read = useCallback(async (
    preservedUnreachable: readonly { readonly machineId: string; readonly detail: string }[] = [],
  ) => {
    const stamp = ++request.current
    try {
      const [listing, boardGroups] = await Promise.all([
        client.sessions.archiveListing?.() ??
          client.sessions.archived().then((sessions) => ({ sessions, unreachable: [] })),
        /* One owner's refusal (a machine out of reach) never empties the
           page: the reachable groups stand. */
        Promise.allSettled(owners.map((owner) => client.boardArchive.archived(owner.id))).then((settled) =>
          settled.flatMap((outcome) => (outcome.status === "fulfilled" ? [outcome.value] : [])),
        ),
      ])
      const { sessions, unreachable } = listing
      if (request.current !== stamp) return
      const titles = new Map(owners.map((owner) => [owner.id, owner.title]))
      const allUnreachable = new Map(
        [...unreachable, ...preservedUnreachable].map((machine) => [machine.machineId, machine]),
      )
      setSurface({
        phase: "ready",
        restoring: null,
        deleting: null,
        clearing: false,
        unreachable: [...allUnreachable.values()],
        rows: [
          ...boardGroups.flat().map((board) => ({
            kind: "board" as const,
            key: `board:${board.sessionId}:${board.boardId}`,
            sessionId: board.sessionId,
            boardId: board.boardId,
            title: board.name !== undefined && board.name.length > 0 ? board.name : board.boardId,
            owner: titles.get(board.sessionId) ?? board.sessionId,
          })),
          ...sessions.map((session) => ({
            kind: "session" as const,
            key: `session:${session.id}`,
            stationId: session.stationId,
            id: session.id,
            title: session.displayName.length > 0 ? session.displayName : session.id,
            ...(session.subtitle === undefined ? {} : { subtitle: session.subtitle }),
          })),
        ],
      })
    } catch (error) {
      if (request.current !== stamp) return
      setSurface({ phase: "failed", message: speakable(error, "Tend could not read the archive.") })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, ownersKey])
  useEffect(() => {
    void read()
  }, [read])
  const restore = (row: ArchiveRow) => {
    if (
      surface.phase !== "ready" ||
      surface.restoring !== null ||
      surface.deleting !== null ||
      surface.clearing
    ) return
    setSurface({ ...surface, restoring: row.key })
    const verb =
      row.kind === "session"
        ? client.sessions.restore(row.id)
        : client.boardArchive.restore(row.sessionId, row.boardId)
    void verb.then(() => read(), (error: unknown) => {
      request.current += 1
      setSurface(failedBy(error, "Tend could not restore this."))
    })
  }
  const remove = (row: ArchiveSessionRow) => {
    if (
      surface.phase !== "ready" ||
      surface.restoring !== null ||
      surface.deleting !== null ||
      surface.clearing
    ) return
    setSurface({ ...surface, deleting: row.key })
    void client.sessions.delete(row.id).then(() => read(), (error: unknown) => {
      request.current += 1
      setSurface(failedBy(error, "Tend could not delete this."))
    })
  }
  const clear = () => {
    if (
      surface.phase !== "ready" ||
      surface.restoring !== null ||
      surface.deleting !== null ||
      surface.clearing ||
      !surface.rows.some((row) => row.kind === "session")
    ) return
    setSurface({ ...surface, clearing: true })
    void client.sessions.deleteArchived().then(
      (answer) => read(answer.unreachable ?? []),
      (error: unknown) => {
        request.current += 1
        setSurface(failedBy(error, "Tend could not clear the archive."))
      },
    )
  }
  return { surface, read, restore, remove, clear }
}
