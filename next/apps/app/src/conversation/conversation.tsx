import { useEffect, useState, type ReactNode } from "react"

import { isRefused, type Client } from "../../../../packages/client/src/index"
import type { Row } from "../../../../packages/protocol/src/index"
import type { Data, Tendy } from "../../../../packages/view/src/index"
import { Composer, type Unbuilt } from "../composer/composer"
import { placeholderOf } from "../composer/placeholder"
import type { Notice } from "../kit/refusal"
import { WordsContext, type Outside } from "../transcript/markdown"
import type { NameOf } from "../transcript/rows"
import { TailLoader, type Leaves } from "../transcript/tail-loader"
import { TranscriptView } from "../transcript/transcript"
import type { ViewerClock } from "../transcript/turn-time"
import { useTranscript, type Every } from "./transcript"

export type Queued = { readonly words: string; readonly after: number | null }

export type Held = { readonly draft: string; readonly queued: readonly Queued[] }

export const NOTHING_HELD: Held = { draft: "", queued: [] }

const UNBUILT: Readonly<Record<Unbuilt, string>> = {
  attach: "Attaching files",
  model: "Choosing a model",
  pin: "Pinning a Tendy to a ladder",
  stop: "Stopping a Tendy's turn",
}

const lastOf = (rows: readonly Row[]): number | null => rows[rows.length - 1]?.n ?? null

const landed = (queued: Queued, rows: readonly Row[]): boolean =>
  rows.some((one) => one.row.kind === "person" && one.row.words === queued.words && (queued.after === null || one.n > queued.after))

export type TalkProps = {
  readonly client: Client
  readonly data: Data
  readonly tendy: Tendy
  readonly every: Every
  readonly started: ReactNode
  readonly now: number
  readonly viewer: ViewerClock
  readonly outside: Outside
  readonly leaves: Leaves
  readonly notice: (notice: Notice) => void
  readonly held: Held
  readonly onHeld: (change: (held: Held) => Held) => void
}

export function Talk({ client, data, tendy, every, started, now, viewer, outside, leaves, notice, held, onHeld }: TalkProps) {
  const { transcript, again } = useTranscript(client, tendy.id, data, every)
  const [sending, setSending] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const rows = transcript.kind === "read" ? transcript.rows : []
  const waiting = held.queued.filter((queued) => !landed(queued, rows))
  const pruned = waiting.length !== held.queued.length

  useEffect(() => {
    if (pruned) onHeld((now) => ({ ...now, queued: now.queued.filter((queued) => !landed(queued, rows)) }))
  }, [pruned, rows, onHeld])

  const nameOf: NameOf = (hand) => data.tendies.find((each) => each.id === hand.tendy)?.name ?? hand.tendy

  const send = async () => {
    const words = held.draft.trim()
    if (sending || words.length === 0) return
    setSending(true)
    const after = lastOf(rows)
    const answer = await client.call("tendies.say", { tendy: tendy.id, words })
    setSending(false)
    again()
    if (isRefused(answer)) return setRefusal(answer.why)
    if (answer.kind === "refused") return setRefusal(answer.refusal.why)
    setRefusal(null)
    onHeld((now) => ({ draft: "", queued: answer.kind === "queued" ? [...now.queued, { words, after }] : now.queued }))
  }

  const working = tendy.state.kind === "working"
  return (
    <WordsContext.Provider value={{ ...outside, notice }}>
      <section aria-label={`Conversation with ${tendy.name}`} className="relative flex min-h-0 min-w-0 flex-1 flex-col" data-conversation-surface="">
        <TranscriptView label={`Transcript with ${tendy.name}`} transcript={transcript} queued={waiting.map((queued) => queued.words)} nameOf={nameOf} now={now} viewer={viewer} />
        <div className="flex-none px-5" data-composer-column="">
          <div className="mx-auto w-full max-w-[800px]">
            <div className="pt-2 @container">{started}</div>
            {working || waiting.length > 0 ? (
              <div className="pt-2 @container">
                <TailLoader word="working" leaves={leaves} />
              </div>
            ) : null}
            <Composer
              placeholder={placeholderOf({ needsYou: tendy.state.kind === "waitingOnYou" })}
              draft={held.draft}
              onDraft={(draft) => onHeld((now) => ({ ...now, draft }))}
              working={working}
              refusal={refusal}
              onSend={() => void send()}
              onUnbuilt={(control) => notice({ words: `${UNBUILT[control]} is not in this version of Tend yet.`, tone: "error" })}
            />
          </div>
        </div>
      </section>
    </WordsContext.Provider>
  )
}
