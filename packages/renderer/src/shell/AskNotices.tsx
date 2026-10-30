import { useEffect, useRef, useState } from "react"

import { Suggestion } from "../../../kit/src/overlays"
import { Chip } from "../../../kit/src/primitives"
import type { OpenAsksListing } from "../../../protocol/src/open-asks-wire"
import type { AskNote, AskNotifierPort, WindowFocusPort } from "../platform/ask-notifier"
import { askKeyOf, openAskRowsOf, type OpenAskRow } from "./use-open-asks"

const listedKeysOf = (listing: OpenAsksListing): readonly string[] =>
  listing.hosts.flatMap((host) => host.sessions.flatMap((session) => session.asks.map((ask) => askKeyOf(session.id, ask.id))))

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

const rowsOf = (notice: AskNotice): readonly OpenAskRow[] => (notice.kind === "one" ? [notice.row] : notice.rows)

const noticeKeys = (notice: AskNotice): readonly string[] => rowsOf(notice).map((row) => row.key)

const standingWith = (current: readonly AskNotice[], rows: readonly OpenAskRow[], fresh: readonly OpenAskRow[]): readonly AskNotice[] => {
  const standing = new Set(current.flatMap(noticeKeys))
  const kept = rows.filter((row) => standing.has(row.key))
  if (fresh.length === 0 && kept.length === standing.size) return current
  const merged = [...kept, ...fresh]
  return merged.length === 0 ? [] : [noticeOf(merged)]
}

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
  const known = useRef(new Set<string>())
  const primed = useRef(false)
  const away = useRef<readonly OpenAskRow[]>([])
  const request = useRef(0)
  const latest = useRef({ inView, notifier, focus, onOpenSession, onOpenQuestions })
  latest.current = { inView, notifier, focus, onOpenSession, onOpenQuestions }

  const drop = (keys: readonly string[]) =>
    setNotices((current) => current.filter((notice) => !noticeKeys(notice).some((key) => keys.includes(key))))

  useEffect(() => {
    const stamp = ++request.current
    if (!connected) {
      primed.current = false
      return
    }
    readAsks().then(
      (listing) => {
        if (request.current !== stamp) return
        const rows = openAskRowsOf(listing)
        const unknown = rows.filter((row) => !known.current.has(row.key))
        for (const key of listedKeysOf(listing)) known.current.add(key)
        if (!primed.current) {
          primed.current = true
          return
        }
        const now = latest.current
        const fresh = unknown.filter((row) => !now.inView.has(row.sessionId))
        setNotices((current) => standingWith(current, rows, fresh))
        if (fresh.length === 0) return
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
    const waits = rowsOf(notice).some((row) => row.ask.wait.waits)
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
