import { afterEach, expect, test } from "bun:test"
import { fakeAgent } from "../../../../packages/tend/src/testing"
import type { AgentProgram, ChildTransport, ConversationEvent, UsageLimit } from "../../../../packages/tend/src/index"
import { PERSON } from "./conversation-host"
import { until } from "./test-support/waits"
import { cleanUpConversationWorlds, piProgram, recordOf, runOf, spawnSettled } from "./test-support/conversation-host-world"
import { BACKLOG_ACTIONS, DECLARED_STARTED, SPEC_REF, declaredActionsWorld, stampSpec } from "./test-support/declared-actions-world"

afterEach(cleanUpConversationWorlds)

const SPENT: UsageLimit = { window: "seven_day", resetsAt: new Date(DECLARED_STARTED + 7 * 86_400_000).toISOString(), exhausted: true, detail: "rejected" }
const CUE = "spend it all"

const limitedOn = (base: AgentProgram): AgentProgram => {
  const decode: ChildTransport["decode"] = (frame, memo, state) => {
    const fold = base.transport.decode(frame, memo, state)
    const isCued = fold.events.some(event => event.kind === "item" &&
      event.item.parts.some(part => part.kind === "text" && part.text.endsWith(CUE)))
    const heard: ConversationEvent = { kind: "limit", limit: SPENT, isTurnRefused: true }
    return isCued ? { ...fold, events: [...fold.events, heard] } : fold
  }
  return Object.freeze({ ...base, transport: { ...base.transport, decode } })
}

const named = (id: string): AgentProgram => ({ ...fakeAgent({ executable: process.execPath }), id })

const MOVES: readonly (readonly [string, () => AgentProgram, () => AgentProgram])[] = [
  ["pi · kimi to pi · tend-base", () => limitedOn(piProgram("pi-kimi")), () => piProgram("pi-tend-base")],
  ["claude-code to pi", () => limitedOn(named("claude-code")), () => piProgram("pi")],
]

test.each(MOVES)("a spec session moved on its limit from %s lists the same station actions after the move, from its first listing on", async (_label, source, target) => {
  const from = source()
  const to = target()
  const { host, writer, actionsListedFor, listedAtStart } = await declaredActionsWorld([from, to])
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "crisp-beaver", program: from }, "spec THE-6534")
  await stampSpec(writer, id)
  try {
    const before = await actionsListedFor(recordOf(writer, id)!.token)
    expect(before).toEqual(BACKLOG_ACTIONS)
    await host.prompt(id, { delivery: "queue", recall: null, message: CUE }, PERSON)
    await until(() => runOf(writer, id).program === to.id && recordOf(writer, id)!.alive ? true : undefined, `the move to ${to.id}`)
    expect(recordOf(writer, id)!.refs).toEqual([SPEC_REF])
    expect(listedAtStart.find(listing => listing.token === recordOf(writer, id)!.token)?.actions).toEqual(before)
    expect(await actionsListedFor(recordOf(writer, id)!.token)).toEqual(before)
  } finally {
    await host.rest(id, "person")
  }
}, 20_000)
