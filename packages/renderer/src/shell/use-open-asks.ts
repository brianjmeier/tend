import { useCallback, useEffect, useRef, useState } from "react"

import type { TendBoardSnapshot, TendClientPort } from "../../../protocol/src/client"
import type { OpenAsksListing } from "../../../protocol/src/open-asks-wire"
import { ASK_NO_PAGE, ASK_NO_TEXT, type SessionAsk } from "../../../protocol/src/session-ask"
import { MACHINE_FILE_UNOPENABLE, openMachineFileLink } from "../platform/machine-file-links"
import { messageOf } from "../../../protocol/src/errors"

export type OpenAskRow = {
  readonly key: string
  readonly sessionId: string
  readonly sessionName: string
  readonly stationTitle: string
  readonly ask: SessionAsk
}

type Unreachable = { readonly machineId: string; readonly detail: string }

export type OpenAsksSurface =
  | { readonly phase: "loading" }
  | { readonly phase: "failed"; readonly message: string }
  | { readonly phase: "ready"; readonly rows: readonly OpenAskRow[]; readonly unreachable: readonly Unreachable[] }

export const openAskRowsOf = (listing: OpenAsksListing): OpenAskRow[] =>
  listing.hosts
    .flatMap((host) =>
      host.sessions.flatMap((session) =>
        session.asks
          .filter((ask) => ask.answer === null)
          .map((ask) => ({
            key: `${session.id}\u0000${ask.id}`,
            sessionId: session.id,
            sessionName: session.displayName.length > 0 ? session.displayName : session.id,
            stationTitle: session.stationTitle.length > 0 ? session.stationTitle : session.stationId,
            ask,
          })),
      ),
    )
    .sort((left, right) => left.ask.askedAt.localeCompare(right.ask.askedAt))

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

export const useOpenAsks = (client: TendClientPort, snapshot: TendBoardSnapshot | undefined) => {
  const [surface, setSurface] = useState<OpenAsksSurface>({ phase: "loading" })
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set())
  const [refusals, setRefusals] = useState<Readonly<Record<string, string>>>({})
  const request = useRef(0)
  const refreshKey = asksKeyOf(snapshot)
  const read = useCallback(async () => {
    const stamp = ++request.current
    try {
      const listing = await client.sessions.openAsks()
      if (request.current !== stamp) return
      setSurface({ phase: "ready", rows: openAskRowsOf(listing), unreachable: listing.unreachable })
    } catch (error) {
      if (request.current !== stamp) return
      setSurface({ phase: "failed", message: messageOf(error) })
    }
  }, [client])
  useEffect(() => {
    void read()
  }, [read, refreshKey])
  const refuse = (row: OpenAskRow, words: string | null) =>
    setRefusals((current) => {
      const { [row.key]: _held, ...rest } = current
      return words === null ? rest : { ...rest, [row.key]: words }
    })
  const unsend = (row: OpenAskRow) => setSent((current) => new Set([...current].filter((key) => key !== row.key)))
  const answer = (row: OpenAskRow, values: readonly string[]) => {
    refuse(row, null)
    setSent((current) => new Set([...current, row.key]))
    void client.sessions.answerAsk(row.sessionId, { ask: row.ask.id, values: [...values], source: { kind: "verb" } }).then(
      () => read().then(() => unsend(row)),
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
  const shown: OpenAsksSurface = surface.phase === "ready" ? { ...surface, rows: surface.rows.filter((row) => !sent.has(row.key)) } : surface
  return { surface: shown, refusals, read, answer, openPage, openText, refuse }
}
