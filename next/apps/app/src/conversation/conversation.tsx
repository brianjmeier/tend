import { useEffect, useState, type ReactNode } from "react"

import { isRefused, type Client, type Refused } from "../../../../packages/client/src/index"
import type { Answer, Row } from "../../../../packages/protocol/src/index"
import type { Data, Tendy } from "../../../../packages/view/src/index"
import { Composer, type Route, type Unbuilt } from "../composer/composer"
import { PinControl, type Ladders } from "../composer/pin"
import { placeholderOf } from "../composer/placeholder"
import type { Notice } from "../kit/refusal"
import { WordsContext, type Outside } from "../transcript/markdown"
import type { NameOf } from "../transcript/rows"
import { TailLoader, type Leaves } from "../transcript/tail-loader"
import { TranscriptView } from "../transcript/transcript"
import type { ViewerClock } from "../transcript/turn-time"
import { useHosting, type Hosting } from "./hosting"
import { useStop } from "./stop"
import { useTranscript, type Every } from "./transcript"

export type Queued = { readonly words: string; readonly after: number | null }

export type Held = { readonly draft: string; readonly queued: readonly Queued[] }

export const NOTHING_HELD: Held = { draft: "", queued: [] }

const UNBUILT: Readonly<Record<Unbuilt, string>> = {
  attach: "Attaching files",
  model: "Choosing a model",
}

const NO_ROUTE: Route = { model: null, effort: null }

const routeOf = (hosting: Hosting): Route => (hosting.kind === "read" ? { model: hosting.hosting.model, effort: hosting.hosting.effort } : NO_ROUTE)

const laddersOf = (hosting: Hosting): Ladders => {
  if (hosting.kind === "reading") return { kind: "reading" }
  return { kind: "read", names: hosting.kind === "read" ? hosting.hosting.ladders : [] }
}

const refusalOf = (answer: Answer | Refused): string | null => {
  if (isRefused(answer)) return answer.why
  return answer.kind === "refused" ? answer.refusal.why : null
}

const backInBox = (withdrawn: readonly string[], draft: string): string => [...withdrawn, draft].filter((part) => part.trim() !== "").join("\n\n")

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
  const { hosting, again: hostAgain } = useHosting(client, tendy.id, data)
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

  const refused = (why: string) => notice({ words: why, tone: "error" })

  const host = async (call: Promise<Answer | Refused>) => {
    const why = refusalOf(await call)
    if (why !== null) return refused(why)
    hostAgain()
  }

  const working = tendy.state.kind === "working"
  const stopper = useStop(
    client,
    tendy.id,
    working,
    (withdrawn) => {
      onHeld((now) => ({ draft: backInBox(withdrawn, now.draft), queued: now.queued.filter((queued) => !withdrawn.includes(queued.words)) }))
      again()
    },
    refused,
  )
  const stoppable = working || waiting.length > 0
  const pinned = hosting.kind === "read" ? hosting.hosting.pinned : null
  return (
    <WordsContext.Provider value={{ ...outside, notice }}>
      <section
        aria-label={`Conversation with ${tendy.name}`}
        className="relative flex min-h-0 min-w-0 flex-1 flex-col"
        data-conversation-surface=""
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !stoppable || event.defaultPrevented) return
          event.preventDefault()
          stopper.press()
        }}
      >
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
              route={routeOf(hosting)}
              pin={
                <PinControl
                  pinned={pinned}
                  ladders={laddersOf(hosting)}
                  onPin={(ladder) => void host(client.call("tendies.pin", { tendy: tendy.id, ladder }))}
                  onUnpin={() => void host(client.call("tendies.unpin", { tendy: tendy.id }))}
                />
              }
              stop={stopper.stop}
              onSend={() => void send()}
              onStop={stopper.press}
              onUnbuilt={(control) => notice({ words: `${UNBUILT[control]} is not in this version of Tend yet.`, tone: "error" })}
            />
          </div>
        </div>
      </section>
    </WordsContext.Provider>
  )
}
