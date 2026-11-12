import { describe, expect, expectTypeOf, test } from "bun:test"
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

import {
  decodeStateDocument,
  emptyStateDocument,
  frameOf,
  isConfiguredAgentSession,
  mapConversationRun,
  projectSnapshot,
  SESSION_DESK_MAX_BYTES,
  withConversationRun,
  type ConversationRunRecord,
  type RawLaunchSessionRecord,
  type SessionRecord,
  type StateDocument,
  declaredAgentOf,
  projectStation,
  homeGardenAsShipped,
} from "./state-document"
import { NO_ADDED_ACCOUNTS, restoreStateDocument } from "./state-document-version"
import { FRAME_KINDS } from "../../../../packages/protocol/src/wire-vocabulary"
import { decodeProgramFace } from "../../../../packages/protocol/src/decode"
import { CONVERSATION_DRAFT_MAX_BYTES } from "../../../../packages/tend/src/index"
import { SAVED_CODE_ARGS_MAX_BYTES, SAVED_CODE_SOURCE_MAX_BYTES } from "../../../../packages/tend/src/saved-code"

const rawSession = (session: SessionRecord): RawLaunchSessionRecord => {
  if (isConfiguredAgentSession(session)) {
    throw new Error("the fixture expects a raw launch record")
  }
  return session
}

const populatedDocument = (): StateDocument => ({
  revision: 41,
  homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
  stations: [
    {
      id: "pr-babysitters",
      title: "PR Babysitters",
      updatedRevision: 37,
      draw: { stacks: [["PR #15", "PR #16"]] },
      view: { href: "/v1/views/pr-babysitters/abc123", fingerprint: "abc123" },
      conditions: [{ kind: "loop-failing", detail: "poll: gh timeout" }],
      sessions: [
        {
          id: "sess-a1",
          callsign: "called-sess-a1",
          identityRevision: 0,
          displayName: "PR #15",
          subtitle: "Review the parser",
          refs: [{ kind: "pr", id: "15", url: "https://github.com/o/r/pull/15", target: { station: "prs", desk: "15" } }],
          alive: true,
          machine: "local",
          terminal: "zellij",
          terminalSessionId: "tend-sess-a1",
          token: "tok-1",
          launch: {
            executable: "/bin/zsh",
            args: ["-lc", "gh pr checks 15 --watch"],
            cwd: "/tmp/work",
            env: { GH_PAGER: "cat" },
          },
          card: {
            station: { title: "PR #15", tone: "active" },
            agent: null,
          },
          asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
        },
      ],
    },
  ],
  archived: [
    {
      stationId: "workers",
      session: {
        id: "sess-old",
        callsign: "called-sess-old",
        identityRevision: 0,
        displayName: "Shelved",
        subtitle: "Archived station",
        alive: false,
        machine: "local",
        terminal: "zellij",
        terminalSessionId: null,
        token: "tok-old",
        launch: { executable: "sh" },
        card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
      },
    },
  ],
  invocations: {
    "inv-1": { outcome: "result", result: { sessionId: "sess-a1" } },
    "inv-2": { outcome: "error", message: "The PR does not exist." },
  },
  retainedInvocations: ["inv-1", "inv-2"],
  requests: [
    {
      id: "req-1",
      from: { kind: "station", stationId: "workers" },
      to: "pr-babysitters",
      kind: "babysit",
      input: { pr: 15 },
      openedAt: "2026-09-23T10:00:00.000Z",
      openedRevision: 40,
      outcome: { state: "settled", result: { sessionId: "sess-a1" }, at: "2026-09-23T10:05:00.000Z", by: { kind: "agent", sessionId: "sess-a1" } },
    },
  ],
})

describe("emptyStateDocument", () => {
  test("starts at revision 0 with nothing in it", () => {
    expect(emptyStateDocument()).toEqual({
      revision: 0,
      homeGarden: homeGardenAsShipped(),
      stations: [],
      archived: [],
      invocations: {},
      retainedInvocations: [],
      requests: [],
    })
  })

  test("dynamic invocation storage has no object prototype", () => {
    expect(Object.getPrototypeOf(emptyStateDocument().invocations)).toBeNull()
  })
})

describe("frameOf", () => {
  test("no active conditions means no frame", () => {
    expect(frameOf([])).toBeNull()
  })

  test("a single condition is the frame", () => {
    expect(frameOf([{ kind: "loop-failing", detail: "poll: gh timeout" }])).toEqual({
      kind: "loop-failing",
      detail: "poll: gh timeout",
    })
  })

  test("the earliest kind in the pinned order stands, whatever arrived first", () => {
    expect(
      frameOf([
        { kind: "loop-failing", detail: "poll: gh timeout" },
        { kind: "duplicate-id", detail: "a and b both declare pr-babysitters" },
      ]),
    ).toEqual({
      kind: "duplicate-id",
      detail: "a and b both declare pr-babysitters",
    })
  })

  test("the pinned order is the plan's, exactly", () => {
    expect(FRAME_KINDS).toEqual([
      "station-unavailable",
      "owner-gone",
      "duplicate-id",
      "provisioning",
      "building",
      "reconnecting",
      "reload-failing",
      "settings-refused",
      "ladder-crosses-fence",
      "unpinned-activation",
      "program-missing",
      "adapter-failing",
      "arrival-failing",
      "loop-failing",
      "restarted-after-failure",
      "stopped-after-failure",
      "carry-refused",
      "carry-skipped",
      "carry-declared",
      "carry-conflict",
      "carry-run-failed",
      "carry-failed",
      "ladder-names-missing-account",
    ])
  })

  test("building stands after provisioning and before reconnecting", () => {
    expect(
      frameOf([
        { kind: "reconnecting", detail: "dev-brian answered nothing for 20s" },
        { kind: "building", detail: "Building this station; it goes live when its build finishes." },
      ]),
    ).toEqual({
      kind: "building",
      detail: "Building this station; it goes live when its build finishes.",
    })
    expect(
      frameOf([
        { kind: "building", detail: "Building this station; it goes live when its build finishes." },
        { kind: "provisioning", detail: "Uploading the Tend daemon to dev-brian…" },
      ]),
    ).toEqual({
      kind: "provisioning",
      detail: "Uploading the Tend daemon to dev-brian…",
    })
  })
})

describe("projectSnapshot", () => {
  test("an empty document projects the empty board", () => {
    expect(projectSnapshot(emptyStateDocument())).toEqual({
      revision: 0,
      homeGarden: homeGardenAsShipped(),
      gardens: [],
      stations: [],
    })
  })

  test("the wire sees facts and draws, never launches or tokens; a garden offers the roles its station declares", () => {
    const document = populatedDocument()
    expect(projectSnapshot({ ...document, stations: document.stations.map((station) => ({ ...station, childRoles: ["workers"] })) })).toEqual({
      revision: 41,
      homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
      gardens: [{ id: "sess-a1", name: "PR #15", parent: { kind: "home" }, machine: "local", board: { template: { id: "blank", regions: [] }, proposals: [] }, roles: ["workers"] }],
      stations: [
        {
          id: "pr-babysitters",
          title: "PR Babysitters",
          updatedRevision: 37,
          draw: { stacks: [["PR #15", "PR #16"]] },
          view: {
            href: "/v1/views/pr-babysitters/abc123",
            fingerprint: "abc123",
          },
          childRoles: ["workers"],
          sessions: [
            {
              id: "sess-a1",
              callsign: "called-sess-a1",
              identityRevision: 0,
              inputRevision: 0,
              displayName: "PR #15",
              subtitle: "Review the parser",
              refs: [{ kind: "pr", id: "15", url: "https://github.com/o/r/pull/15", target: { station: "prs", desk: "15" } }],
              alive: true,
              machine: "local",
              terminal: "zellij",
              mail: { revision: 0, count: 0 },
              card: {
                station: { title: "PR #15", tone: "active" },
                agent: null,
              },
              board: { template: { id: "blank", regions: [] }, proposals: [] },
            },
          ],
          frame: { kind: "loop-failing", detail: "poll: gh timeout" },
        },
      ],
    })
  })
})

describe("the snapshot's request counts", () => {
  test("a station carries how many requests wait for it and how many it asked that still wait — counts only, never a body", () => {
    const document = populatedDocument()
    const request = document.requests[0]!
    const waiting = { ...request, id: "req-2", kind: "errand", input: { secret: "only-in-the-body" }, openedRevision: 41, outcome: { state: "pending" as const } }
    const asked = { ...request, id: "req-3", openedRevision: 41, from: { kind: "station" as const, stationId: "pr-babysitters" }, to: "workers", outcome: { state: "pending" as const } }
    const answered = { ...asked, id: "req-4", outcome: { state: "settled" as const, result: { file: ".env" }, at: "2026-10-08T18:00:00.000Z" } }
    const wire = projectSnapshot({ ...document, requests: [request, waiting] })
    expect(wire.stations[0]!.requests).toEqual({ waiting: 1, asked: 0 })
    expect(JSON.stringify(wire)).not.toContain("only-in-the-body")
    expect(JSON.stringify(wire)).not.toContain("errand")
    expect(projectSnapshot({ ...document, requests: [asked] }).stations[0]!.requests).toEqual({ waiting: 0, asked: 1 })
    expect(projectSnapshot({ ...document, requests: [answered] }).stations[0]).not.toHaveProperty("requests")
    expect(projectSnapshot({ ...document, requests: [request] }).stations[0]).not.toHaveProperty("requests")
  })
})

describe("decodeStateDocument", () => {
  test("an old session has revision zero; a stored input revision is a nonnegative integer", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    const session = raw.stations[0].sessions[0]
    expect(decodeStateDocument(raw).stations[0]!.sessions[0]!.inputRevision ?? 0).toBe(0)
    session.inputRevision = 3
    expect(decodeStateDocument(raw).stations[0]!.sessions[0]!.inputRevision).toBe(3)
    session.inputRevision = -1
    expect(() => decodeStateDocument(raw)).toThrow(/inputRevision/)
    session.inputRevision = 1.5
    expect(() => decodeStateDocument(raw)).toThrow(/inputRevision/)
  })
  test("a session remembers its prompt request ids as keys and digests, and nothing else", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    const session = raw.stations[0].sessions[0]
    session.promptRequests = [{ key: "k", digest: "d" }]
    expect(decodeStateDocument(raw).stations[0]!.sessions[0]!.promptRequests).toEqual([{ key: "k", digest: "d" }])
    session.promptRequests = [{ key: "k", digest: "d", message: "words" }]
    expect(() => decodeStateDocument(raw)).toThrow(/promptRequests/)
    session.promptRequests = "k"
    expect(() => decodeStateDocument(raw)).toThrow(/promptRequests/)
  })
  test("a valid document round-trips through its own JSON", () => {
    const document = populatedDocument()
    expect(decodeStateDocument(JSON.parse(JSON.stringify(document)))).toEqual(
      document,
    )
  })

  test("a pending request's progress note reads back as one line, and anything else is refused", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    raw.requests[0].outcome = { state: "pending", progress: "waiting for disk" }
    expect(decodeStateDocument(raw).requests[0]!.outcome).toEqual({ state: "pending", progress: "waiting for disk" })
    raw.requests[0].outcome = { state: "pending", progress: "two\nlines" }
    expect(() => decodeStateDocument(raw)).toThrow(/requests\[0\]\.outcome\.progress must be one non-empty line/)
    raw.requests[0].outcome = { state: "pending", progress: "" }
    expect(() => decodeStateDocument(raw)).toThrow(/progress must be one non-empty line/)
    raw.requests[0].outcome = { state: "pending", note: "x" }
    expect(() => decodeStateDocument(raw)).toThrow(/note/)
  })

  test("a stored subtitle is an optional string and never a rename instruction", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    raw.stations[0].sessions[0].subtitle = null
    expect(() => decodeStateDocument(raw)).toThrow(/subtitle/)
    delete raw.stations[0].sessions[0].subtitle
    expect(decodeStateDocument(raw).stations[0]!.sessions[0]).not.toHaveProperty("subtitle")
  })

  test("a document from before refs reads unchanged, and a session's refs are read exactly or refused by name", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    delete raw.stations[0].sessions[0].refs
    expect(decodeStateDocument(raw).stations[0]!.sessions[0]).not.toHaveProperty("refs")
    raw.stations[0].sessions[0].refs = [{ kind: "pr" }]
    expect(() => decodeStateDocument(raw)).toThrow(/stations\[0\]\.sessions\[0\]\.refs\[0\] is missing "id"/)
    raw.stations[0].sessions[0].refs = [{ kind: "pr", id: "15", target: { station: "prs", desk: "15", tab: "x" } }]
    expect(() => decodeStateDocument(raw)).toThrow(/refs\[0\]\.target carries an unknown key "tab"/)
    raw.stations[0].sessions[0].refs = null
    expect(() => decodeStateDocument(raw)).toThrow(/refs must be an array/)
  })

  test("the wire's copy of a session's refs is its own, not the document's", () => {
    const document = populatedDocument()
    const wire = projectSnapshot(document)
    const projected = wire.stations[0]!.sessions[0]!.refs![0]!
    expect(projected).toEqual(document.stations[0]!.sessions[0]!.refs![0]!)
    expect(projected).not.toBe(document.stations[0]!.sessions[0]!.refs![0]!)
    expect(projected.target).not.toBe(document.stations[0]!.sessions[0]!.refs![0]!.target)
  })

  test("a station without its recency stamp is refused: the ladder supplies it, the decoder never does", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    delete raw.stations[0].updatedRevision

    expect(() => decodeStateDocument(raw)).toThrow(/stations\[0\].updatedRevision/)
  })

  test("the empty document round-trips", () => {
    expect(
      decodeStateDocument(JSON.parse(JSON.stringify(emptyStateDocument()))),
    ).toEqual(emptyStateDocument())
  })

  test("a draw is opaque — any JSON shape rides through untouched", () => {
    const document = emptyStateDocument()
    const withDraw: StateDocument = {
      ...document,
      revision: 1,
      homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
      stations: [
        {
          id: "c",
          title: "C",
          updatedRevision: 1,
          draw: { anything: [{ nested: true }], type: "not-interpreted" },
          view: null,
          conditions: [],
          sessions: [],
        },
      ],
    }
    expect(decodeStateDocument(JSON.parse(JSON.stringify(withDraw)))).toEqual(
      withDraw,
    )
  })

  test("an unknown key at the root is refused, named", () => {
    expect(() =>
      decodeStateDocument({ ...emptyStateDocument(), surprise: 1 }),
    ).toThrow(/surprise/)
  })

  test("an unknown key on a station is refused", () => {
    expect(() =>
      decodeStateDocument({
        revision: 0,
        homeGarden: homeGardenAsShipped(),
        stations: [
          {
            id: "c",
            title: "C",
            draw: null,
            view: null,
            conditions: [],
            sessions: [],
            extra: true,
          },
        ],
        archived: [],
        invocations: {},
        retainedInvocations: [],
        requests: [],
      }),
    ).toThrow(/extra/)
  })

  test("a session written before mail existed restores with no mailbox", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    expect(Object.hasOwn(raw.stations[0].sessions[0], "mail")).toBe(false)

    const restored = decodeStateDocument(raw)

    expect(restored.stations[0]?.sessions[0]?.mail).toBeUndefined()
    expect(projectSnapshot(restored).stations[0]?.sessions[0]?.mail).toEqual({
      revision: 0,
      count: 0,
    })
  })

  test("a lifecycle owner rides the record and never the wire", () => {
    const document = populatedDocument()
    const owned: StateDocument = {
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => ({
          ...session,
          lifecycleOwner: { stationId: "workers" },
        })),
      })),
    }

    expect(decodeStateDocument(JSON.parse(JSON.stringify(owned)))).toEqual(owned)
    expect(
      Object.hasOwn(
        projectSnapshot(owned).stations[0]!.sessions[0]!,
        "lifecycleOwner",
      ),
    ).toBe(false)
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    expect(
      Object.hasOwn(raw.stations[0].sessions[0], "lifecycleOwner"),
    ).toBe(false)
    expect(
      decodeStateDocument(raw).stations[0]?.sessions[0]?.lifecycleOwner,
    ).toBeUndefined()
  })

  test("a malformed lifecycle owner refuses loudly rather than booting without it", () => {
    const withOwner = (lifecycleOwner: unknown) => {
      const raw = JSON.parse(JSON.stringify(populatedDocument()))
      raw.stations[0].sessions[0].lifecycleOwner = lifecycleOwner
      return raw
    }
    expect(() => decodeStateDocument(withOwner("workers"))).toThrow(
      /lifecycleOwner must be an object/,
    )
    expect(() => decodeStateDocument(withOwner({}))).toThrow(/stationId/)
    expect(() =>
      decodeStateDocument(withOwner({ stationId: "workers", why: "cleanup" })),
    ).toThrow(/why/)
  })

  test("a mailbox round-trips whole, authors and all", () => {
    const document = populatedDocument()
    const withMail: StateDocument = {
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => ({
          ...session,
          mail: {
            revision: 3,
            bytes: 9,
            spoken: 2,
            messages: [
              {
                id: "msg-1",
                revision: 1,
                from: { kind: "user" as const },
                body: "hello",
                createdAt: "2026-08-12T09:00:00.000Z",
                when: "now", meta: { delivery: "queue" as const },
              },
              {
                id: "msg-2",
                revision: 2,
                from: { kind: "agent" as const, sessionId: "sess-b2" },
                body: "hi",
                createdAt: "2026-08-12T09:01:00.000Z",
                requestId: "reply-7",
                when: "now", meta: { delivery: "steer" as const, via: { stationId: "workers", action: "reply", pressedBy: { kind: "agent" as const, sessionId: "sess-b2" } }, tags: ["answer"] },
              },
              {
                id: "msg-3",
                revision: 3,
                from: { kind: "agent" as const, sessionId: "sess-on-the-mac", callsign: "steady-whale" },
                body: "correction",
                createdAt: "2026-08-12T09:02:00.000Z",
                when: "now", meta: { delivery: "queue" as const, via: { stationId: "upkeep" } },
              },
            ],
          },
        })),
      })),
    }

    expect(decodeStateDocument(JSON.parse(JSON.stringify(withMail)))).toEqual(
      withMail,
    )
    const withMeta = (meta: unknown) => JSON.parse(JSON.stringify(withMail, (key, value) =>
      key === "meta" && value.delivery === "steer" ? meta : value))
    expect(() => decodeStateDocument(withMeta({ delivery: "steer", tags: ["answer"] }))).toThrow(/tags need the via/)
    expect(() => decodeStateDocument(withMeta({ delivery: "steer", via: { stationId: "workers" }, tags: ["Answer"] }))).toThrow(/not a message tag/)
    expect(() => decodeStateDocument(withMeta({ delivery: "steer", via: { stationId: "workers" }, tags: ["a", "a"] }))).toThrow(/repeat a tag/)
    expect(() => decodeStateDocument(withMeta({ delivery: "later" }))).toThrow(/delivery must be one of/)
    expect(() => decodeStateDocument(withMeta({ delivery: "queue", from: "forged" }))).toThrow(/from/)
    expect(projectSnapshot(withMail).stations[0]?.sessions[0]?.mail).toEqual({
      revision: 3,
      count: 3,
    })
  })

  test("a malformed mailbox refuses loudly rather than booting without it", () => {
    const withMailbox = (mail: unknown) => {
      const raw = JSON.parse(JSON.stringify(populatedDocument()))
      raw.stations[0].sessions[0].mail = mail
      return raw
    }
    const message = {
      id: "msg-1",
      revision: 1,
      from: { kind: "user" },
      body: "hello",
      createdAt: "2026-08-12T09:00:00.000Z",
      when: "now", meta: { delivery: "queue" },
    }

    expect(() =>
      decodeStateDocument(
        withMailbox({ revision: 1, bytes: 5, spoken: 1, messages: [message], extra: 1 }),
      ),
    ).toThrow(/extra/)
    expect(() =>
      decodeStateDocument(
        withMailbox({
          revision: 1,
          bytes: 5,
          spoken: 1,
          messages: [{ ...message, from: { kind: "nobody" } }],
        }),
      ),
    ).toThrow(/from\.kind must be "user", "agent", or "station"/)
    expect(() =>
      decodeStateDocument(
        withMailbox({
          revision: 2,
          bytes: 10,
          spoken: 2,
          messages: [{ ...message, revision: 2 }, message],
        }),
      ),
    ).toThrow(/ascending revision order/)
    expect(() =>
      decodeStateDocument(
        withMailbox({ revision: 0, bytes: 5, spoken: 0, messages: [message] }),
      ),
    ).toThrow(/older than its newest message/)
    expect(() =>
      decodeStateDocument(
        withMailbox({ revision: 1, bytes: 5, spoken: 2, messages: [message] }),
      ),
    ).toThrow(/spoken is ahead of its revision/)
  })

  test("a run record round-trips, both kinds", () => {
    const document = populatedDocument()
    const withRuns: StateDocument = {
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: [
          { ...rawSession(station.sessions[0]!), run: { kind: "terminal" as const } },
          {
            ...rawSession(station.sessions[0]!),
            id: "sess-c9",
            callsign: "called-sess-c9",
            identityRevision: 0,
            run: {
              kind: "conversation" as const,
              keepAlive: false, rest: { kind: "none" as const },
              program: "pi",
              sessionFile: "/state/conversations/sess-c9.jsonl",
              summary: {
                status: "waiting" as const,
                revision: 12,
                epoch: 2,
                pendingRequests: 1,
                model: "gpt-5.4",
                contextPercent: 61,
              },
            },
          },
        ],
      })),
    }

    expect(decodeStateDocument(JSON.parse(JSON.stringify(withRuns)))).toEqual(
      withRuns,
    )
  })

  test("a conversation's pin round-trips with who set it, and a pin naming no ladder refuses", () => {
    const document = populatedDocument()
    const pinnedBy = (pinned: unknown): unknown => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: [{
          ...rawSession(station.sessions[0]!),
          run: {
            kind: "conversation" as const,
            keepAlive: false, rest: { kind: "none" as const },
            program: "pi",
            sessionFile: "/state/conversations/sess-c9.jsonl",
            summary: { status: "idle" as const, revision: 1, epoch: 1, pendingRequests: 0 },
            home: { kind: "ladder" as const },
            pinned,
          },
        }],
      })),
    })
    const byPerson = pinnedBy({ ladder: "us-only", by: { kind: "person" }, at: "2026-10-28T16:00:00.000Z" })
    const byStation = pinnedBy({ ladder: "us-only", by: { kind: "station", station: "upkeep" }, at: "2026-10-28T16:00:00.000Z" })
    expect(decodeStateDocument(JSON.parse(JSON.stringify(byPerson)))).toEqual(byPerson as StateDocument)
    expect(decodeStateDocument(JSON.parse(JSON.stringify(byStation)))).toEqual(byStation as StateDocument)
    expect(() => decodeStateDocument(JSON.parse(JSON.stringify(pinnedBy({ ladder: "", by: { kind: "person" }, at: "2026-10-28T16:00:00.000Z" }))))).toThrow("pinned.ladder must not be empty")
  })

  test("a conversation's worn configuration round-trips in both shapes: the record's first, and the settings a program declared worn", () => {
    const document = populatedDocument()
    const conversation = (configured: unknown): StateDocument => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: [{
          ...rawSession(station.sessions[0]!),
          run: {
            kind: "conversation" as const,
            keepAlive: false, rest: { kind: "none" as const },
            program: "fake-agent",
            stateDir: "/state/conversations/sess-c9",
            summary: { status: "idle" as const, revision: 1, epoch: 1, pendingRequests: 0 },
            configured: configured as never,
          },
        }],
      })),
    })
    const legacy = conversation({ model: { provider: "fake", modelId: "fake-1" }, thinkingLevel: "high" })
    expect(decodeStateDocument(JSON.parse(JSON.stringify(legacy)))).toEqual(legacy)
    const worn = conversation({ model: { modelId: "fake-2" }, settings: { permissionMode: "careful", voice: "terse" } })
    expect(decodeStateDocument(JSON.parse(JSON.stringify(worn)))).toEqual(worn)
    expect(() => decodeStateDocument(JSON.parse(JSON.stringify(conversation({ settings: { permissionMode: 3 } }))))).toThrow(/settings\.permissionMode/)
    expect(() => decodeStateDocument(JSON.parse(JSON.stringify(conversation({ settings: ["careful"] }))))).toThrow(/settings must be an object/)
  })

  test("a conversation's saved code reads back whole, and a malformed or oversized record is refused", () => {
    const document = populatedDocument()
    const source = "return 1"
    const record = {
      name: "gather",
      kind: "program",
      source,
      args: { pr: "number" },
      sha256: createHash("sha256").update(source).digest("hex"),
      revision: 1,
      savedBy: { session: "sess-c9", callsign: "called-c9" },
      savedAt: "2026-10-25T09:00:00.000Z",
    }
    const holding = (savedCode: unknown): StateDocument => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: [{
          ...rawSession(station.sessions[0]!),
          run: {
            kind: "conversation" as const,
            keepAlive: false, rest: { kind: "none" as const },
            program: "fake-agent",
            stateDir: "/state/conversations/sess-c9",
            summary: { status: "idle" as const, revision: 1, epoch: 1, pendingRequests: 0 },
            savedCode: savedCode as never,
          },
        }],
      })),
    })
    const decoded = (savedCode: unknown) => decodeStateDocument(JSON.parse(JSON.stringify(holding(savedCode))))
    expect(decoded({ gather: record })).toEqual(holding({ gather: record }))
    expect(() => decoded({ other: record })).toThrow(/savedCode\.other\.name must match its key/)
    expect(() => decoded({ "Bad Name": { ...record, name: "Bad Name" } })).toThrow(/name/)
    expect(() => decoded({ gather: { ...record, sha256: "not-a-digest" } })).toThrow(/sha256/)
    expect(() => decoded({ gather: { ...record, source: "x".repeat(SAVED_CODE_SOURCE_MAX_BYTES + 1) } })).toThrow(/source/)
    expect(() => decoded({ gather: { ...record, args: { note: "x".repeat(SAVED_CODE_ARGS_MAX_BYTES) } } })).toThrow(/args/)
  })

  test("a run records why it rests, a run that names none is refused, and the reason never reaches the wire", () => {
    const document = populatedDocument()
    const restingAs = (rest: ConversationRunRecord["rest"]): StateDocument => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => ({
          ...rawSession(session),
          alive: false,
          run: {
            kind: "conversation" as const,
            keepAlive: false,
            rest,
            program: "pi",
            sessionFile: "/state/conversations/sess-a1.jsonl",
            summary: { status: "exited" as const, revision: 0, epoch: 1, pendingRequests: 0 },
          },
        })),
      })),
    })
    for (const rest of [{ kind: "none" }, { kind: "released" }, { kind: "failed-start", reason: "The transcript could not be read." }] as const) {
      const marked = restingAs(rest)
      expect(decodeStateDocument(JSON.parse(JSON.stringify(marked)))).toEqual(marked)
    }
    expect(JSON.stringify(projectSnapshot(restingAs({ kind: "failed-start", reason: "The transcript could not be read." })).stations[0]!.sessions[0])).not.toContain("failed-start")
    expect(projectSnapshot(restingAs({ kind: "released" })).stations[0]!.sessions[0]!.conversation).toMatchObject({ released: true })

    const unnamed = JSON.parse(JSON.stringify(restingAs({ kind: "none" })))
    delete unnamed.stations[0].sessions[0].run.rest
    expect(() => decodeStateDocument(unnamed)).toThrow(/missing "rest"/)
    const unknown = JSON.parse(JSON.stringify(restingAs({ kind: "none" })))
    unknown.stations[0].sessions[0].run.rest = { kind: "asleep" }
    expect(() => decodeStateDocument(unknown)).toThrow(/rest\.kind is invalid/)
  })

  test("an interrupted turn record survives decoding and idle sessions have no interruption", () => {
    const document = populatedDocument()
    const marked: StateDocument = {
      ...document,
      stations: document.stations.map(station => ({
        ...station,
        sessions: station.sessions.map(session => ({
          ...rawSession(session),
          run: {
            kind: "conversation" as const,
            keepAlive: false, rest: { kind: "none" as const },
            program: "pi",
            sessionFile: "/state/conversations/sess-a1.jsonl",
            summary: { status: "exited" as const, revision: 0, epoch: 1, pendingRequests: 0 },
            interruptedTurn: { kind: "shutdown" as const, epoch: 1, observedAt: "2026-09-25T12:00:00.000Z" },
          },
        })),
      })),
    }
    expect(decodeStateDocument(JSON.parse(JSON.stringify(marked)))).toEqual(marked)
    expect(projectSnapshot(marked).stations[0]!.sessions[0]!.conversation?.interruptedTurn).toEqual({ kind: "shutdown", epoch: 1, observedAt: "2026-09-25T12:00:00.000Z" })
    const invalid = JSON.parse(JSON.stringify(marked))
    invalid.stations[0].sessions[0].run.interruptedTurn.epoch = -1
    expect(() => decodeStateDocument(invalid)).toThrow(/interruptedTurn\.epoch/)
  })

  test("a conversation waiting for an agent says so on its glance, and a malformed wait is refused", () => {
    const document = populatedDocument()
    const waiting: StateDocument = {
      ...document,
      stations: document.stations.map(station => ({
        ...station,
        sessions: station.sessions.map(session => ({
          ...rawSession(session),
          run: {
            kind: "conversation" as const,
            keepAlive: false, rest: { kind: "none" as const },
            program: "pi",
            sessionFile: "/state/conversations/sess-a1.jsonl",
            summary: { status: "idle" as const, revision: 0, epoch: 1, pendingRequests: 0, waitingForAgent: { until: null } },
          },
        })),
      })),
    }
    expect(decodeStateDocument(JSON.parse(JSON.stringify(waiting)))).toEqual(waiting)
    expect(projectSnapshot(waiting).stations[0]!.sessions[0]!.conversation?.waitingForAgent).toEqual({ until: null })
    const invalid = JSON.parse(JSON.stringify(waiting))
    invalid.stations[0].sessions[0].run.summary.waitingForAgent = { until: "soon" }
    expect(() => decodeStateDocument(invalid)).toThrow(/waitingForAgent\.until must be a time/)
  })

  test("a conversation's boards round-trip inside its run; the wire carries a copy; a stray key refuses", () => {
    const board = {
      name: "plan",
      revision: 2,
      shapes: [
        { id: "a", kind: "rect" as const, x: 0, y: 0, w: 100, h: 40, text: "parser" },
        { id: "w", kind: "rect" as const, x: 200, y: 0, w: 100, h: 40, link: { session: "sess-w" } },
        { id: "aw", kind: "arrow" as const, from: "a", to: "w" },
      ],
      selection: ["a"],
    }
    const document = populatedDocument()
    const withBoards: StateDocument = {
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => ({
          ...rawSession(session),
          run: {
            kind: "conversation" as const,
            keepAlive: false, rest: { kind: "none" as const },
            program: "pi",
            sessionFile: "/state/conversations/sess-a1.jsonl",
            summary: { status: "idle" as const, revision: 0, epoch: 1, pendingRequests: 0 },
            boards: { plan: board },
            archivedBoards: { closed: { name: "closed plan", closedAt: "2026-10-01T09:00:00.000Z" } },
          },
        })),
      })),
    }
    const raw = JSON.parse(JSON.stringify(withBoards))
    expect(decodeStateDocument(raw)).toEqual(withBoards)

    const projected = projectSnapshot(withBoards).stations[0]!.sessions[0]!
    expect(projected.conversation?.boards).toEqual({ plan: board })
    expect(projected.conversation?.boards?.plan).not.toBe(board)
    expect(Object.hasOwn(projected.conversation!, "archivedBoards")).toBe(false)
    const bare = JSON.parse(JSON.stringify(withBoards))
    delete bare.stations[0].sessions[0].run.boards
    expect(
      Object.hasOwn(
        projectSnapshot(decodeStateDocument(bare)).stations[0]!.sessions[0]!.conversation!,
        "boards",
      ),
    ).toBe(false)

    const stray = JSON.parse(JSON.stringify(withBoards))
    stray.stations[0].sessions[0].run.boards.plan.shapes[0].stroke = "red"
    expect(() => decodeStateDocument(stray)).toThrow(/run\.boards\.plan\.shapes\[0\] carries an unknown key "stroke"/)
    const empty = JSON.parse(JSON.stringify(withBoards))
    empty.stations[0].sessions[0].run.boards = {}
    expect(() => decodeStateDocument(empty)).toThrow(/at least one board/)
    const whole = JSON.parse(JSON.stringify(withBoards))
    whole.stations[0].sessions[0].run.archivedBoards.closed = { board: { ...board, name: "closed plan" }, closedAt: "2026-10-01T09:00:00.000Z" }
    expect(() => decodeStateDocument(whole)).toThrow(/archivedBoards\.closed carries an unknown key "board"/)
    const unnamed = JSON.parse(JSON.stringify(withBoards))
    unnamed.stations[0].sessions[0].run.archivedBoards.closed.name = 7
    expect(() => decodeStateDocument(unnamed)).toThrow(/archivedBoards\.closed\.name must be a string/)
    const undated = JSON.parse(JSON.stringify(withBoards))
    undated.stations[0].sessions[0].run.archivedBoards.closed.closedAt = "yesterday"
    expect(() => decodeStateDocument(undated)).toThrow(/archivedBoards\.closed\.closedAt must be a date/)
    const terminal = JSON.parse(JSON.stringify(withBoards))
    terminal.stations[0].sessions[0].run = { kind: "terminal", boards: { plan: board } }
    expect(() => decodeStateDocument(terminal)).toThrow(/boards/)
  })

  test("a session written before runs existed restores with no run", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    expect(Object.hasOwn(raw.stations[0].sessions[0], "run")).toBe(false)

    expect(
      decodeStateDocument(raw).stations[0]?.sessions[0]?.run,
    ).toBeUndefined()
  })

  test("the wire glances at a conversation; the session file stays home", () => {
    const document = populatedDocument()
    const withConversation: StateDocument = {
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => ({
          ...rawSession(session),
          run: {
            kind: "conversation" as const,
            keepAlive: false, rest: { kind: "none" as const },
            program: "pi",
            sessionFile: "/state/conversations/sess-a1.jsonl",
            draft: "unfinished daemon-owned words",
            summary: {
              status: "running" as const,
              revision: 4,
              epoch: 1,
              pendingRequests: 0,
            },
          },
        })),
      })),
    }

    const projected = projectSnapshot(withConversation).stations[0]!.sessions[0]!
    expect(
      decodeStateDocument(JSON.parse(JSON.stringify(withConversation))),
    ).toEqual(withConversation)
    expect(projected.conversation).toEqual({
      program: "pi",
      programLabel: "Pi",
      status: "running",
      revision: 4,
      epoch: 1,
      pendingRequests: 0,
      asks: { waiting: 0, open: 0 },
    })
    expect(JSON.stringify(projected)).not.toContain("sessionFile")
    expect(JSON.stringify(projected)).not.toContain("unfinished daemon-owned words")

    const terminal = projectSnapshot({
      ...withConversation,
      stations: withConversation.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => ({
          ...rawSession(session),
          run: { kind: "terminal" as const },
        })),
      })),
    }).stations[0]!.sessions[0]!
    expect(Object.hasOwn(terminal, "conversation")).toBe(false)
    expect(
      Object.hasOwn(
        projectSnapshot(populatedDocument()).stations[0]!.sessions[0]!,
        "conversation",
      ),
    ).toBe(false)
  })

  test("the glance names every conversation's program by its catalog id and its name, and an authored program's mark rides beside them", () => {
    const document = populatedDocument()
    const conversationOn = (run: Partial<ConversationRunRecord>): StateDocument => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => ({
          ...rawSession(session),
          run: {
            kind: "conversation" as const,
            keepAlive: false, rest: { kind: "none" as const },
            program: "pi",
            sessionFile: "/state/conversations/sess-a1.jsonl",
            summary: { status: "idle" as const, revision: 4, epoch: 1, pendingRequests: 0, model: "Opus 5", thinkingLevel: "High" },
            ...run,
          },
        })),
      })),
    })
    const glanceOf = (stored: StateDocument) => {
      const restored = decodeStateDocument(JSON.parse(JSON.stringify(stored)))
      expect(restored).toEqual(stored)
      return projectSnapshot(restored).stations[0]!.sessions[0]!.conversation
    }
    const MARK = "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20z"
    expect(glanceOf(conversationOn({ program: "house-agent", programLabel: "House Agent", programIcon: MARK }))).toEqual({
      program: "house-agent",
      programLabel: "House Agent",
      programIcon: MARK,
      status: "idle",
      revision: 4,
      epoch: 1,
      pendingRequests: 0,
      asks: { waiting: 0, open: 0 },
      model: "Opus 5",
      thinkingLevel: "High",
    })
    expect(glanceOf(conversationOn({ program: "claude-code" }))?.programLabel).toBe("Claude Code")
    expect(glanceOf(conversationOn({ program: "pi" }))?.programLabel).toBe("Pi")
    expect(glanceOf(conversationOn({ program: "house-agent" }))?.programLabel).toBe("house-agent")
    expect(Object.hasOwn(glanceOf(conversationOn({ program: "pi" }))!, "programIcon")).toBe(false)
    const refuse = (message: string): never => { throw new Error(message) }
    const fallbackOf = (program: string) => {
      const glance = glanceOf(conversationOn({ program }))!
      decodeProgramFace(glance as unknown as Record<string, unknown>, "conversation", refuse)
      return glance.programLabel
    }
    expect(fallbackOf("x".repeat(81))).toBe("x".repeat(80))
    expect(fallbackOf("My Agent ")).toBe("My Agent")
    expect(fallbackOf(" two\nlines ")).toBe("two lines")
    expect(fallbackOf("x".repeat(79) + " tail")).toBe("x".repeat(79))
    expect(fallbackOf(" \t\n ")).toBe("Agent")
    for (const [run, named] of [
      [{ programLabel: "" }, "programLabel"],
      [{ programLabel: "two\nlines" }, "programLabel"],
      [{ programLabel: "x".repeat(81) }, "programLabel"],
      [{ programIcon: '<svg onload="x"/>' }, "programIcon"],
      [{ programIcon: 7 }, "programIcon"],
    ] as const) {
      expect(() => decodeStateDocument(JSON.parse(JSON.stringify(conversationOn(run as Partial<ConversationRunRecord>))))).toThrow(named)
    }
  })

  test("the glance carries the child's effort and its question (ledger 223, 127)", () => {
    const document = populatedDocument()
    const asking = (summary: Record<string, unknown>): StateDocument => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => ({
          ...rawSession(session),
          run: {
            kind: "conversation" as const,
            keepAlive: false, rest: { kind: "none" as const },
            program: "pi",
            sessionFile: "/state/conversations/sess-a1.jsonl",
            summary: summary as never,
          },
        })),
      })),
    })
    const waiting = asking({
      status: "waiting",
      revision: 4,
      epoch: 1,
      pendingRequests: 1,
      model: "Kimi K3",
      thinkingLevel: "xhigh",
      question: "two scopes for THE-4335 — which one?",
    })

    expect(projectSnapshot(waiting).stations[0]!.sessions[0]!.conversation).toEqual({
      program: "pi",
      programLabel: "Pi",
      status: "waiting",
      revision: 4,
      epoch: 1,
      pendingRequests: 1,
      asks: { waiting: 0, open: 0 },
      model: "Kimi K3",
      thinkingLevel: "xhigh",
      question: "two scopes for THE-4335 — which one?",
    })
    expect(decodeStateDocument(JSON.parse(JSON.stringify(waiting)))).toEqual(waiting)

    const older = projectSnapshot(
      asking({ status: "waiting", revision: 4, epoch: 1, pendingRequests: 1 }),
    ).stations[0]!.sessions[0]!.conversation!
    expect(Object.hasOwn(older, "thinkingLevel")).toBe(false)
    expect(Object.hasOwn(older, "question")).toBe(false)

    const raw = (summary: Record<string, unknown>) =>
      JSON.parse(
        JSON.stringify(asking({ status: "waiting", revision: 4, epoch: 1, pendingRequests: 1, ...summary })),
      ) as unknown
    expect(() => decodeStateDocument(raw({ question: "a".repeat(141) }))).toThrow(/question/)
    expect(() => decodeStateDocument(raw({ thinkingLevel: 3 }))).toThrow(/thinkingLevel/)
  })

  test("the glance carries the ask's shape beside its words (R10), optional like the question, exact in its keys", () => {
    const document = populatedDocument()
    const asking = (summary: Record<string, unknown>): unknown =>
      JSON.parse(JSON.stringify({
        ...document,
        stations: document.stations.map((station) => ({
          ...station,
          sessions: station.sessions.map((session) => ({
            ...rawSession(session),
            run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", sessionFile: "/state/conversations/sess-a1.jsonl", summary: { status: "waiting", revision: 4, epoch: 1, pendingRequests: 1, ...summary } },
          })),
        })),
      }))
    const select = { requestId: "r1", kind: "select" as const, options: [{ value: "dashboard-only", label: "dashboard-only" }, { value: "shared", label: "shared" }] }
    const decoded = decodeStateDocument(asking({ question: "Which scope?", ask: select }))
    expect(decoded.stations[0]!.sessions[0]!.run).toMatchObject({ kind: "conversation", summary: { question: "Which scope?", ask: select } })
    expect(projectSnapshot(decoded).stations[0]!.sessions[0]!.conversation?.ask).toEqual(select)
    const long = { requestId: "r3", kind: "permission" as const, options: [
      { value: "v".repeat(200), label: `${"y".repeat(139)}…` },
      { value: "v".repeat(200) + "-other", label: `${"y".repeat(139)}…` },
    ] }
    expect(projectSnapshot(decodeStateDocument(asking({ ask: long }))).stations[0]!.sessions[0]!.conversation?.ask).toEqual(long)
    expect(decodeStateDocument(asking({ ask: { requestId: "r2", kind: "permission" } })).stations[0]!.sessions[0]!.run).toMatchObject({ summary: { ask: { requestId: "r2", kind: "permission" } } })
    expect(Object.hasOwn(projectSnapshot(decodeStateDocument(asking({}))).stations[0]!.sessions[0]!.conversation!, "ask")).toBe(false)
    expect(() => decodeStateDocument(asking({ ask: { requestId: "r1", kind: "editor" } }))).toThrow(/ask\.kind/)
    expect(() => decodeStateDocument(asking({ ask: { requestId: "r1", kind: "text", options: [{ value: "a", label: "a" }] } }))).toThrow(/options ride a select/)
    expect(() => decodeStateDocument(asking({ ask: { requestId: "r1", kind: "select", options: [{ value: "a", label: "a" }, 2] } }))).toThrow(/options\[1\]/)
    expect(() => decodeStateDocument(asking({ ask: { requestId: "r1", kind: "select", options: ["a"] } }))).toThrow(/options\[0\]/)
    expect(() => decodeStateDocument(asking({ ask: { requestId: "r1", kind: "select", options: [{ value: "", label: "a" }] } }))).toThrow(/options\[0\]\.value/)
    expect(() => decodeStateDocument(asking({ ask: { requestId: "r1", kind: "select", options: [{ value: "a", label: "a".repeat(141) }] } }))).toThrow(/options\[0\]\.label/)
    expect(() => decodeStateDocument(asking({ ask: { requestId: "r1", kind: "select", options: [{ value: "a", label: "a", description: "x" }] } }))).toThrow(/options\[0\]/)
    expect(() => decodeStateDocument(asking({ ask: { kind: "select", options: [] } }))).toThrow(/requestId/)
    expect(() => decodeStateDocument(asking({ ask: { requestId: "r1", kind: "select", method: "select" } }))).toThrow(/unknown key/)
  })

  test("a malformed run refuses loudly rather than booting without it", () => {
    const withRun = (run: unknown) => {
      const raw = JSON.parse(JSON.stringify(populatedDocument()))
      raw.stations[0].sessions[0].run = run
      return raw
    }
    const summary = {
      status: "idle",
      revision: 0,
      epoch: 1,
      pendingRequests: 0,
    }
    const conversation = {
      kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
      program: "pi",
      sessionFile: "/state/c.jsonl",
      summary,
    }
    const sources = { "guide.md": "a".repeat(64) }
    const decodedSources = decodeStateDocument(withRun({ ...conversation, files: sources }))
    expect(decodedSources.stations[0]?.sessions[0]?.run).toMatchObject({ files: sources })
    expect(() => decodeStateDocument(withRun({ ...conversation, files: {} }))).not.toThrow()
    expect(() => decodeStateDocument(withRun({ ...conversation, files: { "../guide": "a".repeat(64) } }))).toThrow(/files/)
    expect(() => decodeStateDocument(withRun({ ...conversation, files: { "guide.md": "not a digest" } }))).toThrow(/files/)

    expect(() => decodeStateDocument(withRun({ kind: "screensaver" }))).toThrow(
      /"terminal" or "conversation"/,
    )
    expect(() =>
      decodeStateDocument(withRun({ kind: "terminal", extra: 1 })),
    ).toThrow(/extra/)
    expect(() =>
      decodeStateDocument(withRun({ ...conversation, sneaky: true })),
    ).toThrow(/sneaky/)
    expect(() =>
      decodeStateDocument(
        withRun({ ...conversation, summary: { ...summary, status: "vibing" } }),
      ),
    ).toThrow(/vibing/)
    expect(() =>
      decodeStateDocument(
        withRun({
          ...conversation,
          summary: { ...summary, contextPercent: 101 },
        }),
      ),
    ).toThrow(/contextPercent/)
    expect(() =>
      decodeStateDocument(
        withRun({ kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", summary }),
      ),
    ).toThrow(/sessionFile/)
    expect(() =>
      decodeStateDocument(
        withRun({
          ...conversation,
          draft: "x".repeat(CONVERSATION_DRAFT_MAX_BYTES + 1),
        }),
      ),
    ).toThrow(/draft.*UTF-8 bytes/)
  })

  test("an unknown key on a session is refused", () => {
    const document = populatedDocument()
    const raw = JSON.parse(JSON.stringify(document))
    raw.stations[0].sessions[0].sneaky = "yes"
    expect(() => decodeStateDocument(raw)).toThrow(/sneaky/)
  })

  test("a configured agent launch round-trips and refuses every other shape", () => {
    const summary = { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 }
    const stateDir = "/state/conversations/sess-a1"
    const withSession = (mutate: (session: Record<string, unknown>) => void): unknown => {
      const raw = JSON.parse(JSON.stringify(populatedDocument())) as {
        stations: { sessions: Record<string, unknown>[] }[]
      }
      mutate(raw.stations[0]!.sessions[0]!)
      return raw
    }
    const configured = (launch: unknown): unknown =>
      withSession((session) => {
        session.launch = launch
        session.run = { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", stateDir, summary }
      })

    const decoded = decodeStateDocument(configured({ kind: "configured-agent", cwd: "/work", env: { HOME: "/custom" } }))
    expect(decoded.stations[0]!.sessions[0]!.launch).toEqual({ kind: "configured-agent", cwd: "/work", env: { HOME: "/custom" } })
    expect(decodeStateDocument(configured({ kind: "configured-agent" })).stations[0]!.sessions[0]!.launch).toEqual({ kind: "configured-agent" })
    const digest = "a".repeat(64)
    expect(decodeStateDocument(configured({ kind: "configured-agent", skills: ["day-assistant"] })).stations[0]!.sessions[0]!.launch).toEqual({ kind: "configured-agent", skills: ["day-assistant"] })
    expect(decodeStateDocument(configured({ kind: "configured-agent", skills: { "day-assistant": digest } })).stations[0]!.sessions[0]!.launch).toEqual({ kind: "configured-agent", skills: { "day-assistant": digest } })
    expect(() => decodeStateDocument(configured({ kind: "configured-agent", skills: "day-assistant" }))).toThrow(/skills/)
    expect(() => decodeStateDocument(configured({ kind: "configured-agent", skills: [7] }))).toThrow(/\[0\]/)
    for (const names of [["../escape"], [""], ["nested/skill"], ["duplicate", "duplicate"], Array.from({ length: 33 }, (_, at) => `skill-${at}`)]) {
      expect(() => decodeStateDocument(configured({ kind: "configured-agent", skills: names }))).toThrow(/skills/)
    }
    for (const manifest of [{ "../escape": digest }, { "": digest }, { ok: "not-a-digest" }, Object.fromEntries(Array.from({ length: 33 }, (_, at) => [`skill-${at}`, digest]))]) {
      expect(() => decodeStateDocument(configured({ kind: "configured-agent", skills: manifest }))).toThrow(/skills/)
    }
    expect(() => decodeStateDocument(withSession((session) => {
      session.launch = { kind: "configured-agent", skills: {} }
      session.run = { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", stateDir, summary, skills: ["../outside"] }
    }))).toThrow(/skills/)
    expect(() => decodeStateDocument(withSession((session) => {
      session.launch = { kind: "configured-agent", skills: {} }
      session.run = { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", stateDir, summary, skills: { notes: "wrong" } }
    }))).toThrow(/digest/)
    expect(() => decodeStateDocument(withSession((session) => {
      session.launch = { kind: "configured-agent", skills: { shared: digest } }
      session.run = { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", stateDir, summary, skills: { shared: digest } }
    }))).toThrow(/skills/)
    expect(() => decodeStateDocument(withSession((session) => {
      session.launch = { kind: "configured-agent", skills: { extra: digest } }
      session.run = { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", stateDir, summary,
        skills: Object.fromEntries(Array.from({ length: 32 }, (_, at) => [`skill-${at}`, digest])) }
    }))).toThrow(/at most 32/)

    expect(() => decodeStateDocument(configured({ kind: "configured-agent", executable: "pi" }))).toThrow(/unknown key "executable"/)
    expect(() => decodeStateDocument(configured({ kind: "configured-agent", args: [] }))).toThrow(/unknown key "args"/)
    expect(() => decodeStateDocument(withSession((session) => { session.launch = { executable: "pi", kind: "configured-agent" } }))).toThrow(/unknown key "executable"/)
    expect(() => decodeStateDocument(withSession((session) => { session.launch = { executable: "pi", kind: "terminal" } }))).toThrow(/unknown key "kind"/)

    expect(() => decodeStateDocument(withSession((session) => {
      session.launch = { kind: "configured-agent" }
      session.run = { kind: "terminal" }
    }))).toThrow(/configured agent launch, which needs a conversation run/)
    expect(() => decodeStateDocument(withSession((session) => {
      session.launch = { kind: "configured-agent" }
      session.run = { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", sessionFile: "/state/sess-a1.jsonl", summary }
    }))).toThrow(/configured agent launch, which needs a state directory/)

    expect(decodeStateDocument(withSession((session) => {
      session.launch = { executable: "pi", args: ["--session", "/state/sess-a1.jsonl"] }
      session.run = { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", sessionFile: "/state/sess-a1.jsonl", summary }
    })).stations[0]!.sessions[0]!.launch).toEqual({ executable: "pi", args: ["--session", "/state/sess-a1.jsonl"] })
  })

  test("the coupled type refuses a configured launch on a terminal and without its run", () => {
    const base = rawSession(populatedDocument().stations[0]!.sessions[0]!)
    const summary = { status: "idle" as const, revision: 0, epoch: 1, pendingRequests: 0 }
    const terminalConfigured = { ...base, launch: { kind: "configured-agent" as const }, run: { kind: "terminal" as const } }
    const missingRun = { ...base, launch: { kind: "configured-agent" as const } }
    const missingState = { ...base, launch: { kind: "configured-agent" as const }, run: { kind: "conversation" as const, program: "pi", summary } }
    expectTypeOf<typeof terminalConfigured>().not.toExtend<SessionRecord>()
    expectTypeOf<typeof missingRun>().not.toExtend<SessionRecord>()
    expectTypeOf<typeof missingState>().not.toExtend<SessionRecord>()
  })

  test("a condition kind outside the pinned list is refused", () => {
    expect(() =>
      decodeStateDocument({
        revision: 0,
        homeGarden: homeGardenAsShipped(),
        stations: [
          {
            id: "c",
            title: "C",
            updatedRevision: 0,
            draw: null,
            view: null,
            conditions: [{ kind: "vibes-off", detail: "no" }],
            sessions: [],
          },
        ],
        archived: [],
        invocations: {},
        retainedInvocations: [],
        requests: [],
      }),
    ).toThrow(/vibes-off/)
  })

  test("a station that still carries a pending version is refused", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    raw.stations[0].pendingVersion = { fingerprint: "ready456" }
    expect(() => decodeStateDocument(raw)).toThrow(/pendingVersion/)
  })

  test("a station's defaults are optional, exact, and survive the round trip", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    raw.stations[0].defaults = { agent: { model: { provider: "litellm", modelId: "gpt-5.6" } } }
    const decoded = decodeStateDocument(raw)
    expect(decoded.stations[0].defaults).toEqual({ agent: { model: { provider: "litellm", modelId: "gpt-5.6" } } })
    expect("defaults" in projectStation(decodeStateDocument(populatedDocument()).stations[0])).toBe(false)

    const stray = JSON.parse(JSON.stringify(raw))
    stray.stations[0].defaults.thinking = "high"
    expect(() => decodeStateDocument(stray)).toThrow(/thinking/)
    const retired = JSON.parse(JSON.stringify(raw))
    retired.stations[0].defaults.model = { provider: "litellm", modelId: "gpt-5.6" }
    expect(() => decodeStateDocument(retired)).toThrow(/model/)
    const partial = JSON.parse(JSON.stringify(raw))
    delete partial.stations[0].defaults.agent.model.modelId
    expect(() => decodeStateDocument(partial)).toThrow(/modelId/)
  })

  test("the wire's default model is the station override's, on the declared agent alone", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    raw.stations[0].agent = "pi"
    const wireOf = (agent: unknown) => {
      raw.stations[0].defaults = { agent }
      return projectStation(decodeStateDocument(raw).stations[0])
    }
    const model = { provider: "litellm", modelId: "gpt-5.6" }
    expect(wireOf({ model }).defaults).toEqual({ model })
    expect(wireOf({ program: "pi", model, effort: "high" }).defaults).toEqual({ model })
    expect("defaults" in wireOf({ program: "codex", model })).toBe(false)
    expect("defaults" in wireOf({ program: "codex", effort: "high", account: "work" })).toBe(false)
    raw.stations[0].defaults.agent.wear = "x"
    expect(() => decodeStateDocument(raw)).toThrow(/"wear"/)
  })

  test("a non-integer revision is refused", () => {
    expect(() =>
      decodeStateDocument({ revision: 1.5, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [], archived: [], invocations: {}, retainedInvocations: [], requests: [] }),
    ).toThrow(/revision/)
  })

  test("a negative revision is refused", () => {
    expect(() =>
      decodeStateDocument({ revision: -1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [], archived: [], invocations: {}, retainedInvocations: [], requests: [] }),
    ).toThrow(/revision/)
  })

  test("a stored invocation must be a result or an error, nothing else", () => {
    expect(() =>
      decodeStateDocument({
        revision: 0,
        homeGarden: homeGardenAsShipped(),
        stations: [],
        archived: [],
        invocations: { "inv-1": { outcome: "pending" } },
        retainedInvocations: [],
        requests: [],
      }),
    ).toThrow(/outcome/)
  })

  test("a stored rename refused for a moved identity keeps the identity that stands, and one carrying a malformed identity is refused", () => {
    const moved = { sessionId: "s1", expected: 1, current: { identityRevision: 2, displayName: "Theirs", subtitle: null, refs: [] } }
    const documentWith = (answer: unknown) => ({ revision: 0, stations: [], archived: [], invocations: { "inv-1": answer }, retainedInvocations: [], requests: [], homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } } })
    const answer = { outcome: "error" as const, message: "moved", code: "identity-revision-moved" as const, moved }
    expect(decodeStateDocument(documentWith(answer)).invocations["inv-1"]).toEqual(answer)
    expect(() => decodeStateDocument(documentWith({ ...answer, moved: { ...moved, current: { displayName: "Theirs" } } }))).toThrow(/moved/)
  })

  test("retained invocation ids are unique and name stored answers", () => {
    const missing = JSON.parse(JSON.stringify(populatedDocument()))
    missing.retainedInvocations = ["missing"]
    expect(() => decodeStateDocument(missing)).toThrow(/missing/)

    const duplicate = JSON.parse(JSON.stringify(populatedDocument()))
    duplicate.retainedInvocations = ["inv-1", "inv-1"]
    expect(() => decodeStateDocument(duplicate)).toThrow(/inv-1/)
  })

  test("prototype-named invocation ids and env keys round-trip as data", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    raw.invocations = JSON.parse(
      '{"toString":{"outcome":"result","result":1},"constructor":{"outcome":"result","result":2},"__proto__":{"outcome":"result","result":3}}',
    )
    raw.retainedInvocations = ["toString", "constructor", "__proto__"]
    raw.stations[0].sessions[0].launch.env = JSON.parse(
      '{"toString":"one","constructor":"two","__proto__":"three"}',
    )

    const decoded = decodeStateDocument(raw)

    expect(Object.getPrototypeOf(decoded.invocations)).toBeNull()
    expect(Object.getPrototypeOf(decoded.stations[0].sessions[0].launch.env)).toBeNull()
    expect(JSON.parse(JSON.stringify(decoded.invocations))).toEqual(
      raw.invocations,
    )
    expect(JSON.parse(JSON.stringify(decoded.stations[0].sessions[0].launch.env))).toEqual(
      raw.stations[0].sessions[0].launch.env,
    )
  })

  test("something that is not an object at all is refused speakably", () => {
    expect(() => decodeStateDocument("a string")).toThrow(/state document/)
  })
})

describe("the run helpers", () => {
  const idleSummary = { status: "idle" as const, revision: 1, epoch: 1, pendingRequests: 0 }
  const waitingSummary = { status: "waiting" as const, revision: 4, epoch: 1, pendingRequests: 1 }
  const stateDir = "/state/conversations/sess-a1"

  const configured = (
    overrides: Partial<ConversationRunRecord> = {},
  ): SessionRecord => {
    const base: ConversationRunRecord & { stateDir: string } = {
      kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
      program: "pi",
      stateDir,
      summary: { ...idleSummary },
    }
    return {
      id: "sess-a1",
      callsign: "called-sess-a1",
      identityRevision: 0,
      displayName: "Configured",
      alive: true,
      machine: "local",
      terminal: "zellij",
      terminalSessionId: null,
      token: "tok-1",
      launch: { kind: "configured-agent" },
      card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
      run: { ...base, ...overrides },
    }
  }

  const returnRun = (session: SessionRecord): ConversationRunRecord => {
    if (session.run?.kind !== "conversation") throw new Error("expected a conversation run")
    return session.run
  }

  test("a configured record keeps its program and state directory whatever run it is handed", () => {
    const input = configured()
    const replaced = withConversationRun(input, {
      kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
      program: "claude",
      stateDir: "/elsewhere",
      summary: { ...waitingSummary },
    })
    const erased = withConversationRun(input, {
      kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
      program: "pi",
      summary: { ...idleSummary, revision: 5 },
    })
    expect(returnRun(replaced)).toMatchObject({ program: "pi", stateDir, summary: waitingSummary })
    expect(returnRun(erased)).toMatchObject({ program: "pi", stateDir, summary: { ...idleSummary, revision: 5 } })
  })

  test("a callback's returned run cannot replace or erase a configured record's program or home", () => {
    const input = configured()
    const replaced = mapConversationRun(input, () => ({
      kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
      program: "claude",
      stateDir: "/elsewhere",
      summary: { ...waitingSummary },
    }))
    const erased = mapConversationRun(input, () => ({
      kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
      program: "pi",
      summary: { ...idleSummary, revision: 5 },
    }))
    expect(returnRun(replaced)).toMatchObject({ program: "pi", stateDir, summary: waitingSummary })
    expect(returnRun(erased)).toMatchObject({ program: "pi", stateDir, summary: { ...idleSummary, revision: 5 } })
    expect(returnRun(input)).toMatchObject({ program: "pi", stateDir })
  })

  test("the run a callback is handed is a top-level copy, so mutating it cannot reach the record", () => {
    const input = configured()
    const before = JSON.stringify(input)
    const returned = mapConversationRun(input, (run) => {
      const writable = run as ConversationRunRecord
      writable.program = "claude"
      delete writable.stateDir
      return { ...writable, summary: { ...waitingSummary } }
    })
    expect(JSON.stringify(input)).toBe(before)
    expect(returnRun(input)).toMatchObject({ program: "pi", stateDir })
    expect(returnRun(returned)).toMatchObject({ program: "pi", stateDir, summary: waitingSummary })
  })

  test("an ordinary update keeps the fields it changed and the record's arm", () => {
    const boards = {
      plan: {
        revision: 2,
        shapes: [{ id: "w", kind: "rect" as const, x: 1, y: 2, w: 3, h: 4 }],
      },
    }
    const input = configured({ draft: "old", resume: { cursor: 1 } })
    const returned = mapConversationRun(input, (run) => ({
      ...run,
      summary: { ...waitingSummary },
      draft: "new",
      resume: { cursor: 2 },
      boards,
      configured: { model: { provider: "litellm", modelId: "gpt-5.6" }, thinkingLevel: "high" },
    }))
    expect(returnRun(returned)).toMatchObject({
      program: "pi",
      stateDir,
      summary: waitingSummary,
      draft: "new",
      resume: { cursor: 2 },
      boards,
      configured: { model: { provider: "litellm", modelId: "gpt-5.6" }, thinkingLevel: "high" },
    })
    expect(isConfiguredAgentSession(returned)).toBe(true)
  })

  test("a terminal or runless session passes through the map untouched", () => {
    const runless = rawSession(populatedDocument().stations[0]!.sessions[0]!)
    const terminal: SessionRecord = { ...runless, run: { kind: "terminal" } }
    let called = false
    const change = (): ConversationRunRecord => {
      called = true
      return { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", stateDir, summary: { ...idleSummary } }
    }
    expect(mapConversationRun(runless, change)).toBe(runless)
    expect(mapConversationRun(terminal, change)).toBe(terminal)
    expect(called).toBe(false)
  })

  test("a raw legacy record keeps its verbatim launch and environment through the map", () => {
    const raw: RawLaunchSessionRecord = {
      ...rawSession(populatedDocument().stations[0]!.sessions[0]!),
      launch: {
        executable: "/bin/zsh",
        args: ["-lc", "pi --session /state/c.jsonl"],
        cwd: "/work",
        env: { HOME: "/home/u", GH_PAGER: "cat" },
      },
      run: {
        kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
        program: "pi",
        sessionFile: "/state/c.jsonl",
        summary: { ...idleSummary },
      },
    }
    const before = JSON.stringify(raw)
    const returned = mapConversationRun(raw, (run) => run)
    expect(JSON.stringify(returned)).toBe(before)
    expect(returned.launch).toEqual(raw.launch)
    expect(isConfiguredAgentSession(returned)).toBe(false)
  })
})

describe("the wire additions (ledger 18 a · 59 · 177 · 190; rulings 2)", () => {
  test("session clocks and parent, a station's icon and actions, the composer, mail's addressee and a failed action round-trip", () => {
    const document = populatedDocument()
    const workers = document.stations[0]!
    const extended: StateDocument = {
      ...document,
      stations: [
        {
          ...workers,
          icon: "users",
          actions: [{ name: "delegate", title: "New worker…", primary: true, takesInput: true }],
          agent: "acme-agent",
          agentLabel: "Acme agent",
          agentIcon: "M12 3 L22 20 L2 20 Z",
          launchPreview: { program: { id: "codex", label: "Codex" }, model: { kind: "named", value: "gpt-policy", name: "GPT Policy" }, effort: { kind: "named", name: "high" } },
          sessions: [
            {
              ...workers.sessions[0]!,
              createdAt: "2026-09-03T10:00:00.000Z",
              lastActiveAt: "2026-09-03T11:00:00.000Z",
              lastPromptAt: "2026-09-03T11:05:00.000Z",
              mail: {
                revision: 1,
                bytes: 5,
                spoken: 1,
                messages: [{ id: "m1", revision: 1, from: { kind: "agent", sessionId: "child" }, body: "hello", createdAt: "2026-09-03T10:30:00Z", to: { kind: "user" }, when: "now", meta: { delivery: "queue" } }],
              },
            },
            { ...workers.sessions[0]!, id: "child", callsign: "called-child", identityRevision: 0, parentId: workers.sessions[0]!.id, createdAt: "2026-09-03T10:05:00.000Z" },
          ],
        },
      ],
      invocations: {
        ...document.invocations,
        "inv-3": { outcome: "error", message: "git timed out" },
        "inv-4": { outcome: "error", message: '"alpha" is loaded on dev-box. Unload it there (Settings › Machines › Release) before loading it here.', code: "station-held-elsewhere" },
      },
      composer: { recents: [{ provider: "litellm", modelId: "kimi" }] },
    }
    expect(decodeStateDocument(JSON.parse(JSON.stringify(extended)))).toEqual(extended)
    const wire = projectStation(extended.stations[0]!)
    expect(wire.icon).toBe("users")
    expect(wire.actions).toEqual([{ name: "delegate", title: "New worker…", primary: true, takesInput: true }])
    expect(wire).toMatchObject({ agent: "acme-agent", agentLabel: "Acme agent", agentIcon: "M12 3 L22 20 L2 20 Z" })
    expect(wire.launchPreview).toEqual(extended.stations[0]!.launchPreview)
    expect("agent" in projectStation(workers)).toBe(false)
    expect("agentLabel" in projectStation(workers)).toBe(false)
    const withStation = (patch: Record<string, unknown>) => {
      const { agent: _agent, agentLabel: _label, agentIcon: _icon, ...bare } = extended.stations[0]!
      return JSON.parse(JSON.stringify({ ...extended, stations: [{ ...bare, ...patch }] }))
    }
    expect(() => decodeStateDocument(withStation({ agent: "" }))).toThrow(/stations\[0\]\.agent must be a non-empty program id/)
    expect(() => decodeStateDocument(withStation({ agentLabel: "Acme agent" }))).toThrow(/stations\[0\]\.agentLabel and stations\[0\]\.agentIcon ride beside stations\[0\]\.agent/)
    expect(() => decodeStateDocument(withStation({ agent: "acme-agent", agentLabel: "Acme\nagent" }))).toThrow(/stations\[0\]\.agentLabel must be one non-empty trimmed line/)
    expect(() => decodeStateDocument(withStation({ agent: "acme-agent", agentIcon: "<svg/>" }))).toThrow(/stations\[0\]\.agentIcon must be SVG path data/)
    expect(declaredAgentOf({ id: "acme-agent", label: "  Acme   agent  ", icon: "M12 3 L22 20 L2 20 Z" })).toEqual({ agent: "acme-agent", agentLabel: "Acme agent", agentIcon: "M12 3 L22 20 L2 20 Z" })
    expect(declaredAgentOf({ id: "pi" })).toEqual({ agent: "pi" })
    expect(wire.sessions[0]).toMatchObject({ createdAt: "2026-09-03T10:00:00.000Z", lastActiveAt: "2026-09-03T11:00:00.000Z", lastPromptAt: "2026-09-03T11:05:00.000Z" })
    expect(wire.sessions[1]?.parentId).toBe(workers.sessions[0]!.id)
    expect(projectSnapshot(extended).composer).toEqual({ recents: [{ provider: "litellm", modelId: "kimi" }] })
  })

  test("a session-owned station's owner rides the document and the wire, and refuses as anything but a string", () => {
    const document = populatedDocument()
    const workers = document.stations[0]!
    const owned: StateDocument = {
      ...document,
      stations: [workers, { ...workers, id: "wf-review", title: "Review", sessions: [], ownerSessionId: workers.sessions[0]!.id }],
    }
    expect(decodeStateDocument(JSON.parse(JSON.stringify(owned)))).toEqual(owned)
    expect(projectStation(owned.stations[1]!).ownerSessionId).toBe(workers.sessions[0]!.id)
    expect(projectStation(workers)).not.toHaveProperty("ownerSessionId")
    expect(() =>
      decodeStateDocument(JSON.parse(JSON.stringify({ ...document, stations: [{ ...workers, ownerSessionId: 7 }] }))),
    ).toThrow(/ownerSessionId must be a string/)
  })

  test("an action a station lends failing stations keeps its mark, and no other mark is read", () => {
    const document = populatedDocument()
    const withActions = (actions: object[]) => JSON.parse(JSON.stringify({ ...document, stations: [{ ...document.stations[0]!, actions }] }))
    const lent = { name: "fix", title: "Fix in Upkeep", takesInput: true, offers: "station-failure" as const }
    expect(decodeStateDocument(withActions([lent])).stations[0]!.actions).toEqual([lent])
    expect(() => decodeStateDocument(withActions([{ ...lent, offers: "anything" }]))).toThrow(/offers must be "station-failure"/)
  })

  test("a clock that is not a date, an action without its title and a stranger's addressee refuse", () => {
    const document = populatedDocument()
    const withSession = (extra: object) =>
      JSON.parse(JSON.stringify({ ...document, stations: [{ ...document.stations[0]!, sessions: [{ ...document.stations[0]!.sessions[0]!, ...extra }] }] }))
    expect(() => decodeStateDocument(withSession({ createdAt: "yesterday" }))).toThrow(/createdAt must be a date/)
    expect(() => decodeStateDocument(withSession({ lastPromptAt: "yesterday" }))).toThrow(/lastPromptAt must be a date/)
    expect(() => decodeStateDocument(JSON.parse(JSON.stringify({ ...document, stations: [{ ...document.stations[0]!, actions: [{ name: "x", takesInput: false }] }] })))).toThrow(/title/)
    expect(() =>
      decodeStateDocument(
        withSession({ mail: { revision: 1, bytes: 1, spoken: 1, messages: [{ id: "m", revision: 1, from: { kind: "user" }, body: "x", createdAt: "2026-09-03T10:00:00Z", to: { kind: "agent" }, when: "now", meta: { delivery: "queue" } }] } }),
      ),
    ).toThrow(/to.kind must be "user"/)
  })
})


test("a session's remembered desk restores as the bytes it was, and a desk bigger than a desk refuses", () => {
  const document = populatedDocument()
  const withDesk = (desk: unknown): unknown =>
    JSON.parse(
      JSON.stringify({
        ...document,
        stations: [
          {
            ...document.stations[0]!,
            sessions: [{ ...document.stations[0]!.sessions[0]!, desk }],
          },
        ],
      }),
    )
  const bytes = 'not json { "opened": \u27e8desk\u27e9'
  const restored = decodeStateDocument(withDesk(bytes))
  expect(restored.stations[0]?.sessions[0]?.desk).toBe(bytes)
  expect(projectSnapshot(restored).stations[0]?.sessions[0]?.desk).toBe(bytes)

  expect(decodeStateDocument(JSON.parse(JSON.stringify(document))).stations[0]?.sessions[0]).not.toHaveProperty("desk")

  expect(() => decodeStateDocument(withDesk({ opened: ["chat"] }))).toThrow(/desk must be a string/)
  expect(() => decodeStateDocument(withDesk("x".repeat(SESSION_DESK_MAX_BYTES + 1)))).toThrow(/at most 4096/)
  expect(() => decodeStateDocument(withDesk("x".repeat(SESSION_DESK_MAX_BYTES)))).not.toThrow()
})

test("an unlisted session restores unlisted; the key is true or absent, never false", () => {
  const document = populatedDocument()
  const withUnlisted = (unlisted: unknown): unknown =>
    JSON.parse(JSON.stringify({ ...document, stations: [{ ...document.stations[0]!, sessions: [{ ...document.stations[0]!.sessions[0]!, unlisted }] }] }))
  expect(decodeStateDocument(withUnlisted(true)).stations[0]?.sessions[0]?.unlisted).toBe(true)
  expect(() => decodeStateDocument(withUnlisted(false))).toThrow(/unlisted must be true when present/)
})

describe("decodeStateDocument invariants", () => {
  const withStation = (extra: Record<string, unknown>): unknown => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    Object.assign(raw.stations[0], extra)
    return raw
  }

  test("a station naming two primary actions is refused", () => {
    expect(() =>
      decodeStateDocument(
        withStation({
          actions: [
            { name: "review", title: "Review", takesInput: false, primary: true },
            { name: "merge", title: "Merge", takesInput: false, primary: true },
          ],
        }),
      ),
    ).toThrow(/one primary action[\s\S]*"review"[\s\S]*"merge"/)
    expect(() =>
      decodeStateDocument(
        withStation({
          actions: [
            { name: "review", title: "Review", takesInput: false, primary: true },
            { name: "merge", title: "Merge", takesInput: false },
          ],
        }),
      ),
    ).not.toThrow()
  })

  test("a station wearing an icon the kit cannot draw is refused", () => {
    expect(() => decodeStateDocument(withStation({ icon: "banana" }))).toThrow(
      /icon must be one of the kit's icon names/,
    )
    expect(() => decodeStateDocument(withStation({ icon: "users" }))).not.toThrow()
  })

  test("more composer recents than the composer keeps is refused", () => {
    const withRecents = (count: number): unknown => ({
      ...JSON.parse(JSON.stringify(emptyStateDocument())),
      composer: {
        recents: Array.from({ length: count }, (_, index) => ({
          provider: "anthropic",
          modelId: `m${index}`,
        })),
      },
    })
    expect(() => decodeStateDocument(withRecents(6))).toThrow(/at most 5 recents/)
    expect(() => decodeStateDocument(withRecents(5))).not.toThrow()
  })

  test("the same session id twice — on the board or in the archive — is refused", () => {
    const twiceOnBoard = JSON.parse(JSON.stringify(populatedDocument()))
    twiceOnBoard.stations[0].sessions.push({
      ...twiceOnBoard.stations[0].sessions[0],
      token: "tok-2",
    })
    expect(() => decodeStateDocument(twiceOnBoard)).toThrow(
      /the session "sess-a1" is recorded twice/,
    )

    const twiceArchived = JSON.parse(JSON.stringify(populatedDocument()))
    twiceArchived.archived.push(JSON.parse(JSON.stringify(twiceArchived.archived[0])))
    expect(() => decodeStateDocument(twiceArchived)).toThrow(
      /the session "sess-old" is recorded twice/,
    )

    const bothPlaces = JSON.parse(JSON.stringify(populatedDocument()))
    bothPlaces.archived.push({
      stationId: "pr-babysitters",
      session: JSON.parse(JSON.stringify(bothPlaces.stations[0].sessions[0])),
    })
    expect(() => decodeStateDocument(bothPlaces)).toThrow(
      /the session "sess-a1" is recorded twice/,
    )
  })
})
describe("a document written before attention was stored (CFG-04)", () => {
  const legacy = async (): Promise<unknown> =>
    JSON.parse(await readFile(join(import.meta.dir, "fixtures", "inbox-before-attention.json"), "utf8"))

  test("the strict decoder refuses the unversioned file for the facts it lacks and the feed it still carries", async () => {
    const raw = JSON.parse(JSON.stringify(await legacy()).replaceAll('"contexts":', '"stations":').replaceAll('"context":', '"station":')) as { inbox: unknown; invocations: Record<string, unknown> }
    expect(() => decodeStateDocument(raw)).toThrow(/carries an unknown key "inbox"/)
    const { inbox: _inbox, ...withoutFeed } = raw
    expect(() => decodeStateDocument(withoutFeed)).toThrow(/is missing "requests"/)
    expect(() => decodeStateDocument({ ...withoutFeed, requests: [], homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } } })).toThrow(/invocations\["inv-git"\] carries an unknown key "failed"/)
  })

  test("through the ladder it restores whole, without the feed, and writes back as itself", async () => {
    const restored = restoreStateDocument(await legacy(), { now: Date.parse("2026-09-03T11:00:00.000Z"), buildId: "test", homeAccounts: NO_ADDED_ACCOUNTS }).document
    expect(restored).not.toHaveProperty("inbox")
    for (const station of restored.stations) expect(station).not.toHaveProperty("inboxItems")
    expect(restored.invocations).toEqual({})
    expect(decodeStateDocument(JSON.parse(JSON.stringify(restored)))).toEqual(restored)
  })
})

describe("a conversation's captured transcript authority", () => {
  const withAccess = (access: unknown): Record<string, unknown> => {
    const raw = JSON.parse(JSON.stringify(emptyStateDocument())) as Record<string, unknown>
    return {
      ...raw,
      stations: [
        {
          id: "workers",
          title: "Workers",
          updatedRevision: 0,
          draw: null,
          view: null,
          conditions: [],
          sessions: [
            {
              id: "sess-a1",
              callsign: "called-sess-a1",
              identityRevision: 0,
              displayName: "A",
              alive: false,
              machine: "local",
              terminal: "pi",
              terminalSessionId: null,
              token: "tok",
              launch: { kind: "configured-agent" },
              card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
              run: {
                kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
                program: "pi",
                stateDir: "/state/conversations/sess-a1",
                summary: { status: "exited", revision: 0, epoch: 1, pendingRequests: 0 },
                ...(access === undefined ? {} : { transcriptAccess: access }),
              },
            },
          ],
        },
      ],
    }
  }
  const owned = { epoch: 1, roots: [{ kind: "owned", relative: "logs" }] }
  const external = {
    epoch: 2,
    roots: [{ kind: "external", anchor: "/Users/x/.provider", device: "16777232", inode: "987", relative: "projects/slug" }],
  }

  test("both arms of the closed union round-trip, and an absent grant stays absent", () => {
    const runOf = (raw: Record<string, unknown>) => decodeStateDocument(raw).stations[0]!.sessions[0]!.run
    expect(runOf(withAccess(undefined))).not.toHaveProperty("transcriptAccess")
    expect(runOf(withAccess(owned))).toMatchObject({ transcriptAccess: owned })
    expect(runOf(withAccess(external))).toMatchObject({ transcriptAccess: external })
    const anchoredAtRoot = {
      epoch: 3,
      roots: [{ kind: "external", anchor: "/", device: "1", inode: "2", relative: "tmp/project" }],
    }
    expect(runOf(withAccess(anchoredAtRoot))).toMatchObject({ transcriptAccess: anchoredAtRoot })
  })

  test("a grant of an untagged shape, a malformed descendant, a non-decimal identity or an excessive list refuses", () => {
    expect(() => decodeStateDocument(withAccess({ epoch: 1, roots: ["/Users/x"] })))
      .toThrow(/transcriptAccess\.roots\[0\] must be an object/)
    expect(() => decodeStateDocument(withAccess({ epoch: 1, roots: [{ kind: "external", anchor: "/x", device: "1", inode: "2", relative: "../escape" }] })))
      .toThrow(/relative must be a bounded relative descendant/)
    expect(() => decodeStateDocument(withAccess({ epoch: 1, roots: [{ kind: "external", anchor: "/x", device: "1.5", inode: "2", relative: "" }] })))
      .toThrow(/device must be a bounded decimal identity/)
    expect(() => decodeStateDocument(withAccess({ epoch: 1, roots: [{ kind: "external", anchor: "relative", device: "1", inode: "2", relative: "" }] })))
      .toThrow(/anchor must be a bounded normalized absolute path/)
    expect(() => decodeStateDocument(withAccess({ epoch: 1, roots: [{ kind: "external", anchor: "/", device: "1", inode: "2", relative: "" }] })))
      .toThrow(/filesystem root/)
    expect(() => decodeStateDocument(withAccess({ epoch: 1, roots: [{ kind: "owned", relative: "a" }, { kind: "owned", relative: "a" }] })))
      .toThrow(/repeats a captured root/)
    expect(() => decodeStateDocument(withAccess({ epoch: 1, roots: Array.from({ length: 9 }, () => ({ kind: "owned", relative: "" })) })))
      .toThrow(/keeps at most 8/)
    expect(() => decodeStateDocument(withAccess({ epoch: 0, roots: [] }))).toThrow(/epoch must be at least 1/)
    expect(() => decodeStateDocument(withAccess({ epoch: 1, roots: [], extra: true })))
      .toThrow(/extra/)
  })
})
