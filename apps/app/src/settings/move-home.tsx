import { useState } from "react"

import type { Call } from "../../../../packages/client/src/index"
import { placeWordsOf, type Answer, type MoveChoice } from "../../../../packages/protocol/src/index"
import { Confirm } from "../kit/confirm"
import { Icon } from "../kit/icons"
import { Press } from "../kit/primitives"
import type { Notice } from "../kit/refusal"
import { noticeOf, outcomeOf } from "../outcome"
import { Note } from "./note"
import { ROW } from "./row"

export type HomeIs = { readonly kind: "unheard" } | { readonly kind: "here" } | { readonly kind: "elsewhere"; readonly on: string } | { readonly kind: "moving"; readonly from: string; readonly to: string }

type Moving =
  | { readonly kind: "resting" }
  | { readonly kind: "asking" }
  | { readonly kind: "running" }
  | { readonly kind: "waiting" }
  | { readonly kind: "stopping" }
  | { readonly kind: "unanswered" }
  | { readonly kind: "keeping" }

const RESTING: Moving = { kind: "resting" }

const WAITING: Moving = { kind: "waiting" }

const STOPS: ReadonlySet<Moving["kind"]> = new Set(["waiting", "stopping", "unanswered", "keeping"])

const doneOf = (answer: Answer, key: string): string | null => {
  if (answer.kind !== "done") return null
  const done: unknown = answer.done
  const value = typeof done === "object" && done !== null ? (done as Record<string, unknown>)[key] : null
  return typeof value === "string" ? value : null
}

const answerOf = (answered: Parameters<typeof noticeOf>[0]): Answer | null => {
  const outcome = outcomeOf(answered)
  return outcome.kind === "answer" ? outcome.answer : null
}

const queuedOf = (answered: Parameters<typeof noticeOf>[0]): boolean => answerOf(answered)?.kind === "queued"

const unreachableOf = (answered: Parameters<typeof noticeOf>[0]): boolean => {
  const answer = answerOf(answered)
  return answer !== null && answer.kind === "refused" && answer.refusal.kind.kind === "unreachable"
}

const toldOf = (answered: Parameters<typeof noticeOf>[0]): Notice | null => {
  const answer = answerOf(answered)
  const secrets = answer === null ? null : doneOf(answer, "secrets")
  if (secrets !== null) return { words: secrets, tone: "info" }
  const why = noticeOf(answered)
  return why === null ? null : { words: why, tone: "error" }
}

const stopToldOf = (answered: Parameters<typeof noticeOf>[0], name: string): Notice | null => {
  const answer = answerOf(answered)
  if (answer !== null && doneOf(answer, "stopped") !== null) return { words: "Home was not moved, and stays awake where it runs.", tone: "info" }
  if (answer !== null && doneOf(answer, "kept") !== null) return { words: `Home stays where it runs. If ${name} took it, its copy there is dropped when ${name} is heard again.`, tone: "info" }
  return toldOf(answered)
}

export const moveLines = (name: string): readonly string[] => [
  `Home moves to ${name} with its settings, its board with everything that waits on you, and the text of its conversation. It goes on there in a new conversation on ${name}'s own programs.`,
  `Its gardens stay on the machines they run on and stay Home's gardens. Secrets stay where they were given: if Home needs any again on ${name}, the move names them.`,
  "Home must be resting: while it is in a turn, the move is refused.",
]

export const keepLines = (name: string): readonly string[] => [
  `${name} does not answer, so it cannot say whether it took Home.`,
  `If it did, its copy of Home there is dropped as soon as ${name} is heard again, with anything said to Home or changed on its board there since.`,
  "Home goes on where it runs now, from where it was when the move began.",
]

const restingWords = (home: Exclude<HomeIs, { readonly kind: "unheard" }>, machine: string): string => {
  if (home.kind === "here") return "Home runs here."
  if (home.kind === "elsewhere") return `Home runs on ${placeWordsOf(home.on)}.`
  if (home.from === machine) return `Home runs here, and is moving to ${placeWordsOf(home.to)}.`
  return `Home runs on ${placeWordsOf(home.from)}, and is moving to ${placeWordsOf(home.to)}.`
}

function Lines({ lines }: { readonly lines: readonly string[] }) {
  return lines.map((line) => (
    <p key={line} className="m-0 pb-1">
      {line}
    </p>
  ))
}

export function MoveHome({ call, machine, name, home }: { readonly call: Call; readonly machine: string; readonly name: string; readonly home: HomeIs }) {
  const [moving, setMoving] = useState<Moving>(RESTING)
  const [told, setTold] = useState<Notice | null>(null)

  const moved = async (): Promise<void> => {
    setMoving({ kind: "running" })
    setTold(null)
    const answered = await call("tendies.moveHome", { machine })
    setTold(queuedOf(answered) ? null : toldOf(answered))
    setMoving(queuedOf(answered) ? WAITING : RESTING)
  }

  const stopped = async (choice: MoveChoice): Promise<void> => {
    setMoving({ kind: "stopping" })
    setTold(null)
    const answered = await call("tendies.stopMove", { choice })
    setTold(stopToldOf(answered, name))
    if (answerOf(answered)?.kind === "done") setMoving(RESTING)
    else setMoving(unreachableOf(answered) ? { kind: "unanswered" } : WAITING)
  }

  if (home.kind === "unheard") return null
  const waits = (home.kind === "moving" && home.to === machine) || STOPS.has(moving.kind)
  return (
    <div data-move-home={machine}>
      <div className={ROW}>
        <span className="text-muted">
          <Icon name="home" size={14} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col py-1">
          <span className="font-medium">Home</span>
          {moving.kind === "running" ? <span role="status" className="text-meta text-muted">{`Moving Home to ${name}`}</span> : null}
          {moving.kind !== "running" && waits ? <span role="status" className="text-meta text-amber">{`Home is moving to ${name} and waits for it to answer.`}</span> : null}
          {moving.kind !== "running" && !waits ? <span className="text-meta text-muted">{restingWords(home, machine)}</span> : null}
        </span>
        {waits && moving.kind !== "stopping" ? (
          <Press kind="quiet" icon="square" onClick={() => void stopped("ask")}>
            Stop the move
          </Press>
        ) : null}
        {!waits && home.kind === "elsewhere" && moving.kind !== "running" ? (
          <Press kind="quiet" icon="home" onClick={() => setMoving({ kind: "asking" })}>
            Move Home here
          </Press>
        ) : null}
      </div>
      <Note notice={told} />
      {waits && moving.kind === "unanswered" ? (
        <div className="flex justify-end pb-2">
          <Press kind="quiet" icon="home" onClick={() => setMoving({ kind: "keeping" })}>
            Keep Home where it runs
          </Press>
        </div>
      ) : null}
      {moving.kind === "asking" ? (
        <Confirm title={`Move Home to ${name}?`} verb="Move Home" icon="home" onConfirm={() => void moved()} onCancel={() => setMoving(RESTING)}>
          <Lines lines={moveLines(name)} />
        </Confirm>
      ) : null}
      {moving.kind === "keeping" ? (
        <Confirm title="Keep Home where it runs?" verb="Keep Home" icon="home" onConfirm={() => void stopped("keep")} onCancel={() => setMoving({ kind: "unanswered" })}>
          <Lines lines={keepLines(name)} />
        </Confirm>
      ) : null}
    </div>
  )
}
