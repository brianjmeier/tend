/**
 * The transcript: end-anchored, tail-following while pinned, windowed so a
 * ten-thousand-turn conversation renders its recent page rather than its
 * life story. "Show earlier" widens the window by pages; jump-to-latest
 * re-pins. Completed rows are memoized (`ChatMessage`) and keep identity
 * across snapshots, so the live tail is the only thing that repaints per
 * delta.
 */

import { useEffect, useRef, useState } from "react"

import type { ChatModel } from "./chat-session"
import {
  ChatMessage,
  LiveTailView,
  QueuedTurn,
  RequestCard,
  speakerOf,
  type Speaker,
} from "./ChatMessage"

/** The window's page: how many entries "show earlier" reveals at a time. */
const PAGE = 200

export const ChatTranscript = ({
  model,
  respond,
  onEdit,
}: {
  model: ChatModel
  respond: (requestId: string, response: object) => void
  onEdit?: (entryId: string) => void
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const pinnedRef = useRef(true)
  const [historyReveal, setHistoryReveal] = useState<{
    boundaryKey: string | null
    count: number
  }>({ boundaryKey: null, count: 0 })
  const [, repaint] = useState(0)

  useEffect(() => {
    const element = scrollRef.current
    if (element !== null && pinnedRef.current) {
      element.scrollTop = element.scrollHeight
    }
  }, [model])

  const total = model.entries.length
  let compactionIndex = -1
  for (let index = total - 1; index >= 0; index -= 1) {
    if (model.entries[index]?.kind !== "compaction") continue
    compactionIndex = index
    break
  }
  const boundaryKey = model.entries[compactionIndex]?.key ?? null
  /* A fresh compaction is the transcript's default beginning. The same
     paged reveal used by long chats can walk above it; a newer boundary
     naturally resets that reveal without an effect or a second control. */
  const defaultStart = Math.max(0, total - PAGE, compactionIndex)
  const revealed =
    historyReveal.boundaryKey === boundaryKey ? historyReveal.count : 0
  const start = Math.max(0, defaultStart - revealed)
  const shown = start === 0 ? model.entries : model.entries.slice(start)

  /* An agent entry that follows another agent entry continues one answer
     (a tool call splits pi's messages): it draws closer to the row above. */
  let previousSpeaker: Speaker = null
  const rows = shown.map((entry) => {
    const speaker = speakerOf(entry)
    const continues = speaker === "pi" && previousSpeaker === "pi"
    previousSpeaker = speaker
    return { entry, continues }
  })
  const liveContinues = previousSpeaker === "pi"
  const running = model.status === "running"
  const compacting = model.status === "compacting"

  return (
    <>
      <div
        ref={scrollRef}
        className="chat-transcript"
        onScroll={(e) => {
          const el = e.currentTarget
          const pinned = el.scrollTop + el.clientHeight >= el.scrollHeight - 48
          if (pinned !== pinnedRef.current) {
            pinnedRef.current = pinned
            repaint((n) => n + 1)
          }
        }}
      >
        <div className="chat-transcript__inner">
          {start > 0 ? (
            <button
              type="button"
              className="chat-earlier"
              onClick={() =>
                setHistoryReveal((current) => ({
                  boundaryKey,
                  count:
                    (current.boundaryKey === boundaryKey ? current.count : 0) +
                    PAGE,
                }))
              }
            >
              show {Math.min(PAGE, start)} earlier · {start} above
            </button>
          ) : null}
          {rows.map(({ entry, continues }) => (
            <ChatMessage
              key={entry.key}
              entry={entry}
              continues={continues}
              {...(onEdit === undefined ? {} : { onEdit })}
            />
          ))}
          {model.live !== null ? (
            <LiveTailView live={model.live} continues={liveContinues} />
          ) : null}
          {(compacting || (running && model.live === null)) ? (
            <p
              className="chat-working"
              role="status"
              aria-label={
                compacting ? "Compacting conversation" : "Working"
              }
            >
              <span />
              <span />
              <span />
            </p>
          ) : null}
          {model.pendingRequests.map((request) => (
            <RequestCard key={request.id} request={request} respond={respond} />
          ))}
          {/* Unread: after the live work and any dialog that blocks it —
              the agent reaches these only once what is above is done. */}
          {model.queued.map((queued) => (
            <QueuedTurn key={queued.key} queued={queued} />
          ))}
          {model.exit !== null ? (
            <p className="chat-receipt chat-receipt--error">
              the agent exited ({model.exit.code ?? "?"}) {model.exit.stderrTail.slice(-300)}
            </p>
          ) : null}
          {model.connection === "over" ? (
            <p className="chat-receipt">this conversation left the board</p>
          ) : null}
          {/* A stream that never arrives or falls away must not leave a
              black void: the stage says what is happening. While the stream
              is lost the transcript above is the last word the daemon heard,
              so the note rides below it; the controller keeps knocking and
              the fresh greeting lifts the note on its own. */}
          {model.connection === "lost" ? (
            <p className="chat-receipt chat-receipt--error" role="status">
              the connection dropped — reconnecting…
            </p>
          ) : null}
          {model.connection === "connecting" &&
          model.entries.length === 0 &&
          model.live === null ? (
            <p className="chat-receipt" role="status">
              reaching the session…
            </p>
          ) : null}
        </div>
      </div>

      {!pinnedRef.current && running ? (
        <button
          type="button"
          className="chat-jump"
          onClick={() => {
            pinnedRef.current = true
            const el = scrollRef.current
            if (el !== null) el.scrollTop = el.scrollHeight
            repaint((n) => n + 1)
          }}
        >
          jump to latest
        </button>
      ) : null}
    </>
  )
}
