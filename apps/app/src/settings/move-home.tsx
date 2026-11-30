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

export type HomeIs = { readonly kind: "unheard" } | { readonly kind: "here" } | { readonly kind: "elsewhere"; readonly on: string } | { readonly kind: "moving" | "took"; readonly from: string; readonly to: string }

type Moving =
  | { readonly kind: "resting" }
  | { readonly kind: "asking" }
  | { readonly kind: "running" }
  | { readonly kind: "waiting" }
  | { readonly kind: "stopping" }
  | { readonly kind: "unanswered" }
  | { readonly kind: "took" }
  | { readonly kind: "keeping"; readonly after: "unanswered" | "took" }

const RESTING: Moving = { kind: "resting" }

const WAITING: Moving = { kind: "waiting" }

const STOPS: ReadonlySet<Moving["kind"]> = new Set(["waiting", "stopping", "unanswered", "took", "keeping"])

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
  if (answer !== null && doneOf(answer, "took") !== null) return { words: `${name} answered that it took Home before the stop reached it. Leave Home on ${name}, or keep it where it was.`, tone: "info" }
  if (answer !== null && doneOf(answer, "moved") !== null) return { words: `Home stays on ${name}.`, tone: "info" }
  const why = noticeOf(answered)
  if (why !== null && unreachableOf(answered)) return { words: why, tone: "info" }
  return toldOf(answered)
}

const stoppedTo = (answered: Parameters<typeof noticeOf>[0]): Moving => {
  const answer = answerOf(answered)
  if (answer !== null && doneOf(answer, "took") !== null) return { kind: "took" }
  if (answer?.kind === "done") return RESTING
  return unreachableOf(answered) ? { kind: "unanswered" } : WAITING
}

export const moveLines = (name: string): readonly string[] => [
  `Home moves to ${name} with its settings, its board with everything that waits on you, and the text of its conversation. It goes on there in a new conversation on ${name}'s own programs.`,
  `Its gardens stay on the machines they run on and stay Home's gardens. Secrets stay where they were given: if Home needs any again on ${name}, the move names them.`,
  `Its program pin and the settings kept per machine, such as MCP servers, stay on the machine it leaves: on ${name}, Home uses ${name}'s own.`,
  "Home must be resting: while it is in a turn, the move is refused.",
  `While the move waits for ${name}, Stop the move asks ${name}: if it has not taken Home, Home stays where it runs; if it has, you choose where Home stays.`,
]

export const keepLines = (name: string): readonly string[] => [
  `${name} does not answer, so it cannot say whether it took Home.`,
  `If it did, its copy of Home there is dropped as soon as ${name} is heard again, with anything said to Home or changed on its board there since.`,
  "Home goes on where it runs now, from where it was when the move began.",
]

export const keepTakenLines = (name: string): readonly string[] => [
  `${name} took Home, so its copy there is dropped as soon as ${name} is heard, with anything said to Home or changed on its board there since.`,
  "Home goes on where it was, from where it was when the move began.",
]

const restingWords = (home: Exclude<HomeIs, { readonly kind: "unheard" }>, name: string): string => {
  if (home.kind === "here") return `Home runs on ${name}.`
  if (home.kind === "elsewhere") return `Home runs on ${placeWordsOf(home.on)}.`
  return `Home runs on ${placeWordsOf(home.from)}, and is moving to ${placeWordsOf(home.to)}.`
}

const waitingWords = (moving: Moving, name: string): string => (moving.kind === "took" || (moving.kind === "keeping" && moving.after === "took") ? `Home is moving to ${name}, and ${name} holds it now.` : `Home is moving to ${name} and waits for it to answer.`)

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
    setMoving(stoppedTo(answered))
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
          {moving.kind === "running" ? <span role="status" className="text-meta text-muted">{`Moving Home to ${name}.`}</span> : null}
          {moving.kind !== "running" && waits ? <span role="status" className="text-meta text-amber">{waitingWords(moving, name)}</span> : null}
          {moving.kind !== "running" && !waits ? <span className="text-meta text-muted">{restingWords(home, name)}</span> : null}
        </span>
        {waits && moving.kind !== "stopping" && moving.kind !== "took" && moving.kind !== "keeping" ? (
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
          <Press kind="quiet" icon="home" onClick={() => setMoving({ kind: "keeping", after: "unanswered" })}>
            Keep Home where it runs
          </Press>
        </div>
      ) : null}
      {moving.kind === "took" ? (
        <div className="flex flex-wrap justify-end gap-2 pb-2">
          <Press kind="quiet" icon="check" onClick={() => void stopped("leave")}>
            {`Leave Home on ${name}`}
          </Press>
          <Press kind="quiet" icon="undo" onClick={() => setMoving({ kind: "keeping", after: "took" })}>
            Keep Home where it was
          </Press>
        </div>
      ) : null}
      {moving.kind === "asking" ? (
        <Confirm title={`Move Home to ${name}?`} verb="Move Home" icon="home" press="primary" onConfirm={() => void moved()} onCancel={() => setMoving(RESTING)}>
          <Lines lines={moveLines(name)} />
        </Confirm>
      ) : null}
      {moving.kind === "keeping" && moving.after === "unanswered" ? (
        <Confirm title="Keep Home where it runs?" verb="Keep Home" icon="home" press="primary" onConfirm={() => void stopped("keep")} onCancel={() => setMoving({ kind: "unanswered" })}>
          <Lines lines={keepLines(name)} />
        </Confirm>
      ) : null}
      {moving.kind === "keeping" && moving.after === "took" ? (
        <Confirm title="Keep Home where it was?" verb="Keep Home" icon="undo" press="primary" onConfirm={() => void stopped("keep")} onCancel={() => setMoving({ kind: "took" })}>
          <Lines lines={keepTakenLines(name)} />
        </Confirm>
      ) : null}
    </div>
  )
}
