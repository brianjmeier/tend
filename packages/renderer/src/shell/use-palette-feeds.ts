import { useCallback, useEffect, useState } from "react"

import type { TendClientPort } from "../../../protocol/src/client"
import { NO_PALETTE_HISTORY, type PaletteHistory } from "../../../protocol/src/palette-history"
import type { PaletteArchivedSession } from "./palette-index"

type PaletteFeeds = {
  readonly history: PaletteHistory
  readonly archived: readonly PaletteArchivedSession[]
  readonly record: (entry: string, query: string) => void
}

export const usePaletteFeeds = (client: TendClientPort, open: boolean, refuse: (error: unknown) => void): PaletteFeeds => {
  const [history, setHistory] = useState<PaletteHistory>(NO_PALETTE_HISTORY)
  const readHistory = useCallback(() => {
    client.paletteHistory.read().then(setHistory, refuse)
  }, [client, refuse])
  useEffect(() => {
    if (open) readHistory()
  }, [open, readHistory])
  const [archived, setArchived] = useState<readonly PaletteArchivedSession[]>([])
  useEffect(() => {
    if (!open) {
      setArchived([])
      return
    }
    let live = true
    const listing = client.sessions.archiveListing?.().then((answer) => answer.sessions) ?? client.sessions.archived()
    void listing.then((sessions) => { if (live) setArchived(sessions) }, () => {})
    return () => { live = false }
  }, [open, client])
  const record = (entry: string, query: string) => {
    client.paletteHistory.record(entry, query).then(readHistory, refuse)
  }
  return { history, archived, record }
}
