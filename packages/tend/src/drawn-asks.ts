import { stampOf } from "../../world/src/index"
import { AskId, type Answer, type Raising, type TendyId } from "../../protocol/src/index"
import { refused } from "./answers"
import type { BoundAsk, Describer, Describing, DrawnAsk } from "./describe"

export type KnownAsk = { readonly id: AskId; readonly key: string | null; readonly open: boolean }

export type Binds = { readonly kind: "keep"; readonly ask: AskId } | { readonly kind: "raise" }

export type AsksHere = {
  readonly known: (tendy: TendyId, ask: AskId) => KnownAsk | null
  readonly openKeyed: (tendy: TendyId, key: string) => KnownAsk | null
  readonly raise: (tendy: TendyId, raising: Raising) => Promise<Answer>
}

const MINUTE_MS = 60_000

export const ASK_IN_A_NOTE = "an Ask is drawn in a note with board.note, beside the parts it is about; the garden's description holds none"

export const bindingOf = (shown: readonly KnownAsk[], open: KnownAsk | null): Binds => {
  if (open !== null) return { kind: "keep", ask: open.id }
  const settled = shown.at(-1)
  return settled === undefined ? { kind: "raise" } : { kind: "keep", ask: settled.id }
}

export const raisingOf = (drawn: DrawnAsk, title: string, now: number): Raising => ({
  key: drawn.key,
  holdsUp: drawn.holdsUp,
  context: title,
  questions: [{ question: drawn.question, options: drawn.options.map((one) => ({ ...one, whole: null })), several: false }],
  wait: drawn.assumption === "" ? { kind: "blocks" } : { kind: "assumption", assumption: drawn.assumption },
  answerBy: stampOf(now + drawn.minutes * MINUTE_MS),
  argument: { kind: "none" },
  field: { kind: "choice" },
})

const raisedId = (answer: Answer): AskId | null => (answer.kind === "queued" && answer.condition.on.kind === "asks" ? (answer.condition.on.asks[0] ?? null) : null)

type Bound = { readonly kind: "bound"; readonly bound: readonly BoundAsk[] } | { readonly kind: "refused"; readonly answer: Answer }

const bindAll = async (tendy: TendyId, drawn: readonly DrawnAsk[], shown: readonly KnownAsk[], title: string, here: AsksHere, now: number): Promise<Bound> => {
  const bound: BoundAsk[] = []
  for (const one of drawn) {
    const binds = bindingOf(
      shown.filter((known) => known.key === one.key),
      here.openKeyed(tendy, one.key),
    )
    if (binds.kind === "keep") {
      bound.push({ statement: one.statement, ask: binds.ask, about: one.about })
      continue
    }
    const raised = await here.raise(tendy, raisingOf(one, title, now))
    const id = raisedId(raised)
    if (id === null) return { kind: "refused", answer: raised }
    bound.push({ statement: one.statement, ask: id, about: one.about })
  }
  return { kind: "bound", bound }
}

export type Asked = { readonly kind: "written"; readonly describing: Describing } | { readonly kind: "refused"; readonly answer: Answer }

export const askedFor = async (tendy: TendyId, describing: Describing, describer: Describer, shownText: string, here: AsksHere, now: number): Promise<Asked> => {
  if (describing.kind === "unnote") return { kind: "written", describing }
  const drawn = describer.drawnAsksIn(describing.statements)
  if (describing.kind === "statements") return drawn.kind === "drawn" && drawn.asks.length === 0 ? { kind: "written", describing } : { kind: "refused", answer: refused("invalid", ASK_IN_A_NOTE) }
  if (drawn.kind === "refused") return { kind: "refused", answer: refused("invalid", drawn.reasons.join("; ")) }
  if (drawn.asks.length === 0) return { kind: "written", describing }
  const shown = describer.askedIn(shownText).flatMap((id) => here.known(tendy, AskId.spelled(id)) ?? [])
  const bound = await bindAll(tendy, drawn.asks, shown, describing.title, here, now)
  return bound.kind === "refused" ? bound : { kind: "written", describing: { ...describing, statements: describer.boundIn(describing.statements, bound.bound) } }
}
