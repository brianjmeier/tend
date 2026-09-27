import { encodeStreamObject, STREAM_BOARD_MAX_BYTES } from "../../../protocol/src/stream-objects"
import { describe, expect, test } from "bun:test"

import { TEND_BUILD_ID } from "../../../protocol/src/wire-vocabulary"
import {
  createBoardStreamConsumer,
  createBoardStreamByteConsumer,
  type BoardStreamHandlers,
} from "./board-stream"
import type { TendBoardSnapshot } from "../../../protocol/src/client"

test("a context's defaults ride the snapshot exactly, and a stray key inside them refuses the frame", () => {
  const decodeOne = (context: unknown) => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(snapshotLine({ revision: 1, contexts: [context] }, 2))
    return world
  }
  const withModel = decodeOne(
    wireContext({ defaults: { model: { provider: "litellm", modelId: "gpt-5.6" } } }),
  )
  expect(withModel.snapshots[0]?.contexts[0]?.defaults).toEqual({
    model: { provider: "litellm", modelId: "gpt-5.6" },
  })
  expect("defaults" in (decodeOne(wireContext()).snapshots[0]?.contexts[0] ?? {})).toBe(false)
  expect(decodeOne(wireContext({ defaults: { thinking: "high" } })).snapshots).toEqual([])
  expect(
    decodeOne(wireContext({ defaults: { model: { provider: "litellm" } } })).snapshots,
  ).toEqual([])
})

test("a context's declared agent rides the snapshot as a program id (AG-03); an empty or non-string one refuses the frame", () => {
  const decodeOne = (context: unknown) => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(snapshotLine({ revision: 1, contexts: [context] }, 2))
    return world
  }
  expect(decodeOne(wireContext({ agent: "claude-code" })).snapshots[0]?.contexts[0]?.agent).toBe("claude-code")
  expect("agent" in (decodeOne(wireContext()).snapshots[0]?.contexts[0] ?? {})).toBe(false)
  expect(decodeOne(wireContext({ agent: "" })).snapshots).toEqual([])
  expect(decodeOne(wireContext({ agent: 7 })).snapshots).toEqual([])
  /* The agent's face beside its id — its name and an authored mark — so
     the start picker wears it before any read; a face without the id, a
     name that is not one glance line and a mark that is not path data
     refuse the frame. */
  const face = { agent: "acme-agent", agentLabel: "Acme agent", agentIcon: "M12 3 L22 20 L2 20 Z" }
  expect(decodeOne(wireContext(face)).snapshots[0]?.contexts[0]).toMatchObject(face)
  expect(decodeOne(wireContext({ agentLabel: "Acme agent" })).snapshots).toEqual([])
  expect(decodeOne(wireContext({ agent: "acme-agent", agentLabel: "Acme\nagent" })).snapshots).toEqual([])
  expect(decodeOne(wireContext({ agent: "acme-agent", agentIcon: "<svg/>" })).snapshots).toEqual([])
})

test("a context's owner rides the snapshot as its session id; a non-string owner refuses the frame", () => {
  const decodeOne = (context: unknown) => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(snapshotLine({ revision: 1, contexts: [context] }, 2))
    return world
  }
  expect(decodeOne(wireContext({ ownerSessionId: "sess-owner" })).snapshots[0]?.contexts[0]?.ownerSessionId).toBe("sess-owner")
  expect("ownerSessionId" in (decodeOne(wireContext()).snapshots[0]?.contexts[0] ?? {})).toBe(false)
  expect(decodeOne(wireContext({ ownerSessionId: 7 })).snapshots).toEqual([])
})

test("a context's request counts ride the snapshot as two counts; anything else refuses the frame", () => {
  const decodeOne = (context: unknown) => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(snapshotLine({ revision: 1, contexts: [context] }, 2))
    return world
  }
  expect(decodeOne(wireContext({ requests: { waiting: 2, asked: 0 } })).snapshots[0]?.contexts[0]?.requests).toEqual({ waiting: 2, asked: 0 })
  expect("requests" in (decodeOne(wireContext()).snapshots[0]?.contexts[0] ?? {})).toBe(false)
  expect(decodeOne(wireContext({ requests: { waiting: 1 } })).snapshots).toEqual([])
  expect(decodeOne(wireContext({ requests: { waiting: -1, asked: 0 } })).snapshots).toEqual([])
  expect(decodeOne(wireContext({ requests: { waiting: 1, asked: 0, bodies: [] } })).snapshots).toEqual([])
})

const wireContext = (overrides: Record<string, unknown> = {}) => ({
  id: "pr-babysitters",
  title: "PR Babysitters",
  updatedRevision: 12,
  draw: { anything: ["opaque"] },
  view: null,
  pendingVersion: null,
  sessions: [
    {
      id: "sess-a1",
      displayName: "PR #15",
      alive: true,
      machine: "local",
      terminal: "zellij",
      mail: { revision: 0, count: 0 },
      card: { context: { title: "PR #15" }, agent: null },
    },
  ],
  frame: null,
  ...overrides,
})

const collect = () => {
  const snapshots: TendBoardSnapshot[] = []
  const failures: string[] = []
  const skews: string[] = []
  let closed = 0
  const handlers: BoardStreamHandlers = {
    onSnapshot: (snapshot) => {
      snapshots.push(snapshot)
    },
    onProtocolFailure: (detail) => {
      failures.push(detail)
    },
    onBuildSkew: (buildId) => {
      skews.push(buildId)
    },
    onClosed: () => {
      closed += 1
    },
  }
  return {
    snapshots,
    failures,
    skews,
    closed: () => closed,
    handlers,
  }
}

const opening = (consumer: { receive: (event: unknown) => void }, streamId = "s-1") => {
  consumer.receive({
    protocolVersion: 1,
    daemonInstanceId: "d-1",
    streamId,
    sequence: 0,
    type: "hello",
    buildId: TEND_BUILD_ID,
  })
  consumer.receive({
    protocolVersion: 1,
    daemonInstanceId: "d-1",
    streamId,
    sequence: 1,
    type: "status",
    status: "ready",
  })
}

const snapshotLine = (
  snapshot: unknown,
  sequence: number,
  streamId = "s-1",
) => ({
  protocolVersion: 1,
  daemonInstanceId: "d-1",
  streamId,
  sequence,
  type: "snapshot",
  snapshot,
})

describe("createBoardStreamConsumer", () => {
  test("hello, status, snapshot — the board arrives", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(
      snapshotLine({ revision: 1, contexts: [wireContext()] }, 2),
    )
    expect(world.failures).toEqual([])
    expect(world.snapshots.length).toBe(1)
    const [snapshot] = world.snapshots
    expect(snapshot.revision).toBe(1)
    expect(snapshot.contexts[0].id).toBe("pr-babysitters")
    expect(snapshot.contexts[0].updatedRevision).toBe(12)
    expect(snapshot.contexts[0].draw).toEqual({ anything: ["opaque"] })
    expect(snapshot.contexts[0].sessions[0].card.context).toEqual({
      title: "PR #15",
    })
  })

  test("a conversation glance rides the session; a terminal session carries none", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    const conversation = {
      program: "pi",
      /* The program's face beside its catalog id: its name, and an
         authored program's own mark. */
      programLabel: "Pi",
      programIcon: "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20z",
      status: "waiting" as const,
      revision: 7,
      epoch: 2,
      pendingRequests: 1,
      model: "gpt-5.4",
      /* The card's second chip and the needs-you line (ledger 223, 127). */
      thinkingLevel: "xhigh",
      contextPercent: 61,
      question: "two scopes for THE-4335 — which one?",
      /* The ask's shape beside its words (R10). */
      ask: { requestId: "r1", kind: "select" as const, options: [{ value: "dashboard-only", label: "dashboard-only" }, { value: "shared", label: "shared" }] },
    }
    consumer.receive(
      snapshotLine(
        {
          revision: 1,
          contexts: [
            wireContext({
              sessions: [
                {
                  id: "sess-a1",
                  displayName: "PR #15",
                  alive: true,
                  machine: "local",
                  terminal: "zellij",
                  mail: { revision: 0, count: 0 },
                  card: { context: null, agent: null },
                  conversation,
                },
              ],
            }),
          ],
        },
        2,
      ),
    )
    expect(world.failures).toEqual([])
    expect(world.snapshots[0].contexts[0].sessions[0].conversation).toEqual(
      conversation,
    )

    consumer.receive(snapshotLine({ revision: 2, contexts: [wireContext()] }, 3))
    expect(world.failures).toEqual([])
    expect(
      Object.hasOwn(world.snapshots[1].contexts[0].sessions[0], "conversation"),
    ).toBe(false)
  })

  /* The desk a session was left on (DK-08). The decoder asks one thing of
     it — is it a string — and never what is inside: the shape belongs to
     the desk that wrote it, not to Tend core (D-01). */
  test("a session's remembered desk rides the snapshot as bytes, unread; a desk that is not a string refuses the frame, named", () => {
    const withDesk = (desk: unknown) => ({
      revision: 1,
      contexts: [
        wireContext({
          sessions: [
            {
              id: "sess-a1",
              displayName: "PR #15",
              alive: true,
              machine: "local",
              terminal: "zellij",
              mail: { revision: 0, count: 0 },
              card: { context: null, agent: null },
              desk,
            },
          ],
        }),
      ],
    })
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    const bytes = 'not json { "opened": \u27e8desk\u27e9'
    consumer.receive(snapshotLine(withDesk(bytes), 2))
    expect(world.failures).toEqual([])
    expect(world.snapshots[0].contexts[0].sessions[0].desk).toBe(bytes)

    /* Absent is the ordinary case — a Worker nobody has arranged. */
    consumer.receive(snapshotLine({ revision: 2, contexts: [wireContext()] }, 3))
    expect(world.failures).toEqual([])
    expect(Object.hasOwn(world.snapshots[1].contexts[0].sessions[0], "desk")).toBe(false)

    const refusing = collect()
    const other = createBoardStreamConsumer(refusing.handlers)
    opening(other)
    other.receive(snapshotLine(withDesk({ opened: ["chat"] }), 2))
    expect(refusing.failures.join(" ")).toContain("desk must be a string")
  })

  test("a conversation's boards ride the glance whole; a stray key inside a shape refuses the frame, named", () => {
    const receive = (conversation: unknown) => {
      const world = collect()
      const consumer = createBoardStreamConsumer(world.handlers)
      opening(consumer)
      consumer.receive(
        snapshotLine(
          {
            revision: 1,
            contexts: [
              wireContext({
                sessions: [
                  {
                    id: "sess-plan",
                    displayName: "Planner",
                    alive: true,
                    machine: "local",
                    terminal: "zellij",
                    mail: { revision: 0, count: 0 },
                    card: { context: null, agent: null },
                    conversation,
                  },
                ],
              }),
            ],
          },
          2,
        ),
      )
      return world
    }
    const summary = { program: "pi", status: "idle", revision: 0, epoch: 1, pendingRequests: 0 }
    const board = {
      name: "plan",
      revision: 3,
      shapes: [
        { id: "a", kind: "rect" as const, x: 0, y: 0, w: 100, h: 40, text: "parser" },
        { id: "w", kind: "ellipse" as const, x: 200, y: 0, w: 60, h: 60, link: { session: "sess-w" } },
        { id: "aw", kind: "arrow" as const, from: "a", to: "w", text: "then" },
        { id: "n", kind: "text" as const, x: 0, y: 100, text: "notes" },
      ],
      selection: ["a"],
    }
    const drawn = receive({ ...summary, boards: { plan: board } })
    expect(drawn.failures).toEqual([])
    expect(drawn.snapshots[0].contexts[0].sessions[0].conversation?.boards).toEqual({ plan: board })
    expect(
      Object.hasOwn(receive(summary).snapshots[0].contexts[0].sessions[0].conversation!, "boards"),
    ).toBe(false)

    const stray = receive({
      ...summary,
      boards: { plan: { ...board, shapes: [{ ...board.shapes[0], fill: "red" }] } },
    })
    expect(stray.snapshots).toEqual([])
    expect(stray.failures[0]).toMatch(/conversation\.boards\.plan\.shapes\[0\] carries an unknown key "fill"/)
    expect(receive({ ...summary, boards: {} }).failures[0]).toMatch(/at least one board/)
  })

  test("a context's own boards ride the context whole; a stray key inside refuses the frame, named", () => {
    const receive = (context: Record<string, unknown>) => {
      const world = collect()
      const consumer = createBoardStreamConsumer(world.handlers)
      opening(consumer)
      consumer.receive(snapshotLine({ revision: 1, contexts: [wireContext(context)] }, 2))
      return world
    }
    const board = {
      revision: 2,
      shapes: [
        { id: "reg", kind: "rect" as const, x: 0, y: 0, w: 160, h: 60, text: "registry" },
        { id: "rls", kind: "rect" as const, x: 260, y: 0, w: 160, h: 60, text: "RLS" },
        { id: "flow", kind: "arrow" as const, from: "reg", to: "rls" },
      ],
    }
    const drawn = receive({ boards: { "pr:3075": board } })
    expect(drawn.failures).toEqual([])
    expect(drawn.snapshots[0].contexts[0].boards).toEqual({ "pr:3075": board })
    expect(Object.hasOwn(receive({}).snapshots[0].contexts[0], "boards")).toBe(false)

    const stray = receive({
      boards: { "pr:3075": { ...board, shapes: [{ ...board.shapes[0], fill: "red" }] } },
    })
    expect(stray.snapshots).toEqual([])
    expect(stray.failures[0]).toMatch(/contexts\[0\]\.boards\.pr:3075\.shapes\[0\] carries an unknown key "fill"/)
  })

  test("a conversation glance outside the vocabulary is refused, named", () => {
    const receiveConversation = (conversation: unknown) => {
      const world = collect()
      const consumer = createBoardStreamConsumer(world.handlers)
      opening(consumer)
      consumer.receive(
        snapshotLine(
          {
            revision: 1,
            contexts: [
              wireContext({
                sessions: [
                  {
                    id: "sess-a1",
                    displayName: "PR #15",
                    alive: true,
                    machine: "local",
                    terminal: "zellij",
                    mail: { revision: 0, count: 0 },
                    card: { context: null, agent: null },
                    conversation,
                  },
                ],
              }),
            ],
          },
          2,
        ),
      )
      return world
    }
    const summary = {
      program: "pi",
      status: "idle",
      revision: 0,
      epoch: 1,
      pendingRequests: 0,
    }

    expect(
      receiveConversation({ ...summary, status: "vibing" }).failures[0],
    ).toMatch(/vibing/)
    expect(
      receiveConversation({ ...summary, transcript: "hi" }).failures[0],
    ).toMatch(/transcript/)
    expect(
      receiveConversation({ ...summary, contextPercent: 101 }).failures[0],
    ).toMatch(/contextPercent/)
    expect(
      receiveConversation({ ...summary, thinkingLevel: 3 }).failures[0],
    ).toMatch(/thinkingLevel/)
    expect(
      receiveConversation({ ...summary, programLabel: "two\nlines" }).failures[0],
    ).toMatch(/programLabel/)
    expect(
      receiveConversation({ ...summary, programIcon: '<svg onload="x"/>' }).failures[0],
    ).toMatch(/programIcon/)
    expect(
      receiveConversation({ ...summary, question: "a".repeat(141) }).failures[0],
    ).toMatch(/question/)
    expect(
      receiveConversation({ ...summary, ask: { requestId: "r1", kind: "editor" } }).failures[0],
    ).toMatch(/ask\.kind/)
    expect(
      receiveConversation({ ...summary, ask: { requestId: "r1", kind: "text", options: [] } }).failures[0],
    ).toMatch(/options/)
    /* A permission carries its verdicts; only a select takes the person's own words. */
    expect(
      receiveConversation({ ...summary, ask: { requestId: "r1", kind: "permission", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }], allowFreeform: true } }).failures[0],
    ).toMatch(/allowFreeform/)
    /* A secret's address rides a secret alone, and is a web address. */
    expect(
      receiveConversation({ ...summary, ask: { requestId: "r1", kind: "text", open: "https://x.test/a" } }).failures[0],
    ).toMatch(/open/)
    expect(
      receiveConversation({ ...summary, ask: { requestId: "r1", kind: "secret", open: "file:///etc/passwd" } }).failures[0],
    ).toMatch(/web address/)
    expect(receiveConversation({ ...summary, ask: { requestId: "r1", kind: "secret", open: "https://x.test/a" } }).failures).toEqual([])
    expect(receiveConversation({ ...summary, ask: { requestId: "r1", kind: "secret" } }).failures).toEqual([])
    /* An older daemon says neither, and its glance still lands. */
    expect(receiveConversation(summary).failures).toEqual([])
  })

  test("machine pins ride the snapshot, and a board without them carries none", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(
      snapshotLine(
        {
          revision: 1,
          contexts: [wireContext()],
          machinePins: [
            {
              contextId: "pr-babysitters",
              pinned: "dev-brian",
              declared: "local",
            },
          ],
        },
        2,
      ),
    )
    expect(world.failures).toEqual([])
    expect(world.snapshots[0].machinePins).toEqual([
      { contextId: "pr-babysitters", pinned: "dev-brian", declared: "local" },
    ])

    consumer.receive(snapshotLine({ revision: 2, contexts: [wireContext()] }, 3))
    expect(world.failures).toEqual([])
    expect(world.snapshots[1].machinePins).toEqual([])
  })

  test("an older daemon's retired Inbox feed is dropped unread, never a refused snapshot", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(
      snapshotLine(
        { revision: 1, contexts: [wireContext()], inbox: { items: [{ id: "ask", kind: "needs" }], unread: 1 } },
        2,
      ),
    )
    expect(world.failures).toEqual([])
    expect(world.snapshots).toHaveLength(1)
    expect(Object.keys(world.snapshots[0])).not.toContain("inbox")
    expect(world.snapshots[0].revision).toBe(1)
  })

  test("a machine pin the wire never promised is a protocol failure", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(
      snapshotLine(
        {
          revision: 1,
          contexts: [wireContext()],
          machinePins: [
            {
              contextId: "pr-babysitters",
              pinned: "dev-brian",
              declared: "local",
              since: "yesterday",
            },
          ],
        },
        2,
      ),
    )
    expect(world.snapshots).toEqual([])
    expect(world.failures[0]).toContain('machinePins[0] carries an unknown key "since"')
  })

  test("a context without its live recency stamp is a protocol failure", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    const { updatedRevision: _, ...legacyContext } = wireContext()
    opening(consumer)
    consumer.receive(
      snapshotLine({ revision: 12, contexts: [legacyContext] }, 2),
    )
    expect(world.snapshots).toEqual([])
    expect(world.failures[0]).toContain("updatedRevision")
  })

  test.each([-1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
    "a malformed live recency stamp %p is a protocol failure",
    (updatedRevision) => {
      const world = collect()
      const consumer = createBoardStreamConsumer(world.handlers)
      opening(consumer)
      consumer.receive(
        snapshotLine({ revision: 12, contexts: [wireContext({ updatedRevision })] }, 2),
      )
      expect(world.snapshots).toEqual([])
      expect(world.failures[0]).toContain(
        "contexts[0].updatedRevision must be a non-negative integer",
      )
    },
  )

  test("a hello from a different build is skew, not corruption", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    consumer.receive({
      protocolVersion: 1,
      daemonInstanceId: "d-1",
      streamId: "s-1",
      sequence: 0,
      type: "hello",
      buildId: "9.9.9",
    })
    expect(world.skews).toEqual(["9.9.9"])
    expect(world.failures).toEqual([])
  })

  test("a hello accepts the remote artifact generation", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    consumer.receive({
      protocolVersion: 1,
      daemonInstanceId: "d-1",
      streamId: "s-1",
      sequence: 0,
      type: "hello",
      buildId: TEND_BUILD_ID,
      artifactGeneration: "a".repeat(64),
    })
    expect(world.skews).toEqual([])
    expect(world.failures).toEqual([])
  })

  test("a hello refuses a malformed artifact generation", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    consumer.receive({
      protocolVersion: 1,
      daemonInstanceId: "d-1",
      streamId: "s-1",
      sequence: 0,
      type: "hello",
      buildId: TEND_BUILD_ID,
      artifactGeneration: "not-a-generation",
    })
    expect(world.failures).toEqual([
      "hello carries a malformed artifactGeneration",
    ])
  })

  test("an unknown key on a context is a labeled protocol failure, never a silent skip", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(
      snapshotLine(
        { revision: 1, contexts: [wireContext({ surprise: true })] },
        2,
      ),
    )
    expect(world.snapshots).toEqual([])
    expect(world.failures.length).toBe(1)
    expect(world.failures[0]).toContain("surprise")
  })

  test("the mail summary is decoded, and a line without one is refused loudly", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)

    consumer.receive(
      snapshotLine(
        {
          revision: 1,
          contexts: [
            wireContext({
              sessions: [
                {
                  id: "sess-a1",
                  displayName: "PR #15",
                  alive: true,
                  machine: "local",
                  terminal: "zellij",
                  mail: { revision: 4, count: 3 },
                  card: { context: null, agent: null },
                },
              ],
            }),
          ],
        },
        2,
      ),
    )
    expect(world.failures).toEqual([])
    expect(world.snapshots[0]!.contexts[0]!.sessions[0]!.mail).toEqual({
      revision: 4,
      count: 3,
    })

    const withoutMail = wireContext()
    delete (withoutMail.sessions[0] as Record<string, unknown>).mail
    consumer.receive(
      snapshotLine({ revision: 2, contexts: [withoutMail] }, 3),
    )
    expect(world.snapshots).toHaveLength(1)
    expect(world.failures[0]).toContain('contexts[0].sessions[0] is missing "mail"')

    const negative = wireContext()
    ;(negative.sessions[0] as Record<string, unknown>).mail = {
      revision: -1,
      count: 0,
    }
    consumer.receive(snapshotLine({ revision: 3, contexts: [negative] }, 4))
    expect(world.failures[1]).toContain(
      "contexts[0].sessions[0].mail.revision must be a non-negative integer",
    )
  })

  test("a session's subtitle rides the board (the SDK's rename sets one) and a line without one decodes the same", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    const titled = wireContext()
    ;(titled.sessions[0] as Record<string, unknown>).subtitle = "Kimi K2 · Modal"
    consumer.receive(snapshotLine({ revision: 1, contexts: [titled] }, 2))
    expect(world.failures).toEqual([])
    expect(world.snapshots[0]!.contexts[0]!.sessions[0]!.subtitle).toBe("Kimi K2 · Modal")
    consumer.receive(snapshotLine({ revision: 2, contexts: [wireContext()] }, 3))
    expect(world.failures).toEqual([])
    expect(world.snapshots[1]!.contexts[0]!.sessions[0]).not.toHaveProperty("subtitle")
    const empty = wireContext()
    ;(empty.sessions[0] as Record<string, unknown>).subtitle = 7
    consumer.receive(snapshotLine({ revision: 3, contexts: [empty] }, 4))
    expect(world.failures[0]).toContain("contexts[0].sessions[0].subtitle must be a string")
  })

  test("a session's refs ride the board; a line without them decodes the same; a ref the board cannot read is refused by name", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    const onTicket = { kind: "ticket", id: "TEN-12", url: "https://linear.app/t/TEN-12", target: { context: "backlog", desk: "TEN-12" } }
    const onSubject = wireContext()
    ;(onSubject.sessions[0] as Record<string, unknown>).refs = [onTicket, { kind: "pr", id: "41" }]
    consumer.receive(snapshotLine({ revision: 1, contexts: [onSubject] }, 2))
    expect(world.failures).toEqual([])
    expect(world.snapshots[0]!.contexts[0]!.sessions[0]!.refs).toEqual([onTicket, { kind: "pr", id: "41" }])
    consumer.receive(snapshotLine({ revision: 2, contexts: [wireContext()] }, 3))
    expect(world.failures).toEqual([])
    expect(world.snapshots[1]!.contexts[0]!.sessions[0]).not.toHaveProperty("refs")
    const nameless = wireContext()
    ;(nameless.sessions[0] as Record<string, unknown>).refs = [{ id: "41" }]
    consumer.receive(snapshotLine({ revision: 3, contexts: [nameless] }, 4))
    expect(world.failures[0]).toContain('contexts[0].sessions[0].refs[0] is missing "kind"')
    const strayTarget = wireContext()
    ;(strayTarget.sessions[0] as Record<string, unknown>).refs = [{ kind: "pr", id: "41", target: { context: "prs", desk: "41", tab: "x" } }]
    consumer.receive(snapshotLine({ revision: 4, contexts: [strayTarget] }, 5))
    expect(world.failures[1]).toContain('contexts[0].sessions[0].refs[0].target carries an unknown key "tab"')
  })

  test("a session's input revision reaches views, while an invalid one refuses the frame", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    const changed = wireContext()
    ;(changed.sessions[0] as Record<string, unknown>).inputRevision = 4
    consumer.receive(snapshotLine({ revision: 1, contexts: [changed] }, 2))
    expect(world.snapshots[0]?.contexts[0]?.sessions[0]?.inputRevision).toBe(4)
    const invalid = wireContext()
    ;(invalid.sessions[0] as Record<string, unknown>).inputRevision = -1
    consumer.receive(snapshotLine({ revision: 2, contexts: [invalid] }, 3))
    expect(world.failures[0]).toContain("inputRevision must be a non-negative integer")
  })

  test("draw and both card slots are exempt — any JSON shape rides through", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    const oddDraw = { type: "unrecognized", nested: [{ deep: { keys: 1 } }] }
    consumer.receive(
      snapshotLine(
        {
          revision: 1,
          contexts: [
            wireContext({
              draw: oddDraw,
              sessions: [
                {
                  id: "s",
                  displayName: "S",
                  alive: false,
                  machine: "local",
                  terminal: "tmux",
                  mail: { revision: 0, count: 0 },
                  card: { context: oddDraw, agent: oddDraw },
                },
              ],
            }),
          ],
        },
        2,
      ),
    )
    expect(world.failures).toEqual([])
    expect(world.snapshots[0].contexts[0].draw).toEqual(oddDraw)
    expect(world.snapshots[0].contexts[0].sessions[0].card.agent).toEqual(
      oddDraw,
    )
  })

  test("a frame kind outside the pinned list is refused", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(
      snapshotLine(
        {
          revision: 1,
          contexts: [
            wireContext({ frame: { kind: "vibes-off", detail: "no" } }),
          ],
        },
        2,
      ),
    )
    expect(world.snapshots).toEqual([])
    expect(world.failures[0]).toContain("vibes-off")
  })

  test("a known frame rides through", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(
      snapshotLine(
        {
          revision: 1,
          contexts: [
            wireContext({
              frame: { kind: "loop-failing", detail: "poll: gh timeout" },
            }),
          ],
        },
        2,
      ),
    )
    expect(world.snapshots[0].contexts[0].frame).toEqual({
      kind: "loop-failing",
      detail: "poll: gh timeout",
    })
  })

  test("a stale revision is ignored — clients keep the newest board", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(snapshotLine({ revision: 5, contexts: [] }, 2))
    consumer.receive(snapshotLine({ revision: 3, contexts: [] }, 3))
    consumer.receive(snapshotLine({ revision: 6, contexts: [] }, 4))
    expect(world.snapshots.map((snapshot) => snapshot.revision)).toEqual([
      5, 6,
    ])
    expect(world.failures).toEqual([])
  })

  test("a sequence gap is a protocol failure", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(snapshotLine({ revision: 1, contexts: [] }, 5))
    expect(world.failures.length).toBe(1)
  })

  test("an envelope missing its type is refused", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    consumer.receive({
      protocolVersion: 1,
      daemonInstanceId: "d-1",
      streamId: "s-1",
      sequence: 0,
    })
    expect(world.failures.length).toBe(1)
  })

  test("a session missing a fact is refused, naming the path", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(
      snapshotLine(
        {
          revision: 1,
          contexts: [
            wireContext({
              sessions: [
                {
                  id: "s",
                  displayName: "S",
                  alive: true,
                  machine: "local",
                  card: { context: null, agent: null },
                },
              ],
            }),
          ],
        },
        2,
      ),
    )
    expect(world.snapshots).toEqual([])
    expect(world.failures[0]).toContain("terminal")
  })

  test("a view href rides through", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(
      snapshotLine(
        {
          revision: 1,
          contexts: [
            wireContext({
              view: { href: "/v1/views/x/abc", fingerprint: "abc" },
            }),
          ],
        },
        2,
      ),
    )
    expect(world.snapshots[0].contexts[0].view).toEqual({
      href: "/v1/views/x/abc",
      fingerprint: "abc",
    })
  })

  test("a pending version rides through as the one strict ready fact", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(
      snapshotLine(
        {
          revision: 1,
          contexts: [
            wireContext({ pendingVersion: { fingerprint: "ready456" } }),
          ],
        },
        2,
      ),
    )
    expect(world.snapshots[0].contexts[0].pendingVersion).toEqual({
      fingerprint: "ready456",
    })
  })
})

test("a framed board larger than the old line cap publishes its opaque draw atomically", async () => {
  const world = collect(); const consumer = createBoardStreamByteConsumer(world.handlers)
  opening({ receive: event => { consumer.receive(new TextEncoder().encode(JSON.stringify(event) + "\n")) } })
  const snapshot = { revision: 1, contexts: [wireContext({ draw: { opaque: "x".repeat(5 * 1024 * 1024) } })] }
  const records = await Array.fromAsync(encodeStreamObject(snapshotLine(snapshot, 2), { maxObjectBytes: STREAM_BOARD_MAX_BYTES }))
  for (const record of records.slice(0,-1)) { await consumer.receive(record); expect(world.snapshots).toHaveLength(0) }
  await consumer.receive(records.at(-1)!); expect(world.snapshots[0]).toEqual({ ...snapshot, machinePins: [] }); expect(world.failures).toEqual([]); consumer.cancel()
})
