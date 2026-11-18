import { testClock } from "../../../protocol/src/test-clock"
import { encodeStreamObject, STREAM_BOARD_MAX_BYTES } from "../../../protocol/src/stream-objects"
import { describe, expect, test } from "bun:test"

import { TEND_BUILD_ID } from "../../../protocol/src/wire-vocabulary"
import { sameBuild } from "../../../protocol/src/build-version"
import {
  createBoardStreamConsumer,
  createBoardStreamByteConsumer,
  type BoardStreamHandlers,
} from "./board-stream"
import type { TendBoardSnapshot } from "../../../protocol/src/client"

test("a station's defaults ride the snapshot exactly, and a stray key inside them refuses the frame", () => {
  const decodeOne = (station: unknown) => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(snapshotLine({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [station] }, 2))
    return world
  }
  const withModel = decodeOne(
    wireStation({ defaults: { model: { provider: "litellm", modelId: "gpt-5.6" } } }),
  )
  expect(withModel.snapshots[0]?.stations[0]?.defaults).toEqual({
    model: { provider: "litellm", modelId: "gpt-5.6" },
  })
  expect("defaults" in (decodeOne(wireStation()).snapshots[0]?.stations[0] ?? {})).toBe(false)
  expect(decodeOne(wireStation({ defaults: { thinking: "high" } })).snapshots).toEqual([])
  expect(
    decodeOne(wireStation({ defaults: { model: { provider: "litellm" } } })).snapshots,
  ).toEqual([])
})

test("a station's declared agent rides the snapshot as a program id (AG-03); an empty or non-string one refuses the frame", () => {
  const decodeOne = (station: unknown) => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(snapshotLine({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [station] }, 2))
    return world
  }
  expect(decodeOne(wireStation({ agent: "claude-code" })).snapshots[0]?.stations[0]?.agent).toBe("claude-code")
  expect("agent" in (decodeOne(wireStation()).snapshots[0]?.stations[0] ?? {})).toBe(false)
  expect(decodeOne(wireStation({ agent: "" })).snapshots).toEqual([])
  expect(decodeOne(wireStation({ agent: 7 })).snapshots).toEqual([])
  const face = { agent: "acme-agent", agentLabel: "Acme agent", agentIcon: "M12 3 L22 20 L2 20 Z" }
  expect(decodeOne(wireStation(face)).snapshots[0]?.stations[0]).toMatchObject(face)
  expect(decodeOne(wireStation({ agentLabel: "Acme agent" })).snapshots).toEqual([])
  expect(decodeOne(wireStation({ agent: "acme-agent", agentLabel: "Acme\nagent" })).snapshots).toEqual([])
  expect(decodeOne(wireStation({ agent: "acme-agent", agentIcon: "<svg/>" })).snapshots).toEqual([])
})

test("the launching machine's resolved choice reaches the draft before any session, and malformed facts refuse the snapshot", () => {
  const decodeOne = (station: unknown) => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(snapshotLine({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [station] }, 2))
    return world
  }
  const launchPreview = { program: { id: "codex", label: "Codex" }, model: { kind: "named", value: "gpt-policy", name: "GPT Policy" }, effort: { kind: "named", name: "high" } } as const
  expect(decodeOne(wireStation({ launchPreview, sessions: [] })).snapshots[0]?.stations[0]?.launchPreview).toEqual(launchPreview)
  expect(decodeOne(wireStation({ launchPreview: { ...launchPreview, effort: { kind: "named", name: "high", token: "secret" } } })).snapshots).toEqual([])
})

test("a station's owner rides the snapshot as its session id; a non-string owner refuses the frame", () => {
  const decodeOne = (station: unknown) => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(snapshotLine({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [station] }, 2))
    return world
  }
  expect(decodeOne(wireStation({ ownerSessionId: "sess-owner" })).snapshots[0]?.stations[0]?.ownerSessionId).toBe("sess-owner")
  expect("ownerSessionId" in (decodeOne(wireStation()).snapshots[0]?.stations[0] ?? {})).toBe(false)
  expect(decodeOne(wireStation({ ownerSessionId: 7 })).snapshots).toEqual([])
})

test("a station's request counts ride the snapshot as two counts; anything else refuses the frame", () => {
  const decodeOne = (station: unknown) => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(snapshotLine({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [station] }, 2))
    return world
  }
  expect(decodeOne(wireStation({ requests: { waiting: 2, asked: 0 } })).snapshots[0]?.stations[0]?.requests).toEqual({ waiting: 2, asked: 0 })
  expect("requests" in (decodeOne(wireStation()).snapshots[0]?.stations[0] ?? {})).toBe(false)
  expect(decodeOne(wireStation({ requests: { waiting: 1 } })).snapshots).toEqual([])
  expect(decodeOne(wireStation({ requests: { waiting: -1, asked: 0 } })).snapshots).toEqual([])
  expect(decodeOne(wireStation({ requests: { waiting: 1, asked: 0, bodies: [] } })).snapshots).toEqual([])
})

const wireStation = (overrides: Record<string, unknown> = {}) => ({
  id: "pr-babysitters",
  title: "PR Babysitters",
  childRoles: [],
  updatedRevision: 12,
  draw: { anything: ["opaque"] },
  view: null,
  sessions: [
    {
      id: "sess-a1",
      callsign: "called-sess-a1",
      identityRevision: 0,
      displayName: "PR #15",
      alive: true,
      machine: "local",
      terminal: "zellij",
      mail: { revision: 0, count: 0 },
      board: { template: { id: "garden", regions: [] }, proposals: [] },
      card: { station: { title: "PR #15" }, agent: null },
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
    buildRule: sameBuild,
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
  test("Home's Tendy, each session's garden board and each station's roles ride the snapshot; a frame missing one or carrying a bad one is refused, named", () => {
    const decode = (snapshot: unknown) => {
      const world = collect()
      const consumer = createBoardStreamConsumer(world.handlers)
      opening(consumer)
      consumer.receive(snapshotLine(snapshot, 2))
      return world
    }
    const home = { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "tendy" as const, id: "sess-a1" } }
    const tendies = { id: "tendies", title: "Tendies", area: { column: 1, row: 1, columns: 6, rows: 2 }, component: "tendies", source: { name: "garden.tendies", params: {} } }
    const proposed = { template: { id: "garden", regions: [tendies] }, proposals: [{ id: "p-1", edit: { kind: "remove", region: "tendies" }, by: { kind: "role", role: "workers" }, at: "2026-11-11T10:00:00.000Z" }] }
    const withBoard = (board: unknown) => wireStation({ sessions: [{ ...wireStation().sessions[0]!, board }] })
    const read = decode({ revision: 1, homeGarden: home, stations: [{ ...withBoard(proposed), childRoles: ["workers", "reviewers"] }] })
    expect(read.snapshots[0]?.homeGarden).toEqual(home)
    expect(read.snapshots[0]?.stations[0]?.childRoles).toEqual(["workers", "reviewers"])
    expect(read.snapshots[0]?.stations[0]?.sessions[0]?.board).toEqual(proposed as never)
    expect(decode({ revision: 1, stations: [wireStation()] }).failures.join("\n")).toContain("homeGarden")
    expect(decode({ revision: 1, homeGarden: { board: home.board }, stations: [wireStation()] }).failures.join("\n")).toContain("homeGarden")
    const { childRoles: _roles, ...roleless } = wireStation()
    expect(decode({ revision: 1, homeGarden: home, stations: [roleless] }).failures.join("\n")).toContain("childRoles")
    expect(decode({ revision: 1, homeGarden: home, stations: [{ ...wireStation(), childRoles: ["workers", "workers"] }] }).failures.join("\n")).toContain('stations[0].childRoles repeats "workers"')
    const { board: _board, ...boardless } = wireStation().sessions[0]!
    expect(decode({ revision: 1, homeGarden: home, stations: [wireStation({ sessions: [boardless] })] }).failures.join("\n")).toContain("board")
    expect(decode({ revision: 1, homeGarden: home, stations: [withBoard({ template: { id: "garden", regions: [{ ...tendies, component: "sidebar" }] }, proposals: [] })] }).failures.join("\n"))
      .toContain("stations[0].sessions[0].board.template.regions[0].component is unknown")
    expect(decode({ revision: 1, homeGarden: home, stations: [withBoard({ template: { id: "garden", regions: [] }, proposals: [{ id: "p-1", edit: { kind: "paint" }, by: { kind: "person" }, at: "2026-11-11T10:00:00.000Z" }] })] }).failures.join("\n"))
      .toContain("stations[0].sessions[0].board.proposals[0].edit.kind is unknown")
  })

  test("hello, status, snapshot — the board arrives", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(
      snapshotLine({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation()] }, 2),
    )
    expect(world.failures).toEqual([])
    expect(world.snapshots.length).toBe(1)
    const [snapshot] = world.snapshots
    expect(snapshot.revision).toBe(1)
    expect(snapshot.stations[0].id).toBe("pr-babysitters")
    expect(snapshot.stations[0].updatedRevision).toBe(12)
    expect(snapshot.stations[0].draw).toEqual({ anything: ["opaque"] })
    expect(snapshot.stations[0].sessions[0].card.station).toEqual({
      title: "PR #15",
    })
  })

  test("a conversation glance rides the session; a terminal session carries none", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    const conversation = {
      program: "pi",
      programLabel: "Pi",
      programIcon: "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20z",
      status: "waiting" as const,
      revision: 7,
      epoch: 2,
      pendingRequests: 1, asks: { waiting: 0, open: 0 },
      model: "gpt-5.4",
      thinkingLevel: "xhigh",
      contextPercent: 61,
      question: "two scopes for THE-4335 — which one?",
      ask: { requestId: "r1", kind: "select" as const, options: [{ value: "dashboard-only", label: "dashboard-only" }, { value: "shared", label: "shared" }] },
    }
    consumer.receive(
      snapshotLine(
        {
          revision: 1,
          homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
          stations: [
            wireStation({
              sessions: [
                {
                  id: "sess-a1",
                  callsign: "called-sess-a1",
                  identityRevision: 0,
                  displayName: "PR #15",
                  alive: true,
                  machine: "local",
                  terminal: "zellij",
                  mail: { revision: 0, count: 0 },
                  board: { template: { id: "garden", regions: [] }, proposals: [] },
                  card: { station: null, agent: null },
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
    expect(world.snapshots[0].stations[0].sessions[0].conversation).toEqual(
      conversation,
    )

    consumer.receive(snapshotLine({ revision: 2, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation()] }, 3))
    expect(world.failures).toEqual([])
    expect(
      Object.hasOwn(world.snapshots[1].stations[0].sessions[0], "conversation"),
    ).toBe(false)
  })

  test("a session's remembered desk rides the snapshot as bytes, unread; a desk that is not a string refuses the frame, named", () => {
    const withDesk = (desk: unknown) => ({
      revision: 1,
      homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
      stations: [
        wireStation({
          sessions: [
            {
              id: "sess-a1",
              callsign: "called-sess-a1",
              identityRevision: 0,
              displayName: "PR #15",
              alive: true,
              machine: "local",
              terminal: "zellij",
              mail: { revision: 0, count: 0 },
              board: { template: { id: "garden", regions: [] }, proposals: [] },
              card: { station: null, agent: null },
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
    expect(world.snapshots[0].stations[0].sessions[0].desk).toBe(bytes)

    consumer.receive(snapshotLine({ revision: 2, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation()] }, 3))
    expect(world.failures).toEqual([])
    expect(Object.hasOwn(world.snapshots[1].stations[0].sessions[0], "desk")).toBe(false)

    const refusing = collect()
    const other = createBoardStreamConsumer(refusing.handlers)
    opening(other)
    other.receive(snapshotLine(withDesk({ opened: ["chat"] }), 2))
    expect(refusing.failures.join(" ")).toContain("desk must be a string")
  })

  test("a session's prompt clock rides the snapshot when present and is absent when not", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    const stamped = { id: "sess-a1", callsign: "called-sess-a1", identityRevision: 0, displayName: "PR #15", alive: true, machine: "local", terminal: "zellij", mail: { revision: 0, count: 0 }, board: { template: { id: "garden", regions: [] }, proposals: [] }, card: { station: null, agent: null }, lastPromptAt: "2026-09-03T11:05:00.000Z" }
    consumer.receive(snapshotLine({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation({ sessions: [stamped] })] }, 2))
    expect(world.failures).toEqual([])
    expect(world.snapshots[0].stations[0].sessions[0].lastPromptAt).toBe("2026-09-03T11:05:00.000Z")
    consumer.receive(snapshotLine({ revision: 2, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation()] }, 3))
    expect(world.failures).toEqual([])
    expect(Object.hasOwn(world.snapshots[1].stations[0].sessions[0], "lastPromptAt")).toBe(false)
  })

  test("an unlisted session rides the snapshot unlisted", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    const unlisted = { id: "sess-d", callsign: "called-sess-d", identityRevision: 0, displayName: "New worker", alive: true, machine: "local", terminal: "zellij", mail: { revision: 0, count: 0 }, board: { template: { id: "garden", regions: [] }, proposals: [] }, card: { station: null, agent: null }, unlisted: true }
    consumer.receive(snapshotLine({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation({ sessions: [unlisted] })] }, 2))
    expect(world.failures).toEqual([])
    expect(world.snapshots[0].stations[0].sessions[0].unlisted).toBe(true)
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
            homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
            stations: [
              wireStation({
                sessions: [
                  {
                    id: "sess-plan",
                    callsign: "called-sess-plan",
                    identityRevision: 0,
                    displayName: "Planner",
                    alive: true,
                    machine: "local",
                    terminal: "zellij",
                    mail: { revision: 0, count: 0 },
                    board: { template: { id: "garden", regions: [] }, proposals: [] },
                    card: { station: null, agent: null },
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
    const summary = { program: "pi", status: "idle", revision: 0, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } }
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
    expect(drawn.snapshots[0].stations[0].sessions[0].conversation?.boards).toEqual({ plan: board })
    expect(
      Object.hasOwn(receive(summary).snapshots[0].stations[0].sessions[0].conversation!, "boards"),
    ).toBe(false)

    const stray = receive({
      ...summary,
      boards: { plan: { ...board, shapes: [{ ...board.shapes[0], stroke: "red" }] } },
    })
    expect(stray.snapshots).toEqual([])
    expect(stray.failures[0]).toMatch(/conversation\.boards\.plan\.shapes\[0\] carries an unknown key "stroke"/)
    expect(receive({ ...summary, boards: {} }).failures[0]).toMatch(/at least one board/)
  })

  test("a station's own boards ride the station whole; a stray key inside refuses the frame, named", () => {
    const receive = (station: Record<string, unknown>) => {
      const world = collect()
      const consumer = createBoardStreamConsumer(world.handlers)
      opening(consumer)
      consumer.receive(snapshotLine({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation(station)] }, 2))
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
    expect(drawn.snapshots[0].stations[0].boards).toEqual({ "pr:3075": board })
    expect(Object.hasOwn(receive({}).snapshots[0].stations[0], "boards")).toBe(false)

    const stray = receive({
      boards: { "pr:3075": { ...board, shapes: [{ ...board.shapes[0], stroke: "red" }] } },
    })
    expect(stray.snapshots).toEqual([])
    expect(stray.failures[0]).toMatch(/stations\[0\]\.boards\.pr:3075\.shapes\[0\] carries an unknown key "stroke"/)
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
            homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
            stations: [
              wireStation({
                sessions: [
                  {
                    id: "sess-a1",
                    callsign: "called-sess-a1",
                    identityRevision: 0,
                    displayName: "PR #15",
                    alive: true,
                    machine: "local",
                    terminal: "zellij",
                    mail: { revision: 0, count: 0 },
                    board: { template: { id: "garden", regions: [] }, proposals: [] },
                    card: { station: null, agent: null },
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
      pendingRequests: 0, asks: { waiting: 0, open: 0 },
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
    expect(receiveConversation({ ...summary, waitingForAgent: { until: null } }).failures).toEqual([])
    expect(receiveConversation({ ...summary, waitingForAgent: { until: "2026-10-08T19:00:00.000Z" } }).failures).toEqual([])
    expect(
      receiveConversation({ ...summary, waitingForAgent: { until: "soon" } }).failures[0],
    ).toMatch(/waitingForAgent\.until must be a time/)
    expect(
      receiveConversation({ ...summary, waitingForAgent: {} }).failures[0],
    ).toMatch(/waitingForAgent/)
    expect(
      receiveConversation({ ...summary, ask: { requestId: "r1", kind: "editor" } }).failures[0],
    ).toMatch(/ask\.kind/)
    expect(
      receiveConversation({ ...summary, ask: { requestId: "r1", kind: "text", options: [] } }).failures[0],
    ).toMatch(/options/)
    expect(
      receiveConversation({ ...summary, ask: { requestId: "r1", kind: "permission", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }], allowFreeform: true } }).failures[0],
    ).toMatch(/allowFreeform/)
    expect(
      receiveConversation({ ...summary, ask: { requestId: "r1", kind: "text", open: "https://x.test/a" } }).failures[0],
    ).toMatch(/open/)
    expect(
      receiveConversation({ ...summary, ask: { requestId: "r1", kind: "secret", open: "file:///etc/passwd" } }).failures[0],
    ).toMatch(/web address/)
    expect(receiveConversation({ ...summary, ask: { requestId: "r1", kind: "secret", open: "https://x.test/a" } }).failures).toEqual([])
    expect(receiveConversation({ ...summary, ask: { requestId: "r1", kind: "secret" } }).failures).toEqual([])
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
          homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
          stations: [wireStation()],
          machinePins: [
            {
              stationId: "pr-babysitters",
              machineId: "dev-brian",
              isThisMachine: false,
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
      { stationId: "pr-babysitters", machineId: "dev-brian", isThisMachine: false, pinned: "dev-brian", declared: "local" },
    ])

    consumer.receive(snapshotLine({ revision: 2, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation()] }, 3))
    expect(world.failures).toEqual([])
    expect(world.snapshots[1].machinePins).toEqual([])
  })

  test("HOME's word that a peer is updating rides the snapshot, and a malformed one is a protocol failure", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    const update = { machineId: "brian@dev.internal", label: "dev-brian", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", phase: "settling" as const }
    consumer.receive(snapshotLine({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation()], machineUpdates: [update] }, 2))
    expect(world.failures).toEqual([])
    expect(world.snapshots[0].machineUpdates).toEqual([update])
    consumer.receive(snapshotLine({ revision: 2, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation()], machineUpdates: [{ ...update, to: 86 }] }, 3))
    expect(world.snapshots).toHaveLength(1)
    expect(world.failures[0]).toContain("machineUpdates[0].to")
    consumer.receive(snapshotLine({ revision: 3, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation()], machineUpdates: [{ ...update, phase: "loading" }] }, 4))
    expect(world.snapshots).toHaveLength(1)
    expect(world.failures[1]).toContain("machineUpdates[0].phase")
  })

  test("HOME's word that a machine is out of reach rides the snapshot, and a malformed one is a protocol failure", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    const away = { machineId: "brian@dev.internal", label: "dev-brian", since: "2026-11-13T21:56:00.000Z", cause: "the connection dropped", alerting: true }
    consumer.receive(snapshotLine({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation()], machinesOutOfReach: [away] }, 2))
    expect(world.failures).toEqual([])
    expect(world.snapshots[0].machinesOutOfReach).toEqual([away])
    consumer.receive(snapshotLine({ revision: 2, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation()], machinesOutOfReach: [{ ...away, alerting: "yes" }] }, 3))
    expect(world.snapshots).toHaveLength(1)
    expect(world.failures[0]).toContain("machinesOutOfReach[0].alerting")
  })

  test("an older daemon's retired Inbox feed is dropped unread, never a refused snapshot", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(
      snapshotLine(
        { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation()], inbox: { items: [{ id: "ask", kind: "needs" }], unread: 1 } },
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
          homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
          stations: [wireStation()],
          machinePins: [
            {
              stationId: "pr-babysitters",
              machineId: "dev-brian",
              isThisMachine: false,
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

  test("a station without its live recency stamp is a protocol failure", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    const { updatedRevision: _, ...legacyStation } = wireStation()
    opening(consumer)
    consumer.receive(
      snapshotLine({ revision: 12, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [legacyStation] }, 2),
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
        snapshotLine({ revision: 12, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation({ updatedRevision })] }, 2),
      )
      expect(world.snapshots).toEqual([])
      expect(world.failures[0]).toContain(
        "stations[0].updatedRevision must be a non-negative integer",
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

  test("an unknown key on a station is a labeled protocol failure, never a silent skip", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(
      snapshotLine(
        { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation({ surprise: true })] },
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
          homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
          stations: [
            wireStation({
              sessions: [
                {
                  id: "sess-a1",
                  callsign: "called-sess-a1",
                  identityRevision: 0,
                  displayName: "PR #15",
                  alive: true,
                  machine: "local",
                  terminal: "zellij",
                  mail: { revision: 4, count: 3 },
                  board: { template: { id: "garden", regions: [] }, proposals: [] },
                  card: { station: null, agent: null },
                },
              ],
            }),
          ],
        },
        2,
      ),
    )
    expect(world.failures).toEqual([])
    expect(world.snapshots[0]!.stations[0]!.sessions[0]!.mail).toEqual({
      revision: 4,
      count: 3,
    })

    const withoutMail = wireStation()
    delete (withoutMail.sessions[0] as Record<string, unknown>).mail
    consumer.receive(
      snapshotLine({ revision: 2, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [withoutMail] }, 3),
    )
    expect(world.snapshots).toHaveLength(1)
    expect(world.failures[0]).toContain('stations[0].sessions[0] is missing "mail"')

    const negative = wireStation()
    ;(negative.sessions[0] as Record<string, unknown>).mail = {
      revision: -1,
      count: 0,
    }
    consumer.receive(snapshotLine({ revision: 3, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [negative] }, 4))
    expect(world.failures[1]).toContain(
      "stations[0].sessions[0].mail.revision must be a non-negative integer",
    )
  })

  test("a session's subtitle rides the board (the SDK's rename sets one) and a line without one decodes the same", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    const titled = wireStation()
    ;(titled.sessions[0] as Record<string, unknown>).subtitle = "Kimi K2 · Modal"
    consumer.receive(snapshotLine({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [titled] }, 2))
    expect(world.failures).toEqual([])
    expect(world.snapshots[0]!.stations[0]!.sessions[0]!.subtitle).toBe("Kimi K2 · Modal")
    consumer.receive(snapshotLine({ revision: 2, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation()] }, 3))
    expect(world.failures).toEqual([])
    expect(world.snapshots[1]!.stations[0]!.sessions[0]).not.toHaveProperty("subtitle")
    const empty = wireStation()
    ;(empty.sessions[0] as Record<string, unknown>).subtitle = 7
    consumer.receive(snapshotLine({ revision: 3, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [empty] }, 4))
    expect(world.failures[0]).toContain("stations[0].sessions[0].subtitle must be a string")
  })

  test("a session's refs ride the board; a line without them decodes the same; a ref the board cannot read is refused by name", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    const onTicket = { kind: "ticket", id: "TEN-12", url: "https://linear.app/t/TEN-12", target: { station: "backlog", desk: "TEN-12" } }
    const onSubject = wireStation()
    ;(onSubject.sessions[0] as Record<string, unknown>).refs = [onTicket, { kind: "pr", id: "41" }]
    consumer.receive(snapshotLine({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [onSubject] }, 2))
    expect(world.failures).toEqual([])
    expect(world.snapshots[0]!.stations[0]!.sessions[0]!.refs).toEqual([onTicket, { kind: "pr", id: "41" }])
    consumer.receive(snapshotLine({ revision: 2, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation()] }, 3))
    expect(world.failures).toEqual([])
    expect(world.snapshots[1]!.stations[0]!.sessions[0]).not.toHaveProperty("refs")
    const nameless = wireStation()
    ;(nameless.sessions[0] as Record<string, unknown>).refs = [{ id: "41" }]
    consumer.receive(snapshotLine({ revision: 3, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [nameless] }, 4))
    expect(world.failures[0]).toContain('stations[0].sessions[0].refs[0] is missing "kind"')
    const strayTarget = wireStation()
    ;(strayTarget.sessions[0] as Record<string, unknown>).refs = [{ kind: "pr", id: "41", target: { station: "prs", desk: "41", tab: "x" } }]
    consumer.receive(snapshotLine({ revision: 4, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [strayTarget] }, 5))
    expect(world.failures[1]).toContain('stations[0].sessions[0].refs[0].target carries an unknown key "tab"')
  })

  test("a session's input revision reaches views, while an invalid one refuses the frame", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    const changed = wireStation()
    ;(changed.sessions[0] as Record<string, unknown>).inputRevision = 4
    consumer.receive(snapshotLine({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [changed] }, 2))
    expect(world.snapshots[0]?.stations[0]?.sessions[0]?.inputRevision).toBe(4)
    const invalid = wireStation()
    ;(invalid.sessions[0] as Record<string, unknown>).inputRevision = -1
    consumer.receive(snapshotLine({ revision: 2, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [invalid] }, 3))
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
          homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
          stations: [
            wireStation({
              draw: oddDraw,
              sessions: [
                {
                  id: "s",
                  callsign: "called-s",
                  identityRevision: 0,
                  displayName: "S",
                  alive: false,
                  machine: "local",
                  terminal: "tmux",
                  mail: { revision: 0, count: 0 },
                  board: { template: { id: "garden", regions: [] }, proposals: [] },
                  card: { station: oddDraw, agent: oddDraw },
                },
              ],
            }),
          ],
        },
        2,
      ),
    )
    expect(world.failures).toEqual([])
    expect(world.snapshots[0].stations[0].draw).toEqual(oddDraw)
    expect(world.snapshots[0].stations[0].sessions[0].card.agent).toEqual(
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
          homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
          stations: [
            wireStation({ frame: { kind: "vibes-off", detail: "no" } }),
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
          homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
          stations: [
            wireStation({
              frame: { kind: "loop-failing", detail: "poll: gh timeout" },
            }),
          ],
        },
        2,
      ),
    )
    expect(world.snapshots[0].stations[0].frame).toEqual({
      kind: "loop-failing",
      detail: "poll: gh timeout",
    })
  })

  test("an authentication failure reaches the renderer as a typed reason", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(snapshotLine({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation({ frame: { kind: "reconnecting", detail: "Sign in again", reason: "auth-required" } })] }, 2))
    expect(world.snapshots[0].stations[0].frame?.reason).toBe("auth-required")
  })

  test("a stale revision is ignored — clients keep the newest board", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(snapshotLine({ revision: 5, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [] }, 2))
    consumer.receive(snapshotLine({ revision: 3, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [] }, 3))
    consumer.receive(snapshotLine({ revision: 6, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [] }, 4))
    expect(world.snapshots.map((snapshot) => snapshot.revision)).toEqual([
      5, 6,
    ])
    expect(world.failures).toEqual([])
  })

  test("a sequence gap is a protocol failure", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(snapshotLine({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [] }, 5))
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
          homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
          stations: [
            wireStation({
              sessions: [
                {
                  id: "s",
                  callsign: "called-s",
                  identityRevision: 0,
                  displayName: "S",
                  alive: true,
                  machine: "local",
                  board: { template: { id: "garden", regions: [] }, proposals: [] },
                  card: { station: null, agent: null },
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
          homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
          stations: [
            wireStation({
              view: { href: "/v1/views/x/abc", fingerprint: "abc" },
            }),
          ],
        },
        2,
      ),
    )
    expect(world.snapshots[0].stations[0].view).toEqual({
      href: "/v1/views/x/abc",
      fingerprint: "abc",
    })
  })

  test("a station that still carries a pending version is refused: a version that builds runs on its own", () => {
    const world = collect()
    const consumer = createBoardStreamConsumer(world.handlers)
    opening(consumer)
    consumer.receive(
      snapshotLine(
        {
          revision: 1,
          homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
          stations: [
            wireStation({ pendingVersion: { fingerprint: "ready456" } }),
          ],
        },
        2,
      ),
    )
    expect(world.snapshots).toEqual([])
    expect(world.failures.join(" ")).toContain("pendingVersion")
  })
})

test("a framed board larger than the old line cap publishes its opaque draw atomically", async () => {
  const world = collect(); const consumer = createBoardStreamByteConsumer({ ...world.handlers, timers: testClock({ startsAt: 0 }).timers })
  opening({ receive: event => { consumer.receive(new TextEncoder().encode(JSON.stringify(event) + "\n")) } })
  const snapshot = { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [wireStation({ draw: { opaque: "x".repeat(5 * 1024 * 1024) } })] }
  const records = await Array.fromAsync(encodeStreamObject(snapshotLine(snapshot, 2), { maxObjectBytes: STREAM_BOARD_MAX_BYTES, transferId: () => "renderer-transfer" }))
  for (const record of records.slice(0,-1)) { await consumer.receive(record); expect(world.snapshots).toHaveLength(0) }
  await consumer.receive(records.at(-1)!); expect(world.snapshots[0]).toEqual({ ...snapshot, machinePins: [] }); expect(world.failures).toEqual([]); consumer.cancel()
})
