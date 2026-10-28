import { useCallback, useEffect, useRef, useState } from "react"

import type { TendBoardSnapshot, TendClientPort } from "../../../protocol/src/client"
import type { OpenAsksListing } from "../../../protocol/src/open-asks-wire"
import { ASK_NO_PAGE, ASK_NO_TEXT, askDraftable, type SessionAsk } from "../../../protocol/src/session-ask"
import { useMintId } from "../platform/ids"
import { MACHINE_FILE_UNOPENABLE, openMachineFileLink } from "../platform/machine-file-links"
import { messageOf } from "../../../protocol/src/errors"
import { useTimers } from "../../../kit/src/index"

export type OpenAskRow = {
  readonly key: string
  readonly machine: string
  readonly machineName: string
  readonly sessionId: string
  readonly sessionName: string
  readonly stationTitle: string
  readonly ask: SessionAsk
  readonly board: { readonly id: string; readonly name: string } | null
  readonly drafted: boolean
}

export type UnreachableAsks = { readonly machineId: string; readonly detail: string; readonly rows: readonly OpenAskRow[] }

export type OpenAsksStale = { readonly message: string; readonly readAt: number }

export type OpenAsksSurface =
  | { readonly phase: "loading" }
  | { readonly phase: "failed"; readonly message: string }
  | {
      readonly phase: "ready"
      readonly rows: readonly OpenAskRow[]
      readonly unreachable: readonly UnreachableAsks[]
      readonly stale: OpenAsksStale | null
    }

export type AskDraft = { readonly chosen: readonly string[]; readonly own: readonly string[] }

export const blankDraftOf = (ask: SessionAsk): AskDraft => ({ chosen: ask.questions.map(() => ""), own: ask.questions.map(() => "") })

export const THIS_MACHINE = "this machine"

export const openAskRowsOf = (listing: OpenAsksListing): OpenAskRow[] =>
  listing.hosts
    .flatMap((host) =>
      host.sessions.flatMap((session) =>
        session.asks
          .filter((ask) => ask.answer === null)
          .map((ask) => ({
            key: `${session.id}\u0000${ask.id}`,
            machine: host.machine,
            machineName: host.local ? THIS_MACHINE : host.machine,
            sessionId: session.id,
            sessionName: session.displayName.length > 0 ? session.displayName : session.id,
            stationTitle: session.stationTitle.length > 0 ? session.stationTitle : session.stationId,
            ask,
            board: host.local && session.board !== null && askDraftable(ask) ? { id: session.board.id, name: session.board.name } : null,
            drafted: host.local && session.board !== null && session.board.drafted.includes(ask.id),
          })),
      ),
    )
    .sort(oldestFirst)

export type AskSort = "oldest" | "newest" | "waiting" | "session"

export type AskSession = { readonly sessionId: string; readonly sessionName: string; readonly stationTitle: string; readonly machineName: string }

export type AskGroup = { readonly sessionId: string; readonly sessionName: string; readonly rows: readonly OpenAskRow[] }

function oldestFirst(left: OpenAskRow, right: OpenAskRow): number {
  return left.ask.askedAt.localeCompare(right.ask.askedAt)
}

const ASK_ORDERS: Readonly<Record<AskSort, (left: OpenAskRow, right: OpenAskRow) => number>> = {
  oldest: oldestFirst,
  newest: (left, right) => oldestFirst(right, left),
  waiting: (left, right) => Number(right.ask.wait.waits) - Number(left.ask.wait.waits) || oldestFirst(left, right),
  session: (left, right) => left.sessionName.localeCompare(right.sessionName) || oldestFirst(left, right),
}

export const sortAsks = (rows: readonly OpenAskRow[], sort: AskSort): OpenAskRow[] => [...rows].sort(ASK_ORDERS[sort])

export const groupAsksBySession = (rows: readonly OpenAskRow[]): AskGroup[] => {
  const groups = new Map<string, { sessionId: string; sessionName: string; rows: OpenAskRow[] }>()
  for (const row of rows) {
    const group = groups.get(row.sessionId) ?? { sessionId: row.sessionId, sessionName: row.sessionName, rows: [] }
    group.rows.push(row)
    groups.set(row.sessionId, group)
  }
  return [...groups.values()]
}

export const askSessionsOf = (rows: readonly OpenAskRow[]): AskSession[] =>
  groupAsksBySession(rows)
    .map(({ sessionId, sessionName, rows: [first] }) => ({ sessionId, sessionName, stationTitle: first!.stationTitle, machineName: first!.machineName }))
    .sort((left, right) => left.sessionName.localeCompare(right.sessionName) || left.machineName.localeCompare(right.machineName))

export const openAskCountsOf = (snapshot: TendBoardSnapshot | undefined): { readonly open: number; readonly waiting: number } =>
  (snapshot?.stations ?? []).reduce(
    (total, station) =>
      station.sessions.reduce(
        (sum, session) => ({
          open: sum.open + (session.conversation?.asks.open ?? 0),
          waiting: sum.waiting + (session.conversation?.asks.waiting ?? 0),
        }),
        total,
      ),
    { open: 0, waiting: 0 },
  )

export const asksKeyOf = (snapshot: TendBoardSnapshot | undefined): string =>
  (snapshot?.stations ?? [])
    .flatMap((station) => station.sessions.map((session) => `${session.id}:${session.conversation?.asks.open ?? 0}`))
    .join(" ")

type Readable = Extract<OpenAsksSurface, { readonly phase: "ready" }>

const keptRowsOf = (surface: OpenAsksSurface): readonly OpenAskRow[] =>
  surface.phase === "ready" ? [...surface.rows, ...surface.unreachable.flatMap((machine) => machine.rows)] : []

export const readSurfaceOf = (previous: OpenAsksSurface, listing: OpenAsksListing): Readable => {
  const earlier = keptRowsOf(previous)
  return {
    phase: "ready",
    rows: openAskRowsOf(listing),
    unreachable: listing.unreachable.map((machine) => ({ ...machine, rows: earlier.filter((row) => row.machine === machine.machineId) })),
    stale: null,
  }
}

export const failedSurfaceOf = (previous: OpenAsksSurface, message: string, readAt: number): OpenAsksSurface =>
  previous.phase === "ready" ? { ...previous, stale: { message, readAt } } : { phase: "failed", message }

export const useOpenAsks = (client: TendClientPort, snapshot: TendBoardSnapshot | undefined) => {
  const timers = useTimers()
  const mint = useMintId()
  const [surface, setSurface] = useState<OpenAsksSurface>({ phase: "loading" })
  const [drafts, setDrafts] = useState<Readonly<Record<string, AskDraft>>>({})
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set())
  const [refusals, setRefusals] = useState<Readonly<Record<string, string>>>({})
  const request = useRef(0)
  const surfaceRef = useRef<OpenAsksSurface>(surface)
  const lastReadAt = useRef(0)
  const refreshKey = asksKeyOf(snapshot)
  const read = useCallback(async () => {
    const stamp = ++request.current
    try {
      const listing = await client.sessions.openAsks()
      if (request.current !== stamp) return
      const next = readSurfaceOf(surfaceRef.current, listing)
      surfaceRef.current = next
      lastReadAt.current = timers.now()
      setSurface(next)
      const open = new Set(keptRowsOf(next).map((row) => row.key))
      setDrafts((current) => Object.fromEntries(Object.entries(current).filter(([key]) => open.has(key))))
    } catch (error) {
      if (request.current !== stamp) return
      const next = failedSurfaceOf(surfaceRef.current, messageOf(error), lastReadAt.current)
      surfaceRef.current = next
      setSurface(next)
    }
  }, [client, timers])
  useEffect(() => {
    void read()
  }, [read, refreshKey])
  const refuse = (row: OpenAskRow, words: string | null) =>
    setRefusals((current) => {
      const { [row.key]: _held, ...rest } = current
      return words === null ? rest : { ...rest, [row.key]: words }
    })
  const draftOf = (row: OpenAskRow): AskDraft => drafts[row.key] ?? blankDraftOf(row.ask)
  const setDraft = (row: OpenAskRow, draft: AskDraft) => setDrafts((current) => ({ ...current, [row.key]: draft }))
  const forget = (row: OpenAskRow) =>
    setDrafts((current) => {
      const { [row.key]: _sent, ...rest } = current
      return rest
    })
  const unsend = (row: OpenAskRow) => setSent((current) => new Set([...current].filter((key) => key !== row.key)))
  const draftOnBoard = (row: OpenAskRow, board: NonNullable<OpenAskRow["board"]>, values: readonly string[]) => {
    refuse(row, null)
    void client.boardComments.draft({ session: row.sessionId, board: board.id, answer: { ask: row.ask.id, values: [...values] } }, mint()).then(
      () => {
        forget(row)
        return read()
      },
      (error: unknown) => refuse(row, messageOf(error)),
    )
  }
  const sendFrom = (row: OpenAskRow) => {
    if (row.board === null) return
    refuse(row, null)
    void client.boardComments.send({ session: row.sessionId, board: row.board.id, to: row.sessionId }, mint()).then(
      (answer) => {
        if (answer.kept.length > 0) refuse(row, answer.kept.map((entry) => entry.detail).join(" "))
        return read()
      },
      (error: unknown) => refuse(row, messageOf(error)),
    )
  }
  const answer = (row: OpenAskRow, values: readonly string[]) => {
    if (row.board !== null) {
      draftOnBoard(row, row.board, values)
      return
    }
    refuse(row, null)
    setSent((current) => new Set([...current, row.key]))
    void client.sessions.answerAsk(row.sessionId, { ask: row.ask.id, values: [...values], source: { kind: "verb" } }).then(
      () => {
        forget(row)
        return read().then(() => unsend(row))
      },
      (error: unknown) => {
        unsend(row)
        refuse(row, messageOf(error))
      },
    )
  }
  const openPage = (row: OpenAskRow, open: (url: string) => void) => {
    refuse(row, null)
    void client.sessions.askOpen(row.sessionId, row.ask.id, null).then(
      (opened) => ("url" in opened ? open(opened.url) : refuse(row, ASK_NO_PAGE)),
      (error: unknown) => refuse(row, messageOf(error)),
    )
  }
  const openText = (row: OpenAskRow, field: string) => {
    refuse(row, null)
    void client.sessions.askOpen(row.sessionId, row.ask.id, field).then(
      (opened) => {
        if (!("file" in opened)) refuse(row, ASK_NO_TEXT)
        else if (!openMachineFileLink(opened.file, (words) => refuse(row, words))) refuse(row, MACHINE_FILE_UNOPENABLE)
      },
      (error: unknown) => refuse(row, messageOf(error)),
    )
  }
  const unsent = (rows: readonly OpenAskRow[]) => rows.filter((row) => !sent.has(row.key))
  const shown: OpenAsksSurface =
    surface.phase === "ready"
      ? { ...surface, rows: unsent(surface.rows), unreachable: surface.unreachable.map((machine) => ({ ...machine, rows: unsent(machine.rows) })) }
      : surface
  return { surface: shown, refusals, read, answer, sendFrom, openPage, openText, refuse, draftOf, setDraft }
}
