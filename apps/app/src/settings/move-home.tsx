import { useState } from "react"

import type { Call } from "../../../../packages/client/src/index"
import type { Answer } from "../../../../packages/protocol/src/index"
import { Confirm } from "../kit/confirm"
import { Icon } from "../kit/icons"
import { Press } from "../kit/primitives"
import type { Notice } from "../kit/refusal"
import { noticeOf, outcomeOf } from "../outcome"
import { Note } from "./note"
import { ROW } from "./row"

export type HomeIs = { readonly kind: "unheard" } | { readonly kind: "here" } | { readonly kind: "elsewhere"; readonly on: string } | { readonly kind: "moving"; readonly from: string; readonly to: string }

type Moving = { readonly kind: "resting" } | { readonly kind: "asking" } | { readonly kind: "moving" }

const RESTING: Moving = { kind: "resting" }

const runsOn = (home: Extract<HomeIs, { readonly kind: "elsewhere" | "moving" }>): string => (home.kind === "elsewhere" ? home.on : home.from)

const secretsOf = (answer: Answer): string | null => {
  if (answer.kind !== "done") return null
  const done: unknown = answer.done
  return typeof done === "object" && done !== null && "secrets" in done && typeof done.secrets === "string" ? done.secrets : null
}

const toldOf = (answered: Parameters<typeof noticeOf>[0]): Notice | null => {
  const outcome = outcomeOf(answered)
  const secrets = outcome.kind === "answer" ? secretsOf(outcome.answer) : null
  if (secrets !== null) return { words: secrets, tone: "info" }
  const why = noticeOf(answered)
  return why === null ? null : { words: why, tone: "error" }
}

export const moveLines = (name: string): readonly string[] => [
  `Home moves to ${name} with its settings, its board with everything that waits on you, and the text of its conversation. It goes on there in a new conversation on ${name}'s own programs.`,
  `Its gardens stay on the machines they run on and stay Home's gardens. Secrets stay where they were given: if Home needs any again on ${name}, the move names them.`,
  "Home must be resting: while it is in a turn, the move is refused.",
]

export function MoveHome({ call, machine, name, home }: { readonly call: Call; readonly machine: string; readonly name: string; readonly home: HomeIs }) {
  const [moving, setMoving] = useState<Moving>(RESTING)
  const [told, setTold] = useState<Notice | null>(null)

  const moved = async (): Promise<void> => {
    setMoving({ kind: "moving" })
    setTold(null)
    setTold(toldOf(await call("tendies.moveHome", { machine })))
    setMoving(RESTING)
  }

  if (home.kind === "unheard") return null
  const words = home.kind === "here" ? "Home runs here." : `Home runs on ${runsOn(home)}.`
  return (
    <div data-move-home={machine}>
      <div className={ROW}>
        <span className="text-muted">
          <Icon name="home" size={14} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col py-1">
          <span className="font-medium">Home</span>
          {moving.kind === "moving" ? (
            <span role="status" className="text-meta text-muted">{`Moving Home to ${name}`}</span>
          ) : (
            <span className="text-meta text-muted">{words}</span>
          )}
        </span>
        {home.kind === "elsewhere" && moving.kind !== "moving" ? (
          <Press kind="quiet" icon="home" onClick={() => setMoving({ kind: "asking" })}>
            Move Home here
          </Press>
        ) : null}
      </div>
      <Note notice={told} />
      {moving.kind === "asking" ? (
        <Confirm title={`Move Home to ${name}?`} verb="Move Home" icon="home" onConfirm={() => void moved()} onCancel={() => setMoving(RESTING)}>
          {moveLines(name).map((line) => (
            <p key={line} className="m-0 pb-1">
              {line}
            </p>
          ))}
        </Confirm>
      ) : null}
    </div>
  )
}
