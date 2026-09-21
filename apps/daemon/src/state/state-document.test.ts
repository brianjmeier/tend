import { describe, expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

import {
  decodeStateDocument,
  emptyStateDocument,
  frameOf,
  projectSnapshot,
  SESSION_DESK_MAX_BYTES,
  type StateDocument,
  projectContext,
} from "./state-document"
import { restoreStateDocument } from "./state-document-version"
import { FRAME_KINDS } from "../../../../packages/protocol/src/wire-vocabulary"
import { CONVERSATION_DRAFT_MAX_BYTES } from "../../../../packages/tend/src/index"

/** A fully-populated document exercising every field the decoder knows. */
const populatedDocument = (): StateDocument => ({
  revision: 41,
  contexts: [
    {
      id: "pr-babysitters",
      title: "PR Babysitters",
      updatedRevision: 37,
      draw: { stacks: [["PR #15", "PR #16"]] },
      view: { href: "/v1/views/pr-babysitters/abc123", fingerprint: "abc123" },
      pendingVersion: { fingerprint: "ready456" },
      conditions: [{ kind: "loop-failing", detail: "poll: gh timeout" }],
      sessions: [
        {
          id: "sess-a1",
          displayName: "PR #15",
          subtitle: "Review the parser",
          refs: [{ kind: "pr", id: "15", url: "https://github.com/o/r/pull/15", target: { context: "prs", desk: "15" } }],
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
        subtitle: "Archived context",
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
  retainedInvocations: ["inv-1", "inv-2"],
})

describe("emptyStateDocument", () => {
  test("starts at revision 0 with nothing in it", () => {
    expect(emptyStateDocument()).toEqual({
      revision: 0,
      contexts: [],
      archived: [],
      invocations: {},
      retainedInvocations: [],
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
      "context-unavailable",
      "duplicate-id",
      "provisioning",
      "reconnecting",
      "reload-failing",
      "unpinned-activation",
      "adapter-failing",
      "arrival-failing",
      "loop-failing",
    ])
  })
})

describe("projectSnapshot", () => {
  test("an empty document projects the empty board", () => {
    expect(projectSnapshot(emptyStateDocument())).toEqual({
      revision: 0,
      contexts: [],
      inbox: { items: [], unread: 0 },
    })
  })

  test("the wire sees facts and draws, never launches or tokens", () => {
    expect(projectSnapshot(populatedDocument())).toEqual({
      revision: 41,
      contexts: [
        {
          id: "pr-babysitters",
          title: "PR Babysitters",
          updatedRevision: 37,
          draw: { stacks: [["PR #15", "PR #16"]] },
          view: {
            href: "/v1/views/pr-babysitters/abc123",
            fingerprint: "abc123",
          },
          pendingVersion: { fingerprint: "ready456" },
          sessions: [
            {
              id: "sess-a1",
              displayName: "PR #15",
              subtitle: "Review the parser",
              refs: [{ kind: "pr", id: "15", url: "https://github.com/o/r/pull/15", target: { context: "prs", desk: "15" } }],
              alive: true,
              machine: "local",
              terminal: "zellij",
              mail: { revision: 0, count: 0 },
              card: {
                context: { title: "PR #15", tone: "active" },
                agent: null,
              },
            },
          ],
          frame: { kind: "loop-failing", detail: "poll: gh timeout" },
        },
      ],
      inbox: { items: [], unread: 0 },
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

  test("a stored subtitle is an optional string and never a rename instruction", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    raw.contexts[0].sessions[0].subtitle = null
    expect(() => decodeStateDocument(raw)).toThrow(/subtitle/)
    delete raw.contexts[0].sessions[0].subtitle
    expect(decodeStateDocument(raw).contexts[0]!.sessions[0]).not.toHaveProperty("subtitle")
  })

  test("a document from before refs reads unchanged, and a session's refs are read exactly or refused by name", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    delete raw.contexts[0].sessions[0].refs
    expect(decodeStateDocument(raw).contexts[0]!.sessions[0]).not.toHaveProperty("refs")
    raw.contexts[0].sessions[0].refs = [{ kind: "pr" }]
    expect(() => decodeStateDocument(raw)).toThrow(/contexts\[0\]\.sessions\[0\]\.refs\[0\] is missing "id"/)
    raw.contexts[0].sessions[0].refs = [{ kind: "pr", id: "15", target: { context: "prs", desk: "15", tab: "x" } }]
    expect(() => decodeStateDocument(raw)).toThrow(/refs\[0\]\.target carries an unknown key "tab"/)
    raw.contexts[0].sessions[0].refs = null
    expect(() => decodeStateDocument(raw)).toThrow(/refs must be an array/)
  })

  test("the wire's copy of a session's refs is its own, not the document's", () => {
    const document = populatedDocument()
    const wire = projectSnapshot(document)
    const projected = wire.contexts[0]!.sessions[0]!.refs![0]!
    expect(projected).toEqual(document.contexts[0]!.sessions[0]!.refs![0]!)
    expect(projected).not.toBe(document.contexts[0]!.sessions[0]!.refs![0]!)
    expect(projected.target).not.toBe(document.contexts[0]!.sessions[0]!.refs![0]!.target)
  })

  test("a context without its recency stamp is refused: the ladder supplies it, the decoder never does", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    delete raw.contexts[0].updatedRevision

    expect(() => decodeStateDocument(raw)).toThrow(/contexts\[0\].updatedRevision/)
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
          updatedRevision: 1,
          draw: { anything: [{ nested: true }], type: "not-interpreted" },
          view: null,
          pendingVersion: null,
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
        retainedInvocations: [],
      }),
    ).toThrow(/extra/)
  })

  test("a session written before mail existed restores with no mailbox", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    expect(Object.hasOwn(raw.contexts[0].sessions[0], "mail")).toBe(false)

    const restored = decodeStateDocument(raw)

    expect(restored.contexts[0]?.sessions[0]?.mail).toBeUndefined()
    /* Absent is empty, and the wire says so in numbers either way. */
    expect(projectSnapshot(restored).contexts[0]?.sessions[0]?.mail).toEqual({
      revision: 0,
      count: 0,
    })
  })

  test("a lifecycle owner rides the record and never the wire", () => {
    const document = populatedDocument()
    const owned: StateDocument = {
      ...document,
      contexts: document.contexts.map((context) => ({
        ...context,
        sessions: context.sessions.map((session) => ({
          ...session,
          lifecycleOwner: { contextId: "workers" },
        })),
      })),
    }

    expect(decodeStateDocument(JSON.parse(JSON.stringify(owned)))).toEqual(owned)
    /* Document-internal, like the token and the launch: the dispatch address
       is core's, not the renderer's. */
    expect(
      Object.hasOwn(
        projectSnapshot(owned).contexts[0]!.sessions[0]!,
        "lifecycleOwner",
      ),
    ).toBe(false)
    /* And a document written before owners existed still restores. */
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    expect(
      Object.hasOwn(raw.contexts[0].sessions[0], "lifecycleOwner"),
    ).toBe(false)
    expect(
      decodeStateDocument(raw).contexts[0]?.sessions[0]?.lifecycleOwner,
    ).toBeUndefined()
  })

  test("a malformed lifecycle owner refuses loudly rather than booting without it", () => {
    const withOwner = (lifecycleOwner: unknown) => {
      const raw = JSON.parse(JSON.stringify(populatedDocument()))
      raw.contexts[0].sessions[0].lifecycleOwner = lifecycleOwner
      return raw
    }
    expect(() => decodeStateDocument(withOwner("workers"))).toThrow(
      /lifecycleOwner must be an object/,
    )
    expect(() => decodeStateDocument(withOwner({}))).toThrow(/contextId/)
    expect(() =>
      decodeStateDocument(withOwner({ contextId: "workers", why: "cleanup" })),
    ).toThrow(/why/)
  })

  test("a mailbox round-trips whole, authors and all", () => {
    const document = populatedDocument()
    const withMail: StateDocument = {
      ...document,
      contexts: document.contexts.map((context) => ({
        ...context,
        sessions: context.sessions.map((session) => ({
          ...session,
          mail: {
            revision: 2,
            bytes: 9,
            messages: [
              {
                id: "msg-1",
                revision: 1,
                from: { kind: "user" as const },
                body: "hello",
                createdAt: "2026-08-12T09:00:00.000Z",
              },
              {
                id: "msg-2",
                revision: 2,
                from: { kind: "agent" as const, sessionId: "sess-b2" },
                body: "hi",
                createdAt: "2026-08-12T09:01:00.000Z",
              },
            ],
          },
        })),
      })),
    }

    expect(decodeStateDocument(JSON.parse(JSON.stringify(withMail)))).toEqual(
      withMail,
    )
    expect(projectSnapshot(withMail).contexts[0]?.sessions[0]?.mail).toEqual({
      revision: 2,
      count: 2,
    })
  })

  test("a malformed mailbox refuses loudly rather than booting without it", () => {
    const withMailbox = (mail: unknown) => {
      const raw = JSON.parse(JSON.stringify(populatedDocument()))
      raw.contexts[0].sessions[0].mail = mail
      return raw
    }
    const message = {
      id: "msg-1",
      revision: 1,
      from: { kind: "user" },
      body: "hello",
      createdAt: "2026-08-12T09:00:00.000Z",
    }

    expect(() =>
      decodeStateDocument(
        withMailbox({ revision: 1, bytes: 5, messages: [message], extra: 1 }),
      ),
    ).toThrow(/extra/)
    expect(() =>
      decodeStateDocument(
        withMailbox({
          revision: 1,
          bytes: 5,
          messages: [{ ...message, from: { kind: "nobody" } }],
        }),
      ),
    ).toThrow(/from\.kind must be "user", "agent", or "context"/)
    expect(() =>
      decodeStateDocument(
        withMailbox({
          revision: 2,
          bytes: 10,
          messages: [{ ...message, revision: 2 }, message],
        }),
      ),
    ).toThrow(/ascending revision order/)
    expect(() =>
      decodeStateDocument(
        withMailbox({ revision: 0, bytes: 5, messages: [message] }),
      ),
    ).toThrow(/older than its newest message/)
  })

  test("a run record round-trips, both kinds", () => {
    const document = populatedDocument()
    const withRuns: StateDocument = {
      ...document,
      contexts: document.contexts.map((context) => ({
        ...context,
        sessions: [
          { ...context.sessions[0]!, run: { kind: "terminal" as const } },
          {
            ...context.sessions[0]!,
            id: "sess-c9",
            run: {
              kind: "conversation" as const,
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

  test("the daemon's rest mark rides the run record as `true` or not at all, and never reaches the wire", () => {
    const document = populatedDocument()
    const marked: StateDocument = {
      ...document,
      contexts: document.contexts.map((context) => ({
        ...context,
        sessions: context.sessions.map((session) => ({
          ...session,
          run: {
            kind: "conversation" as const,
            program: "pi",
            sessionFile: "/state/conversations/sess-a1.jsonl",
            summary: { status: "exited" as const, revision: 0, epoch: 1, pendingRequests: 0 },
            restedByDaemon: true as const,
          },
        })),
      })),
    }
    const raw = JSON.parse(JSON.stringify(marked))
    expect(decodeStateDocument(raw)).toEqual(marked)
    const projected = projectSnapshot(marked).contexts[0]!.sessions[0]!
    expect(JSON.stringify(projected)).not.toContain("restedByDaemon")
    /* A document written before the key restores without it. */
    const bare = JSON.parse(JSON.stringify(marked))
    delete bare.contexts[0].sessions[0].run.restedByDaemon
    const restored = decodeStateDocument(bare).contexts[0]!.sessions[0]!.run
    expect(restored && Object.hasOwn(restored, "restedByDaemon")).toBe(false)
    /* The mark is a fact, not a flag: false is refused. */
    const off = JSON.parse(JSON.stringify(marked))
    off.contexts[0].sessions[0].run.restedByDaemon = false
    expect(() => decodeStateDocument(off)).toThrow(/restedByDaemon must be true/)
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
      contexts: document.contexts.map((context) => ({
        ...context,
        sessions: context.sessions.map((session) => ({
          ...session,
          run: {
            kind: "conversation" as const,
            program: "pi",
            sessionFile: "/state/conversations/sess-a1.jsonl",
            summary: { status: "idle" as const, revision: 0, epoch: 1, pendingRequests: 0 },
            boards: { plan: board },
            archivedBoards: { closed: { ...board, name: "closed plan" } },
          },
        })),
      })),
    }
    const raw = JSON.parse(JSON.stringify(withBoards))
    expect(decodeStateDocument(raw)).toEqual(withBoards)

    const projected = projectSnapshot(withBoards).contexts[0]!.sessions[0]!
    expect(projected.conversation?.boards).toEqual({ plan: board })
    expect(projected.conversation?.boards?.plan).not.toBe(board)
    expect(Object.hasOwn(projected.conversation!, "archivedBoards")).toBe(false)
    /* A conversation without boards puts no key on the wire. */
    const bare = JSON.parse(JSON.stringify(withBoards))
    delete bare.contexts[0].sessions[0].run.boards
    expect(
      Object.hasOwn(
        projectSnapshot(decodeStateDocument(bare)).contexts[0]!.sessions[0]!.conversation!,
        "boards",
      ),
    ).toBe(false)

    const stray = JSON.parse(JSON.stringify(withBoards))
    stray.contexts[0].sessions[0].run.boards.plan.shapes[0].fill = "red"
    expect(() => decodeStateDocument(stray)).toThrow(/run\.boards\.plan\.shapes\[0\] carries an unknown key "fill"/)
    const empty = JSON.parse(JSON.stringify(withBoards))
    empty.contexts[0].sessions[0].run.boards = {}
    expect(() => decodeStateDocument(empty)).toThrow(/at least one board/)
    /* Boards are a conversation's: a terminal run does not know the key. */
    const terminal = JSON.parse(JSON.stringify(withBoards))
    terminal.contexts[0].sessions[0].run = { kind: "terminal", boards: { plan: board } }
    expect(() => decodeStateDocument(terminal)).toThrow(/boards/)
  })

  test("a session written before runs existed restores with no run", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    expect(Object.hasOwn(raw.contexts[0].sessions[0], "run")).toBe(false)

    expect(
      decodeStateDocument(raw).contexts[0]?.sessions[0]?.run,
    ).toBeUndefined()
  })

  test("the wire glances at a conversation; the session file stays home", () => {
    const document = populatedDocument()
    const withConversation: StateDocument = {
      ...document,
      contexts: document.contexts.map((context) => ({
        ...context,
        sessions: context.sessions.map((session) => ({
          ...session,
          run: {
            kind: "conversation" as const,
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

    const projected = projectSnapshot(withConversation).contexts[0]!.sessions[0]!
    expect(
      decodeStateDocument(JSON.parse(JSON.stringify(withConversation))),
    ).toEqual(withConversation)
    expect(projected.conversation).toEqual({
      program: "pi",
      status: "running",
      revision: 4,
      epoch: 1,
      pendingRequests: 0,
    })
    expect(JSON.stringify(projected)).not.toContain("sessionFile")
    expect(JSON.stringify(projected)).not.toContain("unfinished daemon-owned words")

    /* A terminal-kind run — and an absent one — put nothing on the wire. */
    const terminal = projectSnapshot({
      ...withConversation,
      contexts: withConversation.contexts.map((context) => ({
        ...context,
        sessions: context.sessions.map((session) => ({
          ...session,
          run: { kind: "terminal" as const },
        })),
      })),
    }).contexts[0]!.sessions[0]!
    expect(Object.hasOwn(terminal, "conversation")).toBe(false)
    expect(
      Object.hasOwn(
        projectSnapshot(populatedDocument()).contexts[0]!.sessions[0]!,
        "conversation",
      ),
    ).toBe(false)
  })

  test("the glance carries the child's effort and its question (ledger 223, 127)", () => {
    const document = populatedDocument()
    const asking = (summary: Record<string, unknown>): StateDocument => ({
      ...document,
      contexts: document.contexts.map((context) => ({
        ...context,
        sessions: context.sessions.map((session) => ({
          ...session,
          run: {
            kind: "conversation" as const,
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

    expect(projectSnapshot(waiting).contexts[0]!.sessions[0]!.conversation).toEqual({
      program: "pi",
      status: "waiting",
      revision: 4,
      epoch: 1,
      pendingRequests: 1,
      model: "Kimi K3",
      thinkingLevel: "xhigh",
      question: "two scopes for THE-4335 — which one?",
    })
    expect(decodeStateDocument(JSON.parse(JSON.stringify(waiting)))).toEqual(waiting)

    /* Written by a daemon that knew neither field: both keys stay off. */
    const older = projectSnapshot(
      asking({ status: "waiting", revision: 4, epoch: 1, pendingRequests: 1 }),
    ).contexts[0]!.sessions[0]!.conversation!
    expect(Object.hasOwn(older, "thinkingLevel")).toBe(false)
    expect(Object.hasOwn(older, "question")).toBe(false)

    /* Words, not shapes, and never a paragraph. */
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
        contexts: document.contexts.map((context) => ({
          ...context,
          sessions: context.sessions.map((session) => ({
            ...session,
            run: { kind: "conversation", program: "pi", sessionFile: "/state/conversations/sess-a1.jsonl", summary: { status: "waiting", revision: 4, epoch: 1, pendingRequests: 1, ...summary } },
          })),
        })),
      }))
    const select = { requestId: "r1", kind: "select" as const, options: ["dashboard-only", "shared"] }
    const decoded = decodeStateDocument(asking({ question: "Which scope?", ask: select }))
    expect(decoded.contexts[0]!.sessions[0]!.run).toMatchObject({ kind: "conversation", summary: { question: "Which scope?", ask: select } })
    expect(projectSnapshot(decoded).contexts[0]!.sessions[0]!.conversation?.ask).toEqual(select)
    /* A permission and free text name no options; an older daemon's glance
       says nothing and still lands. */
    expect(decodeStateDocument(asking({ ask: { requestId: "r2", kind: "permission" } })).contexts[0]!.sessions[0]!.run).toMatchObject({ summary: { ask: { requestId: "r2", kind: "permission" } } })
    expect(Object.hasOwn(projectSnapshot(decodeStateDocument(asking({}))).contexts[0]!.sessions[0]!.conversation!, "ask")).toBe(false)
    /* Refused: a kind Tend does not answer, options on anything but a
       select, an option that is not a line, a missing request id. */
    expect(() => decodeStateDocument(asking({ ask: { requestId: "r1", kind: "editor" } }))).toThrow(/ask\.kind/)
    expect(() => decodeStateDocument(asking({ ask: { requestId: "r1", kind: "text", options: ["a"] } }))).toThrow(/options ride a select/)
    expect(() => decodeStateDocument(asking({ ask: { requestId: "r1", kind: "select", options: ["a", 2] } }))).toThrow(/options\[1\]/)
    expect(() => decodeStateDocument(asking({ ask: { requestId: "r1", kind: "select", options: ["a".repeat(141)] } }))).toThrow(/options\[0\]/)
    expect(() => decodeStateDocument(asking({ ask: { kind: "select", options: [] } }))).toThrow(/requestId/)
    expect(() => decodeStateDocument(asking({ ask: { requestId: "r1", kind: "select", method: "select" } }))).toThrow(/unknown key/)
  })

  test("a malformed run refuses loudly rather than booting without it", () => {
    const withRun = (run: unknown) => {
      const raw = JSON.parse(JSON.stringify(populatedDocument()))
      raw.contexts[0].sessions[0].run = run
      return raw
    }
    const summary = {
      status: "idle",
      revision: 0,
      epoch: 1,
      pendingRequests: 0,
    }
    const conversation = {
      kind: "conversation",
      program: "pi",
      sessionFile: "/state/c.jsonl",
      summary,
    }
    const sources = { "guide.md": "a".repeat(64) }
    const decodedSources = decodeStateDocument(withRun({ ...conversation, files: sources }))
    expect(decodedSources.contexts[0]?.sessions[0]?.run).toMatchObject({ files: sources })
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
        withRun({ kind: "conversation", program: "pi", summary }),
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
            updatedRevision: 0,
            draw: null,
            view: null,
            pendingVersion: null,
            conditions: [{ kind: "vibes-off", detail: "no" }],
            sessions: [],
          },
        ],
        archived: [],
        invocations: {},
        retainedInvocations: [],
      }),
    ).toThrow(/vibes-off/)
  })

  test("pendingVersion is required and carries only its fingerprint", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    delete raw.contexts[0].pendingVersion
    expect(() => decodeStateDocument(raw)).toThrow(/pendingVersion/)

    const extra = JSON.parse(JSON.stringify(populatedDocument()))
    extra.contexts[0].pendingVersion.extra = true
    expect(() => decodeStateDocument(extra)).toThrow(/extra/)
  })

  test("a context's defaults are optional, exact, and survive the round trip", () => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    raw.contexts[0].defaults = { model: { provider: "litellm", modelId: "gpt-5.6" } }
    const decoded = decodeStateDocument(raw)
    expect(decoded.contexts[0].defaults).toEqual({
      model: { provider: "litellm", modelId: "gpt-5.6" },
    })
    /* The wire carries them whole, as its own copy. */
    const projected = projectContext(decoded.contexts[0])
    expect(projected.defaults).toEqual(decoded.contexts[0].defaults)
    expect(projected.defaults).not.toBe(decoded.contexts[0].defaults)
    /* Absent means absent — never an empty object on the wire. */
    expect("defaults" in projectContext(decodeStateDocument(populatedDocument()).contexts[0])).toBe(false)

    const stray = JSON.parse(JSON.stringify(raw))
    stray.contexts[0].defaults.thinking = "high"
    expect(() => decodeStateDocument(stray)).toThrow(/thinking/)
    const partial = JSON.parse(JSON.stringify(raw))
    delete partial.contexts[0].defaults.model.modelId
    expect(() => decodeStateDocument(partial)).toThrow(/modelId/)
  })

  test("a non-integer revision is refused", () => {
    expect(() =>
      decodeStateDocument({ revision: 1.5, contexts: [], archived: [], invocations: {}, retainedInvocations: [] }),
    ).toThrow(/revision/)
  })

  test("a negative revision is refused", () => {
    expect(() =>
      decodeStateDocument({ revision: -1, contexts: [], archived: [], invocations: {}, retainedInvocations: [] }),
    ).toThrow(/revision/)
  })

  test("a stored invocation must be a result or an error, nothing else", () => {
    expect(() =>
      decodeStateDocument({
        revision: 0,
        contexts: [],
        archived: [],
        invocations: { "inv-1": { outcome: "pending" } },
        retainedInvocations: [],
      }),
    ).toThrow(/outcome/)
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
    raw.contexts[0].sessions[0].launch.env = JSON.parse(
      '{"toString":"one","constructor":"two","__proto__":"three"}',
    )

    const decoded = decodeStateDocument(raw)

    expect(Object.getPrototypeOf(decoded.invocations)).toBeNull()
    expect(Object.getPrototypeOf(decoded.contexts[0].sessions[0].launch.env)).toBeNull()
    expect(JSON.parse(JSON.stringify(decoded.invocations))).toEqual(
      raw.invocations,
    )
    expect(JSON.parse(JSON.stringify(decoded.contexts[0].sessions[0].launch.env))).toEqual(
      raw.contexts[0].sessions[0].launch.env,
    )
  })

  test("something that is not an object at all is refused speakably", () => {
    expect(() => decodeStateDocument("a string")).toThrow(/state document/)
  })
})

describe("the wire additions (ledger 18 a · 59 · 177 · 190; rulings 2)", () => {
  test("session clocks and parent, a context's icon and actions, the composer, mail's addressee and a failed action round-trip", () => {
    const document = populatedDocument()
    const workers = document.contexts[0]!
    const extended: StateDocument = {
      ...document,
      contexts: [
        {
          ...workers,
          icon: "users",
          actions: [{ name: "delegate", title: "New worker…", primary: true, takesInput: true }],
          sessions: [
            {
              ...workers.sessions[0]!,
              createdAt: "2026-09-03T10:00:00.000Z",
              lastActiveAt: "2026-09-03T11:00:00.000Z",
              mail: {
                revision: 1,
                bytes: 5,
                messages: [{ id: "m1", revision: 1, from: { kind: "agent", sessionId: "child" }, body: "hello", createdAt: "2026-09-03T10:30:00Z", to: { kind: "user" } }],
              },
            },
            { ...workers.sessions[0]!, id: "child", parentId: workers.sessions[0]!.id, createdAt: "2026-09-03T10:05:00.000Z" },
          ],
        },
      ],
      invocations: {
        ...document.invocations,
        "inv-3": { outcome: "error", message: "git timed out", failed: { verb: "actions.workers.delegate", input: { goal: "x" }, at: "2026-09-03T10:06:00.000Z", caller: "agent" } },
        "inv-4": { outcome: "error", message: '"alpha" is loaded on dev-box. Unload it there (Settings › Machines › Release) before loading it here.', code: "station-held-elsewhere" },
      },
      composer: { recents: [{ provider: "litellm", modelId: "kimi" }] },
    }
    expect(decodeStateDocument(JSON.parse(JSON.stringify(extended)))).toEqual(extended)
    const wire = projectContext(extended.contexts[0]!)
    expect(wire.icon).toBe("users")
    expect(wire.actions).toEqual([{ name: "delegate", title: "New worker…", primary: true, takesInput: true }])
    expect(wire.sessions[0]).toMatchObject({ createdAt: "2026-09-03T10:00:00.000Z", lastActiveAt: "2026-09-03T11:00:00.000Z" })
    expect(wire.sessions[1]?.parentId).toBe(workers.sessions[0]!.id)
    expect(projectSnapshot(extended).composer).toEqual({ recents: [{ provider: "litellm", modelId: "kimi" }] })
  })

  test("a session-owned context's owner rides the document and the wire, and refuses as anything but a string", () => {
    const document = populatedDocument()
    const workers = document.contexts[0]!
    const owned: StateDocument = {
      ...document,
      contexts: [workers, { ...workers, id: "wf-review", title: "Review", sessions: [], ownerSessionId: workers.sessions[0]!.id }],
    }
    expect(decodeStateDocument(JSON.parse(JSON.stringify(owned)))).toEqual(owned)
    expect(projectContext(owned.contexts[1]!).ownerSessionId).toBe(workers.sessions[0]!.id)
    expect(projectContext(workers)).not.toHaveProperty("ownerSessionId")
    expect(() =>
      decodeStateDocument(JSON.parse(JSON.stringify({ ...document, contexts: [{ ...workers, ownerSessionId: 7 }] }))),
    ).toThrow(/ownerSessionId must be a string/)
  })

  test("a clock that is not a date, an action without its title and a stranger's addressee refuse", () => {
    const document = populatedDocument()
    const withSession = (extra: object) =>
      JSON.parse(JSON.stringify({ ...document, contexts: [{ ...document.contexts[0]!, sessions: [{ ...document.contexts[0]!.sessions[0]!, ...extra }] }] }))
    expect(() => decodeStateDocument(withSession({ createdAt: "yesterday" }))).toThrow(/createdAt must be a date/)
    expect(() => decodeStateDocument(JSON.parse(JSON.stringify({ ...document, contexts: [{ ...document.contexts[0]!, actions: [{ name: "x", takesInput: false }] }] })))).toThrow(/title/)
    expect(() =>
      decodeStateDocument(
        withSession({ mail: { revision: 1, bytes: 1, messages: [{ id: "m", revision: 1, from: { kind: "user" }, body: "x", createdAt: "2026-09-03T10:00:00Z", to: { kind: "agent" } }] } }),
      ),
    ).toThrow(/to.kind must be "user"/)
  })
})


/* The desk a session was left on (DK-08). The decoder's whole relationship
   with it is a type and a length: reading a field of it here would be Tend
   core interpreting the shape of an authored surface, which is the seam
   D-01 exists to protect. */
test("a session's remembered desk restores as the bytes it was, and a desk bigger than a desk refuses", () => {
  const document = populatedDocument()
  const withDesk = (desk: unknown): unknown =>
    JSON.parse(
      JSON.stringify({
        ...document,
        contexts: [
          {
            ...document.contexts[0]!,
            sessions: [{ ...document.contexts[0]!.sessions[0]!, desk }],
          },
        ],
      }),
    )
  /* Not JSON, not a shape the daemon knows: it comes back byte for byte,
     and rides the wire the same way. */
  const bytes = 'not json { "opened": \u27e8desk\u27e9'
  const restored = decodeStateDocument(withDesk(bytes))
  expect(restored.contexts[0]?.sessions[0]?.desk).toBe(bytes)
  expect(projectSnapshot(restored).contexts[0]?.sessions[0]?.desk).toBe(bytes)

  /* A document written before desks existed restores unchanged. */
  expect(decodeStateDocument(JSON.parse(JSON.stringify(document))).contexts[0]?.sessions[0]).not.toHaveProperty("desk")

  expect(() => decodeStateDocument(withDesk({ opened: ["chat"] }))).toThrow(/desk must be a string/)
  expect(() => decodeStateDocument(withDesk("x".repeat(SESSION_DESK_MAX_BYTES + 1)))).toThrow(/at most 4096/)
  expect(() => decodeStateDocument(withDesk("x".repeat(SESSION_DESK_MAX_BYTES)))).not.toThrow()
})

test("explicit inbox projections restore privately and old documents need no projection field", () => {
  const old = populatedDocument()
  expect(decodeStateDocument(JSON.parse(JSON.stringify(old))).contexts[0]?.inboxItems).toBeUndefined()
  const document = populatedDocument()
  document.contexts[0]!.inboxItems = [{ id: "one", kind: "needs", title: "Question", what: "Choose", at: "2026-09-03T08:00:00Z" }]
  const restored = decodeStateDocument(JSON.parse(JSON.stringify(document)))
  expect(restored.contexts[0]?.inboxItems).toEqual(document.contexts[0]?.inboxItems)
  expect(projectSnapshot(restored).contexts[0]).not.toHaveProperty("inboxItems")
  expect(projectSnapshot(restored).inbox?.items[0]?.title).toBe("Question")
  const malformed = JSON.parse(JSON.stringify(document))
  malformed.contexts[0].inboxItems[0].at = "yesterday"
  expect(() => decodeStateDocument(malformed)).toThrow("must be a date")
})

/* Ledger 210 (#12) and 300 (3): the document's decoder is the hostile one —
   a tampered state file must not restore into a board that breaks its own
   invariants. Each of these decoded before: shape-valid and untrue. */
describe("decodeStateDocument invariants", () => {
  const withContext = (extra: Record<string, unknown>): unknown => {
    const raw = JSON.parse(JSON.stringify(populatedDocument()))
    Object.assign(raw.contexts[0], extra)
    return raw
  }

  test("a context naming two primary actions is refused", () => {
    expect(() =>
      decodeStateDocument(
        withContext({
          actions: [
            { name: "review", title: "Review", takesInput: false, primary: true },
            { name: "merge", title: "Merge", takesInput: false, primary: true },
          ],
        }),
      ),
    ).toThrow(/one primary action[\s\S]*"review"[\s\S]*"merge"/)
    expect(() =>
      decodeStateDocument(
        withContext({
          actions: [
            { name: "review", title: "Review", takesInput: false, primary: true },
            { name: "merge", title: "Merge", takesInput: false },
          ],
        }),
      ),
    ).not.toThrow()
  })

  test("a context wearing an icon the kit cannot draw is refused", () => {
    expect(() => decodeStateDocument(withContext({ icon: "banana" }))).toThrow(
      /icon must be one of the kit's icon names/,
    )
    expect(() => decodeStateDocument(withContext({ icon: "users" }))).not.toThrow()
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
    twiceOnBoard.contexts[0].sessions.push({
      ...twiceOnBoard.contexts[0].sessions[0],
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
      contextId: "pr-babysitters",
      session: JSON.parse(JSON.stringify(bothPlaces.contexts[0].sessions[0])),
    })
    expect(() => decodeStateDocument(bothPlaces)).toThrow(
      /the session "sess-a1" is recorded twice/,
    )
  })
})
/* CFG-04: the fixture is the document the daemon wrote before a row's
   attention was stored — read marks and kept bodies keyed by id, attention
   read off the kind at projection time (`needs` and `pr`). It migrates on
   the version ladder (0 → 1), and the migration is the row's own attention
   or the shipped default, never a workflow kind's meaning. The strict
   decoder alone refuses the unversioned file. */
describe("a document written before attention was stored (CFG-04)", () => {
  const legacy = async (): Promise<unknown> =>
    JSON.parse(await readFile(join(import.meta.dir, "fixtures", "inbox-before-attention.json"), "utf8"))
  const READ_AT = "2026-09-03T11:00:00.000Z"
  const restore = (raw: unknown): StateDocument =>
    restoreStateDocument(raw, { now: Date.parse(READ_AT), buildId: "test" }).document

  test("the strict decoder refuses the unversioned file for the facts it lacks", async () => {
    const raw = (await legacy()) as { invocations: Record<string, unknown> }
    /* The first fact the decoder meets: the failed launch's hand (PR-03,
       rung 1 → 2); with that lifted, the kept copies' attention (rung 0 → 1). */
    expect(() => decodeStateDocument(raw)).toThrow(/invocations\["inv-git"\].failed is missing "caller"/)
    const { "inv-git": _failed, ...invocations } = raw.invocations
    expect(() => decodeStateDocument({ ...raw, invocations })).toThrow(/inbox.kept\[".*"\] is missing "needsYou"/)
  })

  test("restores with every id, read mark and kept copy; legacy kept attention uses the needs-only default", async () => {
    const raw = (await legacy()) as {
      inbox: { seen: Record<string, string>; read: Record<string, string>; kept: Record<string, { kind: string }> }
    }
    const restored = restore(await legacy())
    expect(restored.inbox?.seen).toEqual(raw.inbox.seen)
    expect(restored.inbox?.read).toEqual(raw.inbox.read)
    expect(Object.keys(restored.inbox?.kept ?? {})).toEqual(Object.keys(raw.inbox.kept))
    /* The body is the body the old daemon kept, plus the fact it never
       wrote: a `needs` copy keeps attention; a legacy `pr` copy loses its
       formerly inferred attention under the needs-only migration default. */
    for (const [id, body] of Object.entries(raw.inbox.kept)) {
      expect(body).not.toHaveProperty("needsYou")
      expect(restored.inbox?.kept[id] as unknown).toEqual({ ...body, needsYou: body.kind === "needs" })
    }
    expect(restored.inbox?.kept["ctx:prs:3001"]?.needsYou).toBe(false)
    expect(restored.inbox?.kept["ctx:prs:3075"]?.needsYou).toBe(false)
    expect(restored.inbox?.kept["needs:s-ask:2"]?.needsYou).toBe(true)
    expect(restored.inbox?.kept["ctx:workers:scope-old"]?.needsYou).toBe(true)
    /* Migrated once: the document it writes back restores as itself. */
    expect(decodeStateDocument(JSON.parse(JSON.stringify(restored)))).toEqual(restored)
  })

  test("projects the same rows in the same order with the same read marks and unread count; only a pr row that declared no attention changes bucket", async () => {
    const inbox = projectSnapshot(restore(await legacy())).inbox!
    /* What the pre-migration daemon projected off this very document, as
       [id, read, needsYou, unresolved] — attention by kind then. */
    const before = [
      ["needs:s-ask:2", true, true, true],
      ["mail:m:2", false, false, false],
      ["failed:prs:lane:918dc560", false, false, false],
      ["ctx:prs:3090", false, true, true],
      ["ctx:prs:3075", true, true, true],
      ["ctx:prs:spike", false, false, false],
      ["ctx:prs:ask-merge", false, true, true],
      ["ctx:workers:scope-old", true, true, false],
      ["ctx:prs:3001", true, true, false],
    ] as const
    expect(inbox.items.map((item) => [item.id, item.read])).toEqual(before.map(([id, read]) => [id, read]))
    expect(inbox.unread).toBe(5)
    expect(inbox.items.map((item) => [item.id, item.read, item.needsYou, item.unresolved])).toEqual([
      ["needs:s-ask:2", true, true, true],
      ["mail:m:2", false, false, false],
      ["failed:prs:lane:918dc560", false, false, false],
      /* The two live pr rows declared nothing: they leave Needs you. */
      ["ctx:prs:3090", false, false, false],
      ["ctx:prs:3075", true, false, false],
      ["ctx:prs:spike", false, false, false],
      ["ctx:prs:ask-merge", false, true, true],
      /* Legacy kept copies remain settled; pr loses its inferred attention. */
      ["ctx:workers:scope-old", true, true, false],
      ["ctx:prs:3001", true, false, false],
    ])
    expect(inbox.items.find((item) => item.id === "needs:s-ask:2")?.at).toBe(READ_AT)
  })

  test("a kept copy naming its attention as anything but a boolean refuses", async () => {
    const raw = (await legacy()) as { inbox: { kept: Record<string, Record<string, unknown>> } }
    raw.inbox.kept["ctx:prs:3001"]!.needsYou = "yes"
    expect(() => restore(raw)).toThrow(/kept\["ctx:prs:3001"\].needsYou must be a boolean/)
  })
})
