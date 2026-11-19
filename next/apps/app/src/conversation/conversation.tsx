import { useEffect, useRef, useState, type ReactNode } from "react"

import type { Client, Refused, Waits } from "../../../../packages/client/src/index"
import type { Answer, PinnedOn, Row, TendyId, WaitingCall } from "../../../../packages/protocol/src/index"
import type { Data, Tendy } from "../../../../packages/view/src/index"
import { isAboutTendy, isWaiting, procedureWords } from "../../../../packages/view/src/waiting"
import { Composer, type Route, type Unbuilt } from "../composer/composer"
import { placeholderOf } from "../composer/placeholder"
import type { Notice } from "../kit/refusal"
import { Icon } from "../kit/icons"
import { RoutePicker, type Picks, type RouteChoice } from "../kit/route-picker"
import { outcomeOf, picksOf, toldOf, waitsForOf, type Outcome } from "../outcome"
import { WordsContext, type Outside } from "../transcript/markdown"
import type { NameOf } from "../transcript/rows"
import { TailLoader, type Leaves } from "../transcript/tail-loader"
import { TranscriptView } from "../transcript/transcript"
import type { ViewerClock } from "../transcript/turn-time"
import { useHosting, type Hosting } from "./hosting"
import { useStop } from "./stop"
import { useLive } from "./use-live"
import { Banner } from "../kit/banner"

export type Queued =
  | { readonly kind: "turn"; readonly words: string; readonly after: number | null }
  | { readonly kind: "link"; readonly words: string; readonly seen: readonly WaitingCall[] }

export type Held = { readonly draft: string; readonly queued: readonly Queued[] }

export const NOTHING_HELD: Held = { draft: "", queued: [] }

const UNBUILT: Readonly<Record<Unbuilt, string>> = {
  attach: "Attaching files",
}

const routeOf = (hosting: Hosting): Route | null => (hosting.kind === "read" ? hosting.hosting.runsOn : null)

const choiceOf = (on: PinnedOn | null): RouteChoice => {
  if (on === null) return { kind: "garden" }
  return on.kind === "ladder" ? { kind: "ladder", ladder: on.ladder } : { kind: "picked", picked: on.route }
}

const chosenOf = (hosting: Hosting): RouteChoice | null => (hosting.kind === "read" ? choiceOf(hosting.hosting.pinned) : null)


const backInBox = (withdrawn: readonly string[], draft: string): string => [...withdrawn, draft].filter((part) => part.trim() !== "").join("\n\n")

const lastOf = (rows: readonly Row[]): number | null => rows[rows.length - 1]?.n ?? null

const saysWaiting = (waiting: readonly WaitingCall[], tendy: TendyId): readonly WaitingCall[] =>
  waiting.filter((call) => call.procedure === "tendies.say" && isWaiting(call) && isAboutTendy(call, tendy))

const settled = (queued: Queued, rows: readonly Row[], waiting: readonly WaitingCall[], tendy: TendyId): boolean => {
  if (queued.kind === "link") return waiting !== queued.seen && saysWaiting(waiting, tendy).length === 0
  return rows.some((one) => one.row.kind === "person" && one.row.words === queued.words && (queued.after === null || one.n > queued.after))
}

const messagesWords = (count: number, machine: string): string => `${count === 1 ? "1 message waits" : `${count} messages wait`} for the link to ${machine}.`

function SaysWaiting({ count, machine }: { readonly count: number; readonly machine: string }) {
  return (
    <p role="status" data-waiting-says="" className="m-0 flex items-center gap-[6px] pt-2 text-meta text-muted">
      <span className="text-faint">
        <Icon name="clock" size={14} />
      </span>
      {messagesWords(count, machine)}
    </p>
  )
}

const queuedOf = (outcome: Outcome<Answer>, words: string, after: number | null, seen: readonly WaitingCall[]): readonly Queued[] => {
  if (outcome.kind === "waits") return [{ kind: "link", words, seen }]
  return waitsForOf(outcome) === null ? [] : [{ kind: "turn", words, after }]
}

export const LOST_WORDS = "The connection dropped — reconnecting"

export type TalkProps = {
  readonly client: Client
  readonly data: Data
  readonly tendy: Tendy
  readonly started: ReactNode
  readonly now: number
  readonly viewer: ViewerClock
  readonly outside: Outside
  readonly leaves: Leaves
  readonly notice: (notice: Notice) => void
  readonly held: Held
  readonly onHeld: (change: (held: Held) => Held) => void
  readonly onSettings: (garden: TendyId) => void
}

export function Talk({ client, data, tendy, started, now, viewer, outside, leaves, notice, held, onHeld, onSettings }: TalkProps) {
  const { transcript, open, interrupted, lost, redial } = useLive(client, tendy.id)
  const { hosting, again: hostAgain } = useHosting(client, tendy.id, data)
  const [sending, setSending] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const rows = transcript.kind === "read" ? transcript.rows : []
  const latest = useRef(data.waiting)
  latest.current = data.waiting
  const waiting = held.queued.filter((queued) => !settled(queued, rows, data.waiting, tendy.id))
  const pruned = waiting.length !== held.queued.length
  const turns = waiting.filter((queued) => queued.kind === "turn").length
  const says = saysWaiting(data.waiting, tendy.id)
  const unheld = says.length - (waiting.length - turns)

  useEffect(() => {
    if (pruned) onHeld((now) => ({ ...now, queued: now.queued.filter((queued) => !settled(queued, rows, data.waiting, tendy.id)) }))
  }, [pruned, rows, data.waiting, tendy.id, onHeld])

  const nameOf: NameOf = (hand) => data.tendies.find((each) => each.id === hand.tendy)?.name ?? hand.tendy

  const send = async () => {
    const words = held.draft.trim()
    if (sending || words.length === 0) return
    setSending(true)
    const after = lastOf(rows)
    const outcome = outcomeOf(await client.call("tendies.say", { tendy: tendy.id, words }))
    setSending(false)
    if (outcome.kind === "refused") return setRefusal(outcome.why)
    if (outcome.kind === "answer" && outcome.answer.kind === "refused") return setRefusal(outcome.answer.refusal.why)
    setRefusal(null)
    const queued: readonly Queued[] = queuedOf(outcome, words, after, latest.current)
    onHeld((now) => ({ draft: "", queued: [...now.queued, ...queued] }))
  }

  const refused = (why: string) => notice({ words: why, tone: "error" })

  const [picking, setPicking] = useState<Picks | null>(null)
  const [routeRefusal, setRouteRefusal] = useState<string | null>(null)

  const openPicker = (): void => {
    if (picking !== null) return setPicking(null)
    setPicking({ kind: "reading" })
    setRouteRefusal(null)
    void client.call("tendies.picks", { kind: "tendy", tendy: tendy.id }).then((called) => setPicking((was) => (was === null ? null : picksOf(called))))
  }

  const pinned = async (call: Promise<Answer | Refused | Waits>, what: string): Promise<void> => {
    const told = toldOf(await call, what)
    if (told !== null && told.tone === "error") return setRouteRefusal(told.words)
    if (told !== null) return notice(told)
    hostAgain()
  }

  const choose = (choice: RouteChoice): void => {
    setPicking(null)
    if (choice.kind === "garden") return void pinned(client.call("tendies.unpin", { tendy: tendy.id }), procedureWords("tendies.unpin", tendy.name))
    const on: PinnedOn = choice.kind === "ladder" ? { kind: "ladder", ladder: choice.ladder } : { kind: "route", route: choice.picked }
    void pinned(client.call("tendies.pin", { tendy: tendy.id, on }), procedureWords("tendies.pin", tendy.name))
  }

  const working = tendy.state.kind === "working"
  const stopper = useStop(
    client,
    tendy.id,
    working,
    (withdrawn) => {
      onHeld((now) => ({ draft: backInBox(withdrawn, now.draft), queued: now.queued.filter((queued) => !withdrawn.includes(queued.words)) }))
    },
    refused,
  )
  const stoppable = working || turns > 0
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
        {lost ? <Banner press={{ label: "Retry", icon: "retry", onPress: redial }}>{LOST_WORDS}</Banner> : null}
        <TranscriptView label={`Transcript with ${tendy.name}`} transcript={transcript} open={open} interrupted={interrupted} queued={waiting.map((queued) => queued.words)} nameOf={nameOf} now={now} viewer={viewer} />
        <div className="flex-none px-5" data-composer-column="">
          <div className="mx-auto w-full max-w-[800px]">
            <div className="pt-2 @container">{started}</div>
            {unheld > 0 ? <SaysWaiting count={unheld} machine={says[0]!.machine} /> : null}
            {working || turns > 0 ? (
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
              onRoute={openPicker}
              picker={
                picking === null ? null : (
                  <RoutePicker
                    title={`What ${tendy.name} runs on`}
                    picks={picking}
                    chosen={chosenOf(hosting)}
                    ladders="each"
                    onChoose={choose}
                    onSettings={() => {
                      setPicking(null)
                      onSettings(tendy.parent ?? tendy.id)
                    }}
                    onClose={() => setPicking(null)}
                  />
                )
              }
              routeRefusal={routeRefusal}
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
