
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { useTimers } from "../../../kit/src/clock"
import { createRideOut } from "../../../protocol/src/ride-out"
import { useMintId } from "../platform/ids"
import { restoreAndOpen } from "./restore-session"

import type { TendArchivedBy, TendArchiveRefusal, TendBoardSnapshot, TendClientPort } from "../../../protocol/src/client"

export type ArchiveRow =
  | {
      readonly kind: "session"
      readonly key: string
      readonly stationId: string
      readonly id: string
      readonly callsign: string
      readonly title: string
      readonly subtitle?: string
      readonly machine?: string
      readonly archivedAt?: string
      readonly archivedBy?: TendArchivedBy
    }
  | { readonly kind: "board"; readonly key: string; readonly sessionId: string; readonly boardId: string; readonly title: string; readonly owner: string }

export type ArchiveClearOutcome = {
  readonly summary: string
  readonly refused: readonly Pick<TendArchiveRefusal, "title" | "reason">[]
}

type Unreachable = { readonly machineId: string; readonly detail: string }

export type ArchiveSessionRow = Extract<ArchiveRow, { readonly kind: "session" }>
export type ArchiveBoardRow = Extract<ArchiveRow, { readonly kind: "board" }>

export type ArchiveSurface =
  | { readonly phase: "loading" }
  | { readonly phase: "failed"; readonly message: string }
  | {
      readonly phase: "ready"
      readonly rows: readonly ArchiveRow[]
      readonly restoring: string | null
      readonly deleting: string | null
      readonly clearing: boolean
      readonly cleared: ArchiveClearOutcome | null
      readonly unreachable: readonly Unreachable[]
    }

const speakable = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message.length > 0 ? error.message : fallback

const clearOutcomeOf = (answer: {
  readonly deleted: number
  readonly alreadyDeleting: number
  readonly refused: ArchiveClearOutcome["refused"]
}): ArchiveClearOutcome => {
  const sentences = [
    ...(answer.deleted === 0 ? [] : [`Deleted ${answer.deleted}.`]),
    ...(answer.alreadyDeleting === 0 ? [] : [`${answer.alreadyDeleting} ${answer.alreadyDeleting === 1 ? "was" : "were"} already being deleted.`]),
    ...(answer.refused.length === 0 ? [] : [`${answer.refused.length} could not be deleted:`]),
  ]
  return {
    summary: sentences.length === 0 ? "Nothing was deleted." : sentences.join(" "),
    refused: answer.refused,
  }
}

const failedBy = (error: unknown, fallback: string): ArchiveSurface => ({
  phase: "failed",
  message: speakable(error, fallback),
})

export const useArchive = (client: TendClientPort, snapshot: TendBoardSnapshot | undefined, openSession: (sessionId: string) => void) => {
  const [surface, setSurface] = useState<ArchiveSurface>({ phase: "loading" })
  const request = useRef(0)
  const timers = useTimers()
  const mintId = useMintId()
  const rideOut = useMemo(() => createRideOut({ clock: timers, mintInvocationId: mintId }), [timers, mintId])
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
    carried: { readonly unreachable: readonly Unreachable[]; readonly cleared: ArchiveClearOutcome | null } = { unreachable: [], cleared: null },
  ) => {
    const stamp = ++request.current
    try {
      const [listing, boardGroups] = await Promise.all([
        rideOut(() => client.sessions.archiveListing?.() ??
          client.sessions.archived().then((sessions) => ({ sessions, unreachable: [] }))),
        Promise.allSettled(owners.map((owner) => client.boardArchive.archived(owner.id))).then((settled) =>
          settled.flatMap((outcome) => (outcome.status === "fulfilled" ? [outcome.value] : [])),
        ),
      ])
      const { sessions, unreachable } = listing
      if (request.current !== stamp) return
      const titles = new Map(owners.map((owner) => [owner.id, owner.title]))
      const allUnreachable = new Map(
        [...unreachable, ...carried.unreachable].map((machine) => [machine.machineId, machine]),
      )
      setSurface({
        phase: "ready",
        restoring: null,
        deleting: null,
        clearing: false,
        cleared: carried.cleared,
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
            callsign: session.callsign,
            title: session.displayName.length > 0 ? session.displayName : session.id,
            ...(session.subtitle === undefined ? {} : { subtitle: session.subtitle }),
            ...(session.machine === undefined ? {} : { machine: session.machine }),
            ...(session.archivedAt === undefined ? {} : { archivedAt: session.archivedAt }),
            ...(session.archivedBy === undefined ? {} : { archivedBy: session.archivedBy }),
          })),
        ],
      })
    } catch (error) {
      if (request.current !== stamp) return
      setSurface({ phase: "failed", message: speakable(error, "Tend could not read the archive.") })
    }
  }, [client, ownersKey, rideOut])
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
        ? restoreAndOpen(client.sessions, row.id, openSession)
        : client.boardArchive.restore(row.sessionId, row.boardId)
    void verb.then(() => read(), (error: unknown) => {
      request.current += 1
      setSurface(failedBy(error, "Tend could not restore this."))
    })
  }
  const deleteBoard = (row: ArchiveBoardRow) => client.boardArchive.delete(row.sessionId, row.boardId)
  const remove = (row: ArchiveRow) => {
    if (
      surface.phase !== "ready" ||
      surface.restoring !== null ||
      surface.deleting !== null ||
      surface.clearing
    ) return
    setSurface({ ...surface, deleting: row.key })
    const verb = row.kind === "session" ? client.sessions.delete(row.id) : deleteBoard(row)
    void verb.then(() => read(), (error: unknown) => {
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
      surface.rows.length === 0
    ) return
    setSurface({ ...surface, clearing: true })
    const boards = surface.rows.filter((row): row is ArchiveBoardRow => row.kind === "board")
    const sweep = async () => {
      const answer = await client.sessions.deleteArchived()
      const boardOutcomes = await Promise.allSettled(boards.map(deleteBoard))
      const boardRefusals = boards.flatMap((board, index) => {
        const outcome = boardOutcomes[index]
        return outcome?.status === "rejected"
          ? [{ title: board.title, reason: speakable(outcome.reason, "Tend could not delete this board.") }]
          : []
      })
      return {
        unreachable: answer.unreachable ?? [],
        cleared: clearOutcomeOf({
          deleted: answer.deleted + boards.length - boardRefusals.length,
          alreadyDeleting: answer.alreadyDeleting,
          refused: [...answer.refused, ...boardRefusals],
        }),
      }
    }
    void sweep().then(
      (carried) => read(carried),
      (error: unknown) => {
        request.current += 1
        setSurface(failedBy(error, "Tend could not clear the archive."))
      },
    )
  }
  return { surface, read, restore, remove, clear }
}
