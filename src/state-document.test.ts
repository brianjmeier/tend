import { describe, expect, test } from "bun:test"

import {
  decodeStateDocument,
  emptyStateDocument,
  frameOf,
  projectSnapshot,
  type StateDocument,
} from "./state-document"
import { FRAME_KINDS } from "./wire-vocabulary"

/** A fully-populated document exercising every field the decoder knows. */
const populatedDocument = (): StateDocument => ({
  revision: 41,
  contexts: [
    {
      id: "pr-babysitters",
      title: "PR Babysitters",
      draw: { stacks: [["PR #15", "PR #16"]] },
      view: { href: "/v1/views/pr-babysitters/abc123", fingerprint: "abc123" },
      conditions: [{ kind: "loop-failing", detail: "poll: gh timeout" }],
      sessions: [
        {
          id: "sess-a1",
          displayName: "PR #15",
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
            context: { title: "PR #15", tone: "active" },
            agent: null,
          },
        },
      ],
    },
  ],
  archived: [
    {
      contextId: "workers",
      session: {
        id: "sess-old",
        displayName: "Shelved",
        alive: false,
        machine: "local",
        terminal: "zellij",
        terminalSessionId: null,
        token: "tok-old",
        launch: { executable: "sh" },
        card: { context: null, agent: null },
      },
    },
  ],
  invocations: {
    "inv-1": { outcome: "result", result: { sessionId: "sess-a1" } },
    "inv-2": { outcome: "error", message: "The PR does not exist." },
  },
})

describe("emptyStateDocument", () => {
  test("starts at revision 0 with nothing in it", () => {
    expect(emptyStateDocument()).toEqual({
      revision: 0,
      contexts: [],
      archived: [],
      invocations: {},
    })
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
      "context-unavailable",
      "duplicate-id",
      "provisioning",
      "reconnecting",
      "reload-failing",
      "adapter-failing",
      "arrival-failing",
      "loop-failing",
    ])
  })
})

describe("projectSnapshot", () => {
  test("an empty document projects the empty canvas", () => {
    expect(projectSnapshot(emptyStateDocument())).toEqual({
      revision: 0,
      contexts: [],
    })
  })

  test("the wire sees facts and draws, never launches or tokens", () => {
    expect(projectSnapshot(populatedDocument())).toEqual({
      revision: 41,
      contexts: [
        {
          id: "pr-babysitters",
          title: "PR Babysitters",
          draw: { stacks: [["PR #15", "PR #16"]] },
          view: {
            href: "/v1/views/pr-babysitters/abc123",
            fingerprint: "abc123",
          },
          sessions: [
            {
              id: "sess-a1",
              displayName: "PR #15",
              alive: true,
              machine: "local",
              terminal: "zellij",
              card: {
                context: { title: "PR #15", tone: "active" },
                agent: null,
              },
            },
          ],
          frame: { kind: "loop-failing", detail: "poll: gh timeout" },
        },
      ],
    })
  })
})

describe("decodeStateDocument", () => {
  test("a valid document round-trips through its own JSON", () => {
    const document = populatedDocument()
    expect(decodeStateDocument(JSON.parse(JSON.stringify(document)))).toEqual(
      document,
    )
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
      contexts: [
        {
          id: "c",
          title: "C",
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

  test("an unknown key on a context is refused", () => {
    expect(() =>
      decodeStateDocument({
        revision: 0,
        contexts: [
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
      }),
    ).toThrow(/extra/)
  })

  test("an unknown key on a session is refused", () => {
    const document = populatedDocument()
    const raw = JSON.parse(JSON.stringify(document))
    raw.contexts[0].sessions[0].sneaky = "yes"
    expect(() => decodeStateDocument(raw)).toThrow(/sneaky/)
  })

  test("a condition kind outside the pinned list is refused", () => {
    expect(() =>
      decodeStateDocument({
        revision: 0,
        contexts: [
          {
            id: "c",
            title: "C",
            draw: null,
            view: null,
            conditions: [{ kind: "vibes-off", detail: "no" }],
            sessions: [],
          },
        ],
        archived: [],
        invocations: {},
      }),
    ).toThrow(/vibes-off/)
  })

  test("a non-integer revision is refused", () => {
    expect(() =>
      decodeStateDocument({ revision: 1.5, contexts: [], archived: [], invocations: {} }),
    ).toThrow(/revision/)
  })

  test("a negative revision is refused", () => {
    expect(() =>
      decodeStateDocument({ revision: -1, contexts: [], archived: [], invocations: {} }),
    ).toThrow(/revision/)
  })

  test("a stored invocation must be a result or an error, nothing else", () => {
    expect(() =>
      decodeStateDocument({
        revision: 0,
        contexts: [],
        archived: [],
        invocations: { "inv-1": { outcome: "pending" } },
      }),
    ).toThrow(/outcome/)
  })

  test("something that is not an object at all is refused speakably", () => {
    expect(() => decodeStateDocument("a string")).toThrow(/state document/)
  })
})
