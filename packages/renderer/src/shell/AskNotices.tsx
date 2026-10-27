import { useEffect, useRef, useState } from "react"

import { Suggestion } from "../../../kit/src/overlays"
import { Chip } from "../../../kit/src/primitives"
import type { OpenAsksListing } from "../../../protocol/src/open-asks-wire"
import type { AskNote, AskNotifierPort, WindowFocusPort } from "../platform/ask-notifier"
import { openAskRowsOf, type OpenAskRow } from "./use-open-asks"

type AskNotice =
  | { readonly kind: "one"; readonly key: string; readonly row: OpenAskRow }
  | { readonly kind: "many"; readonly key: string; readonly rows: readonly OpenAskRow[] }

const firstLineOf = (row: OpenAskRow): string => (row.ask.questions[0]?.question ?? row.ask.context).split("\n")[0] ?? ""

export const askNoteOf = (row: OpenAskRow): AskNote => ({
  title: row.sessionName,
  body: row.ask.wait.waits ? `Waiting: ${firstLineOf(row)}` : firstLineOf(row),
})

const noticeOf = (rows: readonly OpenAskRow[]): AskNotice => {
  const [only] = rows
  if (rows.length === 1 && only !== undefined) return { kind: "one", key: only.key, row: only }
  return { kind: "many", key: rows.map((row) => row.key).join("\n"), rows }
}

const noticeKeys = (notice: AskNotice): readonly string[] => (notice.kind === "one" ? [notice.key] : notice.rows.map((row) => row.key))

export function AskNotices({
  readAsks,
  refreshKey,
  connected,
  inView,
  notifier,
  focus,
  onOpenSession,
  onOpenQuestions,
}: {
  readonly readAsks: () => Promise<OpenAsksListing>
  readonly refreshKey: string
  readonly connected: boolean
  readonly inView: ReadonlySet<string>
  readonly notifier: AskNotifierPort
  readonly focus: WindowFocusPort
  readonly onOpenSession: (sessionId: string) => void
  readonly onOpenQuestions: () => void
}) {
  const [notices, setNotices] = useState<readonly AskNotice[]>([])
  const seen = useRef<ReadonlySet<string> | null>(null)
  const away = useRef<readonly OpenAskRow[]>([])
  const request = useRef(0)
  const latest = useRef({ inView, notifier, focus, onOpenSession, onOpenQuestions })
  latest.current = { inView, notifier, focus, onOpenSession, onOpenQuestions }

  const drop = (keys: readonly string[]) =>
    setNotices((current) => current.filter((notice) => !noticeKeys(notice).some((key) => keys.includes(key))))

  useEffect(() => {
    const stamp = ++request.current
    if (!connected) {
      seen.current = null
      return
    }
    readAsks().then(
      (listing) => {
        if (request.current !== stamp) return
        const rows = openAskRowsOf(listing)
        const before = seen.current
        seen.current = new Set(rows.map((row) => row.key))
        if (before === null) return
        const now = latest.current
        const fresh = rows.filter((row) => !before.has(row.key) && !now.inView.has(row.sessionId))
        if (fresh.length === 0) return
        setNotices((current) => [...current, noticeOf(fresh)])
        if (now.focus.focused()) return
        away.current = [...away.current, ...fresh]
        for (const row of fresh) void now.notifier.notify(askNoteOf(row)).catch(() => {})
      },
      () => {},
    )
  }, [readAsks, refreshKey, connected])

  useEffect(
    () =>
      focus.onFocus(() => {
        const held = away.current
        away.current = []
        const [only] = held
        if (only === undefined) return
        if (held.length === 1) latest.current.onOpenSession(only.sessionId)
        else latest.current.onOpenQuestions()
        drop(held.map((row) => row.key))
      }),
    [focus],
  )

  return notices.map((notice) => {
    const open = () => {
      if (notice.kind === "one") onOpenSession(notice.row.sessionId)
      else onOpenQuestions()
      drop(noticeKeys(notice))
    }
    const waits = notice.kind === "one" ? notice.row.ask.wait.waits : notice.rows.some((row) => row.ask.wait.waits)
    return (
      <div key={notice.key} data-ask-notice="" className="max-w-full">
        <Suggestion
          rest
          staysOnPress
          {...(waits ? { ttl: null } : {})}
          dismissLabel="Dismiss"
          action={{ label: "Open", icon: "arrow_ur", onPress: open }}
          onDismiss={() => drop(noticeKeys(notice))}
        >
          {notice.kind === "one" ? (
            <>
              <span className="mr-2 font-medium">{notice.row.sessionName}</span>
              <span className="mr-2">{firstLineOf(notice.row)}</span>
            </>
          ) : (
            <span className="mr-2">{`${notice.rows.length} new questions`}</span>
          )}
          {waits ? <Chip tone="amber">waiting</Chip> : null}
        </Suggestion>
      </div>
    )
  })
}
