/**
 * The shared `@ui/` layer the templates lean on: a context's sessions as
 * the kit's rows (page 1: dot · name · word · hand · chips · age). One
 * place to read a session's state off the wire, so every template's list
 * speaks the same state language (h1).
 */

import { ageOf, Row, STATE_WORD, useRuntime, type LifeState, type RegionProps, type RegionStage } from "tend/kit"

type WireSession = RegionProps["sessions"][number]

/** The state word a session on the wire wears (a template's reading of h1). */
export const stateOf = (session: WireSession): LifeState => {
  if (!session.alive) return "resting"
  switch (session.conversation?.status) {
    case "running":
    case "compacting":
      return "working"
    case "waiting":
      return "needs"
    case "exited":
      return "returned"
    default:
      return "settled"
  }
}

export function SessionRows({
  sessions,
  stage,
  now = Date.now(),
}: {
  readonly sessions: readonly WireSession[]
  readonly stage?: RegionStage
  readonly now?: number
}) {
  /* The rename verb the shell lends (§5) is the row's; the rest of the
     hand is the ⋯ menu the stage anchors. */
  const { affordances, context } = useRuntime()
  return (
    <>
      {sessions.map((session) => {
        const state = stateOf(session)
        const whole = context.sessions.find((candidate) => candidate.id === session.id)
        return (
          <Row
            key={session.id}
            name={session.displayName.length > 0 ? session.displayName : session.id}
            state={state}
            word={STATE_WORD[state]}
            age={session.createdAt === undefined ? "" : ageOf(session.createdAt, now)}
            {...(session.conversation?.statusLine === undefined ? {} : { hand: session.conversation.statusLine })}
            {...(session.conversation?.model === undefined ? {} : { chips: [session.conversation.model] })}
            {...(stage?.openSession === undefined ? {} : { onOpen: () => stage.openSession!(session.id, "replace"), onOpenBeside: () => stage.openSession!(session.id, "beside") })}
            {...(stage?.sessionMenu === undefined
              ? {}
              : { onMore: (event) => stage.sessionMenu!(session.id, { x: event.clientX, y: event.clientY }) })}
            {...(affordances === undefined || whole === undefined
              ? {}
              : { onRename: () => void affordances.rename(whole, whole.displayName).catch(() => {}) })}
          />
        )
      })}
    </>
  )
}
