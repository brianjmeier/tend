import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { isRefused, isWaits, type Client } from "../../../../packages/client/src/index"
import type { ArchivedLine, Cursor, TendyId } from "../../../../packages/protocol/src/index"
import { endedWords, NOT_KEPT } from "../../../../packages/view/src/archive"
import type { Data } from "../../../../packages/view/src/index"
import { Press } from "../kit/primitives"
import { outcomeOf } from "../outcome"
import { NO_BACK, TranscriptView } from "../transcript/transcript"
import type { NameOf } from "../transcript/rows"
import type { ViewerClock } from "../transcript/turn-time"
import { WholesContext, type Wholes } from "../transcript/wholes"
import { history, HISTORY_BYTES, type Merged } from "./history"
import { NO_HISTORY, type HistoryView } from "./live"
import type { Transcript } from "./transcript"

type Read = { readonly transcript: Transcript; readonly history: HistoryView }

const READING: Read = { transcript: { kind: "reading" }, history: NO_HISTORY }

const waitsWords = (machine: string): string => `The conversation waits for the link to ${machine}.`

export const useEndedTranscript = (client: Client, tendy: TendyId) => {
  const held = useMemo(() => history(HISTORY_BYTES), [client, tendy])
  const [read, setRead] = useState<Read>(READING)
  const loading = useRef(false)
  const note = useRef<string | null>(null)
  const shown = useCallback((loadingNow: boolean): Read => {
    const navigation = held.navigation()
    return { transcript: { kind: "read", rows: held.rows() }, history: { earlier: navigation.earlier !== null, gaps: navigation.gaps, loading: loadingNow, note: note.current } }
  }, [held])
  const kept = (merged: Merged): void => {
    if (merged.kind === "full") note.current = merged.why
  }
  useEffect(() => {
    let mounted = true
    setRead(READING)
    void client.call("tendies.transcript", { tendy, at: null }).then((called) => {
      if (!mounted) return
      if (isRefused(called)) return setRead({ transcript: { kind: "refused", why: called.why }, history: NO_HISTORY })
      if (isWaits(called)) return setRead({ transcript: { kind: "refused", why: waitsWords(called.machine) }, history: NO_HISTORY })
      held.merge(called.rows, "newest")
      setRead(shown(false))
    })
    return () => {
      mounted = false
    }
  }, [client, tendy, held, shown])
  const ask = async (cursor: Cursor): Promise<void> => {
    if (loading.current) return
    loading.current = true
    note.current = null
    setRead(shown(true))
    const called = await client.call("tendies.transcript", { tendy, at: cursor })
    loading.current = false
    if (isRefused(called)) note.current = `Earlier messages could not be read: ${called.why}`
    else if (isWaits(called)) note.current = `Earlier messages wait for the link to ${called.machine}.`
    else kept(held.merge(called.rows, "asked"))
    setRead(shown(false))
  }
  return {
    ...read,
    earlier: async () => {
      const cursor = held.navigation().earlier
      if (cursor !== null) await ask(cursor)
    },
    gap: (after: number) => ask({ kind: "after", row: after }),
    pin: (seen: readonly number[]) => held.pin(seen),
  }
}

export type EndedTalkProps = {
  readonly client: Client
  readonly line: ArchivedLine
  readonly data: Data
  readonly now: number
  readonly viewer: ViewerClock
  readonly onRestore: () => void
}

export function EndedTalk({ client, line, data, now, viewer, onRestore }: EndedTalkProps) {
  const { transcript, history: paged, earlier, gap, pin } = useEndedTranscript(client, line.id)
  const wholes = useMemo((): Wholes => ({
    read: async (row, part, from) => {
      const outcome = outcomeOf(await client.call("tendies.whole", { tendy: line.id, row, part, from }))
      return outcome.kind === "answer" ? { kind: "read", segment: outcome.answer } : { kind: "refused", why: outcome.why }
    },
  }), [client, line.id])
  const nameOf: NameOf = (hand) => data.tendies.find((each) => each.id === hand.tendy)?.name ?? hand.tendy
  return (
    <section aria-label={`Conversation with ${line.name}, ended`} className="relative flex min-h-0 min-w-0 flex-1 flex-col" data-conversation-surface="" data-ended="">
      <WholesContext.Provider value={wholes}>
        <TranscriptView label={`Transcript with ${line.name}`} transcript={transcript} open={[]} interrupted={false} mine={[]} nameOf={nameOf} now={now} viewer={viewer} paging={{ history: paged, earlier, gap, pin }} back={NO_BACK} />
      </WholesContext.Provider>
      <div className="flex-none px-5 pb-4" data-composer-column="">
        <div className="mx-auto flex w-full max-w-[800px] items-center gap-3 border-t border-line pt-3" data-ended-line="">
          <p role="status" className="m-0 min-w-0 flex-1 text-meta text-muted">
            {endedWords(line, data, now)}
          </p>
          {line.kept ? (
            <Press kind="quiet" icon="restore" onClick={onRestore}>
              Restore
            </Press>
          ) : (
            <span className="flex-none text-meta text-faint">{NOT_KEPT}</span>
          )}
        </div>
      </div>
    </section>
  )
}

export function EndedOr({ client, tendy, gone, shown }: { readonly client: Client; readonly tendy: TendyId; readonly gone: ReactNode; readonly shown: (line: ArchivedLine) => ReactNode }) {
  const [found, setFound] = useState<{ readonly kind: "reading" } | { readonly kind: "read"; readonly line: ArchivedLine | null }>({ kind: "reading" })
  useEffect(() => {
    let mounted = true
    void client.call("tendies.archived", {}).then((called) => {
      const outcome = outcomeOf(called)
      if (mounted) setFound({ kind: "read", line: outcome.kind === "answer" ? (outcome.answer.find((one) => one.id === tendy) ?? null) : null })
    })
    return () => {
      mounted = false
    }
  }, [client, tendy])
  if (found.kind === "reading") return null
  return found.line === null ? gone : shown(found.line)
}
