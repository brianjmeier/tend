import { useEffect, useMemo, useState, type ReactNode } from "react"

import type { Client, Refused, Waits } from "../../../../packages/client/src/index"
import { SayId, type Answer, type PinnedOn, type QueuedSay, type TendyId, type WaitingCall } from "../../../../packages/protocol/src/index"
import type { Data, Tendy } from "../../../../packages/view/src/index"
import type { Ids } from "../../../../packages/world/src/index"
import { isAboutTendy, isWaiting, procedureWords } from "../../../../packages/view/src/waiting"
import { Composer, type Route, type Unbuilt } from "../composer/composer"
import { placeholderOf } from "../composer/placeholder"
import type { Notice } from "../kit/refusal"
import { Icon } from "../kit/icons"
import { Press } from "../kit/primitives"
import { useTimers } from "../kit/tip"
import { RoutePicker, type Picks, type RouteChoice } from "../kit/route-picker"
import { noticeOf, outcomeOf, picksOf, toldOf } from "../outcome"
import { WordsContext, type Outside } from "../transcript/markdown"
import type { NameOf } from "../transcript/rows"
import { TailLoader, type Leaves } from "../transcript/tail-loader"
import { TranscriptView, type Mine } from "../transcript/transcript"
import { WholesContext, type Wholes } from "../transcript/wholes"
import type { Caption } from "../transcript/turns"
import type { ViewerClock } from "../transcript/turn-time"
import { useHosting, type Hosting } from "./hosting"
import { deleted, deliver, retried, sameSends, sent, standing, type Carry, type Change, type Send, type Sends } from "./outgoing"
import { useStop } from "./stop"
import { useLive } from "./use-live"
import { Banner } from "../kit/banner"

export type Held = { readonly draft: string; readonly sends: Sends; readonly takenBack: string | null }

export const NOTHING_HELD: Held = { draft: "", sends: [], takenBack: null }

const joined = (parts: readonly string[]): string => parts.filter((part) => part.trim() !== "").join("\n\n")

export const intoBox = (held: Held, taken: string): Held => {
  if (held.draft.trim() === "") return { ...held, draft: taken }
  return { ...held, takenBack: joined([held.takenBack ?? "", taken]) }
}

export const restored = (held: Held): Held => ({ ...held, draft: joined([held.takenBack ?? "", held.draft]), takenBack: null })

const UNBUILT: Readonly<Record<Unbuilt, string>> = {
  attach: "Attaching files",
}

const routeOf = (hosting: Hosting): Route | null => (hosting.kind === "read" ? hosting.hosting.runsOn : null)

const choiceOf = (on: PinnedOn | null): RouteChoice => {
  if (on === null) return { kind: "garden" }
  return on.kind === "ladder" ? { kind: "ladder", ladder: on.ladder } : { kind: "picked", picked: on.route }
}

const chosenOf = (hosting: Hosting): RouteChoice | null => (hosting.kind === "read" ? choiceOf(hosting.hosting.pinned) : null)


const saysWaiting = (waiting: readonly WaitingCall[], tendy: TendyId): readonly WaitingCall[] =>
  waiting.filter((call) => call.procedure === "tendies.say" && isWaiting(call) && isAboutTendy(call, tendy))

const heldCall = (sends: Sends, call: WaitingCall): boolean => sends.some((send) => send.travel.kind === "waits" && send.travel.call === call.id)

const inLine = (queued: readonly QueuedSay[]): readonly QueuedSay[] => [...queued.filter((one) => one.waits === "steering"), ...queued.filter((one) => one.waits === "queued")]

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

function TakenBack({ words, onRestore }: { readonly words: string; readonly onRestore: () => void }) {
  return (
    <div role="status" data-taken-back="" className="flex min-w-0 items-center gap-2 px-[6px] pt-2 text-meta text-muted">
      <span className="min-w-0 truncate">Taken back: “{words}”</span>
      <Press kind="ghost" icon="restore" onClick={onRestore}>
        Restore
      </Press>
    </div>
  )
}

export const LOST_WORDS = "The connection dropped — reconnecting"

export type TalkProps = {
  readonly client: Client
  readonly ids: Ids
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

export function Talk({ client, ids, data, tendy, started, now, viewer, outside, leaves, notice, held, onHeld, onSettings }: TalkProps) {
  const { transcript, open, queued, interrupted, lost, redial, history, earlier, gap, pin } = useLive(client, tendy.id)
  const wholes = useMemo((): Wholes => ({
    read: async (row, part, from) => {
      const outcome = outcomeOf(await client.call("tendies.whole", { tendy: tendy.id, row, part, from }))
      return outcome.kind === "answer" ? { kind: "read", segment: outcome.answer } : { kind: "refused", why: outcome.why }
    },
  }), [client, tendy.id])
  const { hosting, again: hostAgain } = useHosting(client, tendy.id, data)
  const timers = useTimers()
  const rows = transcript.kind === "read" ? transcript.rows : []
  const sends = standing(held.sends, rows, queued, data.waiting)
  const moved = !sameSends(sends, held.sends)
  const says = saysWaiting(data.waiting, tendy.id)
  const unheld = says.filter((call) => !heldCall(sends, call))

  useEffect(() => {
    if (moved) onHeld((now) => ({ ...now, sends: standing(now.sends, rows, queued, data.waiting) }))
  }, [moved, rows, queued, data.waiting, onHeld])

  const nameOf: NameOf = (hand) => data.tendies.find((each) => each.id === hand.tendy)?.name ?? hand.tendy

  const carry: Carry = { call: client.call, timers, tendy: tendy.id, change: (change: Change) => onHeld((now) => ({ ...now, sends: change(now.sends) })) }

  const send = () => {
    const words = held.draft.trim()
    if (words.length === 0) return
    const id = SayId.spelled(ids.mint())
    onHeld((now) => ({ ...now, draft: "", sends: sent(id, words)(now.sends) }))
    void deliver(carry, id, words)
  }

  const retry = (send: Send) => {
    carry.change(retried(send.id))
    void deliver(carry, send.id, send.words)
  }

  const refused = (why: string) => notice({ words: why, tone: "error" })

  const steer = async (id: SayId): Promise<void> => {
    const why = noticeOf(await client.call("tendies.steer", { tendy: tendy.id, id }))
    if (why !== null) refused(why)
  }

  const takeBack = async (id: SayId): Promise<void> => {
    const outcome = outcomeOf(await client.call("tendies.withdraw", { tendy: tendy.id, id }))
    if (outcome.kind !== "answer") return refused(outcome.why)
    if (outcome.answer.kind === "refused") return refused(outcome.answer.refusal.why)
    const words = outcome.answer.words
    onHeld((now) => intoBox(now, words))
  }

  const captionOf = (send: Send): Caption => {
    const travel = send.travel
    if (travel.kind === "sending") return { kind: "sending" }
    if (travel.kind === "retrying") return { kind: "retrying", why: travel.why }
    if (travel.kind === "waits") return { kind: "waits", machine: travel.machine }
    if (travel.kind === "accepted") return { kind: "none" }
    return { kind: "failed", why: travel.why, onRetry: () => retry(send), onDelete: () => carry.change(deleted(send.id)) }
  }

  const queuedCaption = (one: QueuedSay): Caption =>
    one.waits === "steering" ? { kind: "steering" } : { kind: "queued", onSteer: () => void steer(one.id), onTakeBack: () => void takeBack(one.id) }

  const mine: readonly Mine[] = [
    ...inLine(queued).map((one) => ({ key: one.id, words: one.words, caption: queuedCaption(one) })),
    ...sends.map((one) => ({ key: one.id, words: one.words, caption: captionOf(one) })),
  ]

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
    (withdrawn) => onHeld((now) => intoBox(now, joined(withdrawn))),
    refused,
  )
  const stoppable = working || queued.length > 0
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
        <WholesContext.Provider value={wholes}>
          <TranscriptView label={`Transcript with ${tendy.name}`} transcript={transcript} open={open} interrupted={interrupted} mine={mine} nameOf={nameOf} now={now} viewer={viewer} paging={{ history, earlier, gap, pin }} />
        </WholesContext.Provider>
        <div className="flex-none px-5" data-composer-column="">
          <div className="mx-auto w-full max-w-[800px]">
            <div className="pt-2 @container">{started}</div>
            {unheld.length > 0 ? <SaysWaiting count={unheld.length} machine={unheld[0]!.machine} /> : null}
            {stoppable ? (
              <div className="pt-2 @container">
                <TailLoader word="working" leaves={leaves} />
              </div>
            ) : null}
            {held.takenBack === null ? null : <TakenBack words={held.takenBack} onRestore={() => onHeld(restored)} />}
            <Composer
              placeholder={placeholderOf({ needsYou: tendy.state.kind === "waitingOnYou" })}
              draft={held.draft}
              onDraft={(draft) => onHeld((now) => ({ ...now, draft }))}
              working={working}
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
              onSend={send}
              onStop={stopper.press}
              onUnbuilt={(control) => notice({ words: `${UNBUILT[control]} is not in this version of Tend yet.`, tone: "error" })}
            />
          </div>
        </div>
      </section>
    </WordsContext.Provider>
  )
}
