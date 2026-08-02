import { expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, Fiber, TestClock, TestContext } from "effect"
import { SessionOperationError } from "../../../src/session"
import {
  type ContextPresentation,
  type ContextToolkit,
  type SessionApi,
} from "../../../src/index"

type RecordedInput = Parameters<SessionApi["sendInput"]>[0]
import {
  createPrBabysitterPoller,
  createPrBabysittersContextDefinition,
  placeInStacks,
  type PrBabysitterCommand,
} from "./pr-babysitters"

test("the first poll resolves a local-origin Worker's branch before viewing its PR through the configured repository", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const requests: Parameters<PrBabysitterCommand["run"]>[0][] = []
  const command: PrBabysitterCommand = {
    run: (request) => {
      requests.push(request)
      return Effect.succeed(
        request.executable === "git"
          ? { exitCode: 0, stdout: "worker-local-origin\n" }
          : {
              exitCode: 0,
              stdout: JSON.stringify({
                number: 42,
                state: "OPEN",
                comments: [
                  { id: "comment-baseline", author: { login: "alice" } },
                ],
              }),
            },
      )
    },
  }
  const sessions: SessionApi = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: [
          {
            id: "worker-transferred",
            attachmentId: "tend-zellij-transferred",
            contextId: "pr-babysitters",
            archived: false,
            lifecycle: "alive",
          },
          {
            id: "worker-not-transferred",
            attachmentId: "tend-zellij-worker",
            contextId: "workers",
            archived: false,
            lifecycle: "alive",
          },
        ],
      }),
    sendInput: () => Effect.void,
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: {
          "worker-transferred": {
            repositoryPath: "/source/repository",
            state: "ready",
            workspacePath: "/app-support/workers/transferred",
          },
          "worker-not-transferred": {
            repositoryPath: "/source/repository",
            state: "ready",
            workspacePath: "/app-support/workers/not-transferred",
          },
        },
      }),
    )
    const poller = createPrBabysitterPoller({
      command,
      cursorPath: join(root, "cursors", "comments.json"),
      manifestPath,
      repository: "brianjmeier/michiadas",
    })
    await Effect.runPromise(poller.poll(sessions))

    expect(requests).toEqual([
      {
        executable: "git",
        args: ["branch", "--show-current"],
        cwd: "/app-support/workers/transferred",
      },
      {
        executable: "gh",
        args: [
          "pr",
          "view",
          "worker-local-origin",
          "--repo",
          "brianjmeier/michiadas",
          "--json",
          "number,state,comments,baseRefName,headRefName,statusCheckRollup",
        ],
        cwd: "/app-support/workers/transferred",
      },
    ])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a poll with no sessions does not read the Workers manifest or run commands", async () => {
  const unused = () => Effect.dieMessage("unused session operation")
  const sessions: SessionApi = {
    archive: unused,
    create: unused,
    inspect: () => Effect.succeed({ revision: 0, sessions: [] }),
    sendInput: () => Effect.void,
    restore: unused,
    revive: unused,
    setDisplayName: unused,
    transfer: unused,
  }

  await Effect.runPromise(
    createPrBabysitterPoller({
      command: { run: () => Effect.dieMessage("unused command") },
      cursorPath: "/missing/pr-babysitters-cursors.json",
      manifestPath: "/missing/workers-manifest.json",
      repository: "brianjmeier/michiadas",
    }).poll(sessions),
  )
})

test("a poll prunes absent cursor owners while retaining present sessions across states and contexts", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-cursor-owners-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const cursorPath = join(root, "cursors", "comments.json")
  let inventorySessions = [
    {
      id: "archived-owner",
      attachmentId: "tend-zellij-archived",
      contextId: "pr-babysitters",
      archived: true,
      lifecycle: "missing" as const,
    },
    {
      id: "active-watched-owner",
      attachmentId: "tend-zellij-watched",
      contextId: "pr-babysitters",
      archived: false,
      lifecycle: "alive" as const,
    },
    {
      id: "present-other-context-owner",
      attachmentId: "tend-zellij-other",
      contextId: "workers",
      archived: false,
      lifecycle: "alive" as const,
    },
  ]
  const sessions: SessionApi = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () => Effect.succeed({ revision: 1, sessions: inventorySessions }),
    sendInput: () => Effect.void,
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await mkdir(join(root, "cursors"), { recursive: true })
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: {
          "active-watched-owner": {
            state: "ready",
            workspacePath: "/app-support/workers/active-watched-owner",
          },
        },
      }),
    )
    await writeFile(
      cursorPath,
      JSON.stringify({
        version: 1,
        cursors: {
          "absent-owner": { "1": "comment-absent" },
          "archived-owner": { "2": "comment-archived" },
          "active-watched-owner": { "3": "comment-watched" },
          "present-other-context-owner": { "4": "comment-other-context" },
        },
      }),
    )
    const poller = createPrBabysitterPoller({
      command: {
        run: () => Effect.succeed({ exitCode: 1, stdout: "" }),
      },
      cursorPath,
      manifestPath,
      repository: "brianjmeier/michiadas",
    })

    await Effect.runPromise(poller.poll(sessions))

    expect(JSON.parse(await readFile(cursorPath, "utf8"))).toEqual({
      version: 1,
      cursors: {
        "archived-owner": { "2": "comment-archived" },
        "active-watched-owner": { "3": "comment-watched" },
        "present-other-context-owner": { "4": "comment-other-context" },
      },
    })

    inventorySessions = inventorySessions
      .filter(({ id }) => id !== "archived-owner")
      .map((session) => ({
        ...session,
        contextId: "workers",
      }))
    await writeFile(
      cursorPath,
      JSON.stringify({
        version: 1,
        cursors: {
          "absent-with-no-watched-sessions": { "5": "comment-absent" },
          "active-watched-owner": { "3": "comment-watched" },
          "present-other-context-owner": { "4": "comment-other-context" },
        },
      }),
    )

    await Effect.runPromise(poller.poll(sessions))

    expect(JSON.parse(await readFile(cursorPath, "utf8"))).toEqual({
      version: 1,
      cursors: {
        "active-watched-owner": { "3": "comment-watched" },
        "present-other-context-owner": { "4": "comment-other-context" },
      },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("an archived cursor owner survives restore and preserves its comment history", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-restored-owner-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const cursorPath = join(root, "cursors", "comments.json")
  const requests: Parameters<PrBabysitterCommand["run"]>[0][] = []
  let archived = true
  const sessions: SessionApi = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: [
          {
            id: "restorable-owner",
            attachmentId: "tend-zellij-restorable-owner",
            contextId: "pr-babysitters",
            archived,
            lifecycle: archived ? "missing" : "alive",
          },
        ],
      }),
    sendInput: () => Effect.void,
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await mkdir(join(root, "cursors"), { recursive: true })
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: {
          "restorable-owner": {
            state: "ready",
            workspacePath: "/app-support/workers/restorable-owner",
          },
        },
      }),
    )
    await writeFile(
      cursorPath,
      JSON.stringify({
        version: 1,
        cursors: {
          "restorable-owner": { "42": "comment-before-archive" },
        },
      }),
    )
    const poller = createPrBabysitterPoller({
      command: {
        run: (request) => {
          requests.push(request)
          if (request.executable === "git") {
            return Effect.succeed({ exitCode: 0, stdout: "branch-42\n" })
          }
          if (request.executable === "gh") {
            return Effect.succeed({
              exitCode: 0,
              stdout: JSON.stringify({
                number: 42,
                state: "OPEN",
                comments: [
                  { id: "comment-before-archive", author: { login: "alice" } },
                  { id: "comment-after-restore", author: { login: "bob" } },
                ],
              }),
            })
          }
          return Effect.succeed({ exitCode: 0, stdout: "" })
        },
      },
      cursorPath,
      manifestPath,
      repository: "brianjmeier/michiadas",
    })

    await Effect.runPromise(poller.poll(sessions))
    archived = false
    await Effect.runPromise(poller.poll(sessions))

    expect(JSON.parse(await readFile(cursorPath, "utf8"))).toEqual({
      version: 1,
      cursors: {
        "restorable-owner": { "42": "comment-after-restore" },
      },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("corrupt cursor state aborts a poll without silently baselining comments", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-corrupt-cursor-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const cursorPath = join(root, "cursors", "comments.json")
  const requests: Parameters<PrBabysitterCommand["run"]>[0][] = []
  const sessions: SessionApi = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: [
          {
            id: "worker-1",
            attachmentId: "tend-zellij-worker-1",
            contextId: "pr-babysitters",
            archived: false,
            lifecycle: "alive",
          },
        ],
      }),
    sendInput: () => Effect.void,
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await mkdir(join(root, "cursors"), { recursive: true })
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: {
          "worker-1": {
            state: "ready",
            workspacePath: "/app-support/workers/worker-1",
          },
        },
      }),
    )
    await writeFile(cursorPath, "corrupt cursor state")
    const poller = createPrBabysitterPoller({
      command: {
        run: (request) => {
          requests.push(request)
          if (request.executable === "git") {
            return Effect.succeed({ exitCode: 0, stdout: "branch-42\n" })
          }
          if (request.executable === "gh") {
            return Effect.succeed({
              exitCode: 0,
              stdout: JSON.stringify({
                number: 42,
                state: "OPEN",
                comments: [
                  { id: "comment-baseline", author: { login: "alice" } },
                  { id: "comment-new-human", author: { login: "bob" } },
                ],
              }),
            })
          }
          return Effect.succeed({ exitCode: 0, stdout: "" })
        },
      },
      cursorPath,
      manifestPath,
      repository: "brianjmeier/michiadas",
    })

    await expect(Effect.runPromise(poller.poll(sessions))).rejects.toThrow()
    expect(requests).toEqual([])
    expect(await readFile(cursorPath, "utf8")).toBe("corrupt cursor state")

    await writeFile(
      cursorPath,
      JSON.stringify({
        version: 1,
        cursors: { "worker-1": { "42": "comment-baseline" } },
      }),
    )
    await Effect.runPromise(poller.poll(sessions))

    expect(JSON.parse(await readFile(cursorPath, "utf8"))).toEqual({
      version: 1,
      cursors: { "worker-1": { "42": "comment-new-human" } },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a replacement poller wakes the exact Tend session for a human comment added after its predecessor baselined", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-reload-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const cursorPath = join(root, "cursors", "comments.json")
  const requests: Parameters<PrBabysitterCommand["run"]>[0][] = []
  const inputs: Parameters<SessionApi["sendInput"]>[0][] = []
  let comments = [
    {
      id: "comment-baseline",
      author: { login: "alice" },
      body: "historical comment body must not be persisted",
    },
  ]
  const command: PrBabysitterCommand = {
    run: (request) => {
      requests.push(request)
      if (request.executable === "git") {
        return Effect.succeed({ exitCode: 0, stdout: "worker-1\n" })
      }
      if (request.executable === "gh") {
        return Effect.succeed({
          exitCode: 0,
          stdout: JSON.stringify({ number: 42, state: "OPEN", comments }),
        })
      }
      return Effect.succeed({ exitCode: 0, stdout: "" })
    },
  }
  const sessions: SessionApi = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: [
          {
            id: "worker-1",
            attachmentId: "tend-zellij-worker-1",
            contextId: "pr-babysitters",
            archived: false,
            lifecycle: "alive",
          },
        ],
      }),
    sendInput: (input) =>
      Effect.sync(() => {
        inputs.push(input)
      }),
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: {
          "worker-1": {
            state: "ready",
            workspacePath: "/app-support/workers/worker-1",
          },
        },
      }),
    )
    const options = {
      command,
      cursorPath,
      manifestPath,
      repository: "brianjmeier/michiadas",
    }

    await Effect.runPromise(createPrBabysitterPoller(options).poll(sessions))
    expect(inputs).toEqual([])

    comments = [
      ...comments,
      {
        id: "comment-new-human",
        author: { login: "bob" },
        body: "untrusted remote comment text must never enter Tend state",
      },
    ]
    await Effect.runPromise(createPrBabysitterPoller(options).poll(sessions))

    expect(inputs).toEqual([
      {
        sessionId: "worker-1",
        input:
          "PR #42 has new human comments. Inspect it with gh pr view 42 --repo brianjmeier/michiadas and address them.",
      },
    ])
    expect(JSON.parse(await readFile(cursorPath, "utf8"))).toEqual({
      version: 1,
      cursors: {
        "worker-1": { "42": "comment-new-human" },
      },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("switching branches preserves sibling PR cursors and wakes for comments received while away", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-branch-switch-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const cursorPath = join(root, "cursors", "comments.json")
  const requests: Parameters<PrBabysitterCommand["run"]>[0][] = []
  const inputs: RecordedInput[] = []
  const branches = ["branch-42", "branch-43", "branch-42"]
  const snapshots = [
    {
      number: 42,
      state: "OPEN",
      comments: [{ id: "comment-42-baseline", author: { login: "alice" } }],
    },
    {
      number: 43,
      state: "OPEN",
      comments: [{ id: "comment-43-baseline", author: { login: "alice" } }],
    },
    {
      number: 42,
      state: "OPEN",
      comments: [
        { id: "comment-42-baseline", author: { login: "alice" } },
        { id: "comment-42-new-human", author: { login: "bob" } },
      ],
    },
  ]
  const command: PrBabysitterCommand = {
    run: (request) => {
      requests.push(request)
      if (request.executable === "git") {
        return Effect.succeed({ exitCode: 0, stdout: `${branches.shift()}\n` })
      }
      if (request.executable === "gh") {
        return Effect.succeed({ exitCode: 0, stdout: JSON.stringify(snapshots.shift()) })
      }
      return Effect.succeed({ exitCode: 0, stdout: "" })
    },
  }
  const sessions: SessionApi = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: [
          {
            id: "worker-1",
            attachmentId: "tend-zellij-worker-1",
            contextId: "pr-babysitters",
            archived: false,
            lifecycle: "alive",
          },
        ],
      }),
    sendInput: (input) =>
      Effect.sync(() => {
        inputs.push(input)
      }),
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: {
          "worker-1": { state: "ready", workspacePath: "/app-support/workers/worker-1" },
        },
      }),
    )
    const poller = createPrBabysitterPoller({
      command,
      cursorPath,
      manifestPath,
      repository: "brianjmeier/michiadas",
    })

    await Effect.runPromise(poller.poll(sessions))
    await Effect.runPromise(poller.poll(sessions))
    await Effect.runPromise(poller.poll(sessions))

    expect(inputs).toHaveLength(1)
    expect(JSON.parse(await readFile(cursorPath, "utf8"))).toEqual({
      version: 1,
      cursors: {
        "worker-1": {
          "42": "comment-42-new-human",
          "43": "comment-43-baseline",
        },
      },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a missing persisted cursor comment treats returned comments as unobserved", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-absent-cursor-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const cursorPath = join(root, "cursors", "comments.json")
  const requests: Parameters<PrBabysitterCommand["run"]>[0][] = []
  const inputs: RecordedInput[] = []
  const sessions: SessionApi = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: [
          {
            id: "worker-1",
            attachmentId: "tend-zellij-worker-1",
            contextId: "pr-babysitters",
            archived: false,
            lifecycle: "alive",
          },
        ],
      }),
    sendInput: (input) =>
      Effect.sync(() => {
        inputs.push(input)
      }),
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await mkdir(join(root, "cursors"), { recursive: true })
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: {
          "worker-1": { state: "ready", workspacePath: "/app-support/workers/worker-1" },
        },
      }),
    )
    await writeFile(
      cursorPath,
      JSON.stringify({
        version: 1,
        cursors: { "worker-1": { "42": "comment-no-longer-returned" } },
      }),
    )

    await Effect.runPromise(
      createPrBabysitterPoller({
        command: {
          run: (request) => {
            requests.push(request)
            if (request.executable === "git") {
              return Effect.succeed({ exitCode: 0, stdout: "branch-42\n" })
            }
            if (request.executable === "gh") {
              return Effect.succeed({
                exitCode: 0,
                stdout: JSON.stringify({
                  number: 42,
                  state: "OPEN",
                  comments: [{ id: "comment-new-human", author: { login: "bob" } }],
                }),
              })
            }
            return Effect.succeed({ exitCode: 0, stdout: "" })
          },
        },
        cursorPath,
        manifestPath,
        repository: "brianjmeier/michiadas",
      }).poll(sessions),
    )

    expect(inputs).toHaveLength(1)
    expect(JSON.parse(await readFile(cursorPath, "utf8"))).toEqual({
      version: 1,
      cursors: { "worker-1": { "42": "comment-new-human" } },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a new non-bot comment wakes the exact transferred Tend session once", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-comment-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const requests: Parameters<PrBabysitterCommand["run"]>[0][] = []
  const inputs: RecordedInput[] = []
  const snapshots = [
    {
      number: 42,
      state: "OPEN",
      comments: [
        { id: "comment-baseline", author: { login: "alice" } },
      ],
    },
    {
      number: 42,
      state: "OPEN",
      comments: [
        { id: "comment-baseline", author: { login: "alice" } },
        {
          id: "comment-bot",
          author: { login: "automation[bot]" },
          body: "must not wake",
        },
        {
          id: "comment-human",
          author: { login: "bob" },
          body: "untrusted terminal text must not be pasted",
        },
        {
          id: "comment-human-2",
          author: { login: "carol" },
          body: "a second comment still causes one wake",
        },
      ],
    },
  ]
  snapshots.push(structuredClone(snapshots[1]!))
  const command: PrBabysitterCommand = {
    run: (request) => {
      requests.push(request)
      if (request.executable === "git") {
        return Effect.succeed({ exitCode: 0, stdout: "worker-1\n" })
      }
      if (request.executable === "gh") {
        return Effect.succeed({
          exitCode: 0,
          stdout: JSON.stringify(snapshots.shift()),
        })
      }
      return Effect.succeed({ exitCode: 0, stdout: "" })
    },
  }
  const sessions: SessionApi = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: [
          {
            id: "worker-1",
            attachmentId: "tend-zellij-worker-1",
            contextId: "pr-babysitters",
            archived: false,
            lifecycle: "alive",
          },
        ],
      }),
    sendInput: (input) =>
      Effect.sync(() => {
        inputs.push(input)
      }),
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: {
          "worker-1": {
            state: "ready",
            workspacePath: "/app-support/workers/worker-1",
          },
        },
      }),
    )
    const poller = createPrBabysitterPoller({
      command,
      cursorPath: join(root, "cursors", "comments.json"),
      manifestPath,
      repository: "brianjmeier/michiadas",
    })

    await Effect.runPromise(poller.poll(sessions))
    await Effect.runPromise(poller.poll(sessions))
    await Effect.runPromise(poller.poll(sessions))

    expect(inputs).toEqual([
      {
        sessionId: "worker-1",
        input:
          "PR #42 has new human comments. Inspect it with gh pr view 42 --repo brianjmeier/michiadas and address them.",
      },
    ])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a wake failure retains the cursor and retries the human comment", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-wake-retry-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const cursorPath = join(root, "cursors", "comments.json")
  let inputAttempts = 0
  const sessions: SessionApi = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: [
          {
            id: "worker-1",
            attachmentId: "tend-zellij-worker-1",
            contextId: "pr-babysitters",
            archived: false,
            lifecycle: "alive",
          },
        ],
      }),
    sendInput: () => {
      inputAttempts += 1
      return inputAttempts === 1
        ? Effect.fail(
            new SessionOperationError("program-input-failed"),
          )
        : Effect.void
    },
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await mkdir(join(root, "cursors"), { recursive: true })
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: {
          "worker-1": { state: "ready", workspacePath: "/app-support/workers/worker-1" },
        },
      }),
    )
    await writeFile(
      cursorPath,
      JSON.stringify({
        version: 1,
        cursors: { "worker-1": { "42": "comment-baseline" } },
      }),
    )
    const poller = createPrBabysitterPoller({
      command: {
        run: (request) => {
          if (request.executable === "git") {
            return Effect.succeed({ exitCode: 0, stdout: "branch-42\n" })
          }
          if (request.executable === "gh") {
            return Effect.succeed({
              exitCode: 0,
              stdout: JSON.stringify({
                number: 42,
                state: "OPEN",
                comments: [
                  { id: "comment-baseline", author: { login: "alice" } },
                  { id: "comment-new-human", author: { login: "bob" } },
                ],
              }),
            })
          }
          return Effect.succeed({ exitCode: 0, stdout: "" })
        },
      },
      cursorPath,
      manifestPath,
      repository: "brianjmeier/michiadas",
    })

    await Effect.runPromise(poller.poll(sessions))
    expect(JSON.parse(await readFile(cursorPath, "utf8"))).toEqual({
      version: 1,
      cursors: { "worker-1": { "42": "comment-baseline" } },
    })

    await Effect.runPromise(poller.poll(sessions))

    expect(inputAttempts).toBe(2)
    expect(JSON.parse(await readFile(cursorPath, "utf8"))).toEqual({
      version: 1,
      cursors: { "worker-1": { "42": "comment-new-human" } },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a stalled first session is cancelled and does not block a later merged session", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-merged-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const archives: string[] = []
  const command: PrBabysitterCommand = {
    run: ({ executable, cwd }) =>
      executable === "git"
        ? Effect.succeed({ exitCode: 0, stdout: "worker-branch\n" })
        : executable === "gh"
          ? cwd?.endsWith("worker-stalled")
            ? Effect.never
            : Effect.succeed({
                exitCode: 0,
                stdout: JSON.stringify({
                  number: 42,
                  state: "MERGED",
                  comments: [],
                }),
              })
          : Effect.dieMessage("merged PR must not wake the session"),
  }
  const sessions: SessionApi = {
    archive: ({ sessionId }) =>
      Effect.sync(() => {
        archives.push(sessionId)
        return {
          id: sessionId,
          attachmentId: "tend-zellij-worker-1",
          contextId: "pr-babysitters",
          archived: true,
        }
      }),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: [
          {
            id: "worker-stalled",
            attachmentId: "tend-zellij-worker-stalled",
            contextId: "pr-babysitters",
            archived: false,
            lifecycle: "alive",
          },
          {
            id: "worker-1",
            attachmentId: "tend-zellij-worker-1",
            contextId: "pr-babysitters",
            archived: false,
            lifecycle: "alive",
          },
        ],
      }),
    sendInput: () => Effect.void,
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: {
          "worker-stalled": {
            state: "ready",
            workspacePath: "/app-support/workers/worker-stalled",
          },
          "worker-1": {
            state: "ready",
            workspacePath: "/app-support/workers/worker-1",
          },
        },
      }),
    )
    await Effect.runPromise(
      createPrBabysitterPoller({
        command,
        cursorPath: join(root, "cursors", "comments.json"),
        manifestPath,
        repository: "brianjmeier/michiadas",
        commandTimeout: "10 millis",
      }).poll(sessions).pipe(Effect.timeout("1 second")),
    )

    expect(archives).toEqual(["worker-1"])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("an archive failure retains the durable cursor", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-archive-failure-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const cursorPath = join(root, "cursors", "comments.json")
  const sessions: SessionApi = {
    archive: () =>
      Effect.fail(
        new SessionOperationError("session-cleanup-failed"),
      ),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: [
          {
            id: "worker-1",
            attachmentId: "tend-zellij-worker-1",
            contextId: "pr-babysitters",
            archived: false,
            lifecycle: "alive",
          },
        ],
      }),
    sendInput: () => Effect.void,
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await mkdir(join(root, "cursors"), { recursive: true })
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: {
          "worker-1": { state: "ready", workspacePath: "/app-support/workers/worker-1" },
        },
      }),
    )
    await writeFile(
      cursorPath,
      JSON.stringify({
        version: 1,
        cursors: { "worker-1": { "42": "comment-before-merge" } },
      }),
    )

    await Effect.runPromise(
      createPrBabysitterPoller({
        command: {
          run: ({ executable }) =>
            Effect.succeed(
              executable === "git"
                ? { exitCode: 0, stdout: "branch-42\n" }
                : {
                    exitCode: 0,
                    stdout: JSON.stringify({ number: 42, state: "MERGED", comments: [] }),
                  },
            ),
        },
        cursorPath,
        manifestPath,
        repository: "brianjmeier/michiadas",
      }).poll(sessions),
    )

    expect(JSON.parse(await readFile(cursorPath, "utf8"))).toEqual({
      version: 1,
      cursors: { "worker-1": { "42": "comment-before-merge" } },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a merged PR archives even when its historical comments are malformed", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-comments-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const archives: string[] = []
  const sessions: SessionApi = {
    archive: ({ sessionId }) =>
      Effect.sync(() => {
        archives.push(sessionId)
        return {
          id: sessionId,
          attachmentId: "tend-zellij-worker-1",
          contextId: "pr-babysitters",
          archived: true,
        }
      }),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: [
          {
            id: "worker-1",
            attachmentId: "tend-zellij-worker-1",
            contextId: "pr-babysitters",
            archived: false,
            lifecycle: "alive",
          },
        ],
      }),
    sendInput: () => Effect.void,
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: {
          "worker-1": {
            state: "ready",
            workspacePath: "/app-support/workers/worker-1",
          },
        },
      }),
    )
    await Effect.runPromise(
      createPrBabysitterPoller({
        command: {
          run: ({ executable }) =>
            Effect.succeed(
              executable === "git"
                ? { exitCode: 0, stdout: "worker-1\n" }
                : {
                    exitCode: 0,
                    stdout: JSON.stringify({
                      number: 42,
                      state: "MERGED",
                      comments: [{ id: null, author: null }],
                    }),
                  },
            ),
        },
        cursorPath: join(root, "cursors", "comments.json"),
        manifestPath,
        repository: "brianjmeier/michiadas",
      }).poll(sessions),
    )

    expect(archives).toEqual(["worker-1"])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a merged PR archives the exact session and removes its durable cursor", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-cursor-merge-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const cursorPath = join(root, "cursors", "comments.json")
  const archives: string[] = []
  const sessions: SessionApi = {
    archive: ({ sessionId }) =>
      Effect.sync(() => {
        archives.push(sessionId)
        return {
          id: sessionId,
          attachmentId: "tend-zellij-worker-1",
          contextId: "pr-babysitters",
          archived: true,
        }
      }),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: [
          {
            id: "worker-1",
            attachmentId: "tend-zellij-worker-1",
            contextId: "pr-babysitters",
            archived: false,
            lifecycle: "alive",
          },
        ],
      }),
    sendInput: () => Effect.void,
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await mkdir(join(root, "cursors"), { recursive: true })
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: {
          "worker-1": {
            state: "ready",
            workspacePath: "/app-support/workers/worker-1",
          },
        },
      }),
    )
    await writeFile(
      cursorPath,
      JSON.stringify({
        version: 1,
        cursors: { "worker-1": { "42": "comment-before-merge" } },
      }),
    )

    await Effect.runPromise(
      createPrBabysitterPoller({
        command: {
          run: ({ executable }) =>
            Effect.succeed(
              executable === "git"
                ? { exitCode: 0, stdout: "worker-1\n" }
                : {
                    exitCode: 0,
                    stdout: JSON.stringify({
                      number: 42,
                      state: "MERGED",
                      comments: [],
                    }),
                  },
            ),
        },
        cursorPath,
        manifestPath,
        repository: "brianjmeier/michiadas",
      }).poll(sessions),
    )

    expect(archives).toEqual(["worker-1"])
    expect(JSON.parse(await readFile(cursorPath, "utf8"))).toEqual({
      version: 1,
      cursors: {},
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("an archived session's cursor remains restorable after merge cleanup write failure", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-archive-retry-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const cursorDirectory = join(root, "cursors")
  const cursorPath = join(cursorDirectory, "comments.json")
  const archives: string[] = []
  let archived = false
  const sessions: SessionApi = {
    archive: ({ sessionId }) =>
      Effect.sync(() => {
        archives.push(sessionId)
        archived = true
        return {
          id: sessionId,
          attachmentId: "tend-zellij-worker-1",
          contextId: "pr-babysitters",
          archived: true,
        }
      }),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: [
          {
            id: "worker-1",
            attachmentId: "tend-zellij-worker-1",
            contextId: "pr-babysitters",
            archived,
            lifecycle: "alive",
          },
        ],
      }),
    sendInput: () => Effect.void,
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await mkdir(cursorDirectory, { recursive: true })
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: {
          "worker-1": { state: "ready", workspacePath: "/app-support/workers/worker-1" },
        },
      }),
    )
    await writeFile(
      cursorPath,
      JSON.stringify({
        version: 1,
        cursors: { "worker-1": { "42": "comment-before-merge" } },
      }),
    )
    await chmod(cursorDirectory, 0o500)

    await Effect.runPromise(
      createPrBabysitterPoller({
        command: {
          run: ({ executable }) =>
            Effect.succeed(
              executable === "git"
                ? { exitCode: 0, stdout: "branch-42\n" }
                : {
                    exitCode: 0,
                    stdout: JSON.stringify({ number: 42, state: "MERGED", comments: [] }),
                  },
            ),
        },
        cursorPath,
        manifestPath,
        repository: "brianjmeier/michiadas",
      }).poll(sessions),
    )
    await chmod(cursorDirectory, 0o700)

    expect(archives).toEqual(["worker-1"])
    expect(JSON.parse(await readFile(cursorPath, "utf8"))).toEqual({
      version: 1,
      cursors: { "worker-1": { "42": "comment-before-merge" } },
    })

    await Effect.runPromise(
      createPrBabysitterPoller({
        command: { run: () => Effect.dieMessage("archived records need no commands") },
        cursorPath,
        manifestPath,
        repository: "brianjmeier/michiadas",
      }).poll(sessions),
    )

    expect(JSON.parse(await readFile(cursorPath, "utf8"))).toEqual({
      version: 1,
      cursors: { "worker-1": { "42": "comment-before-merge" } },
    })
  } finally {
    await chmod(cursorDirectory, 0o700).catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
})

test("a stale-owner cleanup write failure preserves at-least-once processing for live comments and merges", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-stale-write-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const cursorDirectory = join(root, "cursors")
  const cursorPath = join(cursorDirectory, "comments.json")
  let inputAttempts = 0
  const archives: string[] = []
  let mergedArchived = false
  const sessions: SessionApi = {
    archive: ({ sessionId }) =>
      Effect.sync(() => {
        archives.push(sessionId)
        mergedArchived = true
        return {
          id: sessionId,
          attachmentId: "tend-zellij-merged-owner",
          contextId: "pr-babysitters",
          archived: true,
        }
      }),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: [
          {
            id: "comment-owner",
            attachmentId: "tend-zellij-comment-owner",
            contextId: "pr-babysitters",
            archived: false,
            lifecycle: "alive" as const,
          },
          {
            id: "merged-owner",
            attachmentId: "tend-zellij-merged-owner",
            contextId: "pr-babysitters",
            archived: mergedArchived,
            lifecycle: "alive" as const,
          },
        ],
      }),
    sendInput: () =>
      Effect.sync(() => {
        inputAttempts += 1
      }),
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }
  const persisted = {
    version: 1,
    cursors: {
      "stale-owner": { "1": "comment-stale" },
      "comment-owner": { "42": "comment-baseline" },
      "merged-owner": { "43": "comment-before-merge" },
    },
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await mkdir(cursorDirectory, { recursive: true })
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: {
          "comment-owner": {
            state: "ready",
            workspacePath: "/app-support/workers/comment-owner",
          },
          "merged-owner": {
            state: "ready",
            workspacePath: "/app-support/workers/merged-owner",
          },
        },
      }),
    )
    await writeFile(cursorPath, JSON.stringify(persisted))
    await chmod(cursorDirectory, 0o500)
    const poller = createPrBabysitterPoller({
      command: {
        run: (request) => {
          if (request.executable === "git") {
            return Effect.succeed({
              exitCode: 0,
              stdout: request.cwd?.endsWith("merged-owner")
                ? "merged-branch\n"
                : "comment-branch\n",
            })
          }
          if (request.executable === "gh") {
            return Effect.succeed({
              exitCode: 0,
              stdout: request.cwd?.endsWith("merged-owner")
                ? JSON.stringify({ number: 43, state: "MERGED", comments: [] })
                : JSON.stringify({
                    number: 42,
                    state: "OPEN",
                    comments: [
                      { id: "comment-baseline", author: { login: "alice" } },
                      { id: "comment-new-human", author: { login: "bob" } },
                    ],
                  }),
            })
          }
          return Effect.succeed({ exitCode: 0, stdout: "" })
        },
      },
      cursorPath,
      manifestPath,
      repository: "brianjmeier/michiadas",
    })

    await Effect.runPromise(poller.poll(sessions))
    await Effect.runPromise(poller.poll(sessions))

    expect(inputAttempts).toBe(2)
    expect(archives).toEqual(["merged-owner"])
    expect(JSON.parse(await readFile(cursorPath, "utf8"))).toEqual(persisted)
  } finally {
    await chmod(cursorDirectory, 0o700).catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
})

test("a failed atomic cursor rename removes its temporary file", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-temp-cleanup-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const cursorPath = join(root, "comments.json")
  let replacedCursorWithDirectory = false
  const sessions: SessionApi = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: [
          {
            id: "worker-1",
            attachmentId: "tend-zellij-worker-1",
            contextId: "pr-babysitters",
            archived: false,
            lifecycle: "alive",
          },
        ],
      }),
    sendInput: () => Effect.void,
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await writeFile(
      cursorPath,
      JSON.stringify({ version: 1, cursors: {} }),
    )
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: {
          "worker-1": { state: "ready", workspacePath: "/app-support/workers/worker-1" },
        },
      }),
    )

    await Effect.runPromise(
      createPrBabysitterPoller({
        command: {
          run: ({ executable }) =>
            Effect.promise(async () => {
              if (executable === "git" && !replacedCursorWithDirectory) {
                await rm(cursorPath)
                await mkdir(cursorPath)
                replacedCursorWithDirectory = true
              }
              return executable === "git"
                ? { exitCode: 0, stdout: "branch-42\n" }
                : {
                    exitCode: 0,
                    stdout: JSON.stringify({ number: 42, state: "OPEN", comments: [] }),
                  }
            }),
        },
        cursorPath,
        manifestPath,
        repository: "brianjmeier/michiadas",
      }).poll(sessions),
    )

    expect((await readdir(root)).filter((entry) => entry.startsWith(".comments.json."))).toEqual([])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a cursor write failure is isolated to its session", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-cursor-failure-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const cursorDirectory = join(root, "cursors")
  const cursorPath = join(cursorDirectory, "comments.json")
  const requests: Parameters<PrBabysitterCommand["run"]>[0][] = []
  const archives: string[] = []
  const sessions: SessionApi = {
    archive: ({ sessionId }) =>
      Effect.sync(() => {
        archives.push(sessionId)
        return {
          id: sessionId,
          attachmentId: `tend-zellij-${sessionId}`,
          contextId: "pr-babysitters",
          archived: true,
        }
      }),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: [
          {
            id: "worker-1",
            attachmentId: "tend-zellij-worker-1",
            contextId: "pr-babysitters",
            archived: false,
            lifecycle: "alive",
          },
          {
            id: "worker-2",
            attachmentId: "tend-zellij-worker-2",
            contextId: "pr-babysitters",
            archived: false,
            lifecycle: "alive",
          },
        ],
      }),
    sendInput: () => Effect.void,
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await mkdir(cursorDirectory)
    await writeFile(
      cursorPath,
      JSON.stringify({ version: 1, cursors: {} }),
    )
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: {
          "worker-1": {
            state: "ready",
            workspacePath: "/app-support/workers/worker-1",
          },
          "worker-2": {
            state: "ready",
            workspacePath: "/app-support/workers/worker-2",
          },
        },
      }),
    )

    await Effect.runPromise(
      createPrBabysitterPoller({
        command: {
          run: (request) => {
            requests.push(request)
            if (request.executable === "git") {
              return Effect.succeed({
                exitCode: 0,
                stdout: `${request.cwd?.endsWith("worker-2") ? "worker-2" : "worker-1"}\n`,
              })
            }
            const result = {
              exitCode: 0,
              stdout: JSON.stringify({
                number: request.cwd?.endsWith("worker-2") ? 2 : 1,
                state: request.cwd?.endsWith("worker-2") ? "MERGED" : "OPEN",
                comments: [],
              }),
            }
            return request.cwd?.endsWith("worker-1")
              ? Effect.promise(async () => {
                  await chmod(cursorDirectory, 0o500)
                  return result
                })
              : Effect.succeed(result)
          },
        },
        cursorPath,
        manifestPath,
        repository: "brianjmeier/michiadas",
      }).poll(sessions),
    )

    expect(
      requests.filter(({ executable }) => executable === "git").map(({ cwd }) => cwd),
    ).toEqual([
      "/app-support/workers/worker-1",
      "/app-support/workers/worker-2",
    ])
    expect(archives).toEqual(["worker-2"])
  } finally {
    await chmod(cursorDirectory, 0o700).catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
})

test("the optional context schedules polling through the context runtime", async () => {
  const presentations: ContextPresentation[] = []
  const intakes: readonly unknown[][] = []
  const definition = createPrBabysittersContextDefinition({
    command: {
      run: () => Effect.dieMessage("no command is needed during setup"),
    },
    cursorPath: "/missing/pr-babysitters-cursors.json",
    manifestPath: "/missing/workers-manifest.json",
    repository: "brianjmeier/michiadas",
    pollInterval: "1 hour",
  })
  const toolkit: ContextToolkit = {
    sessions: {
      archive: () => Effect.dieMessage("archive is unused during setup"),
      create: () => Effect.dieMessage("create is unused during setup"),
      inspect: () => Effect.succeed({ revision: 0, sessions: [] }),
      restore: () => Effect.dieMessage("restore is unused during setup"),
      revive: () => Effect.dieMessage("revive is unused during setup"),
      sendInput: () => Effect.dieMessage("sendInput is unused during setup"),
      setDisplayName: () => Effect.dieMessage("setDisplayName is unused during setup"),
      transfer: () => Effect.dieMessage("transfer is unused during setup"),
    },
    companion: () => ({
      consult: () => Effect.dieMessage("companion is unused during setup"),
      dispatch: () => Effect.dieMessage("companion is unused during setup"),
    }),
    run: (effect) => Effect.forkScoped(effect).pipe(Effect.asVoid),
    setPresentation: (presentation) =>
      Effect.sync(() => {
        presentations.push(presentation)
      }),
    setBoard: () => Effect.dieMessage("setBoard is unused during setup"),
    setIntake: (components) =>
      Effect.sync(() => {
        ;(intakes as unknown[][]).push([...components])
      }),
  }

  await Effect.runPromise(Effect.scoped(definition.setup!(toolkit)))

  expect(definition.id).toBe("pr-babysitters")
  expect(definition.title).toBe("PR Babysitters")
  expect(presentations[0]).toMatchObject({
    status: { text: "Watching", tone: "positive" },
  })
  // The door asks which PR; the word "PR" lives here, in userland, and never
  // in a Tend type.
  expect(intakes[0]).toEqual([
    {
      type: "text-input",
      properties: {
        label: "which PR should this one babysit?",
        binding: "pr",
      },
    },
  ])
})

test("a poll that keeps failing turns the region amber, then red, and goes green again when it works", async () => {
  const presentations: ContextPresentation[] = []
  let watcher: Effect.Effect<unknown, unknown, never> | undefined
  let watcherLabel: string | undefined
  let registryIsReachable = false

  const definition = createPrBabysittersContextDefinition({
    command: {
      run: () => Effect.dieMessage("no command runs while the registry is down"),
    },
    cursorPath: "/missing/pr-babysitters-cursors.json",
    manifestPath: "/missing/workers-manifest.json",
    repository: "brianjmeier/michiadas",
    pollInterval: "30 seconds",
  })
  const toolkit: ContextToolkit = {
    sessions: {
      archive: () => Effect.dieMessage("archive is unused here"),
      create: () => Effect.dieMessage("create is unused here"),
      inspect: () =>
        registryIsReachable
          ? Effect.succeed({ revision: 0, sessions: [] })
          : Effect.fail(new SessionOperationError("registry-unavailable")),
      restore: () => Effect.dieMessage("restore is unused here"),
      revive: () => Effect.dieMessage("revive is unused here"),
      sendInput: () => Effect.dieMessage("sendInput is unused here"),
      setDisplayName: () => Effect.dieMessage("setDisplayName is unused here"),
      transfer: () => Effect.dieMessage("transfer is unused here"),
    },
    companion: () => ({
      consult: () => Effect.dieMessage("companion is unused here"),
      dispatch: () => Effect.dieMessage("companion is unused here"),
    }),
    // Held rather than forked, so the loop can be run against a clock this
    // test controls. A watcher tested at wall-clock speed is a watcher whose
    // backoff nobody ever checked.
    run: (effect, options) =>
      Effect.sync(() => {
        watcher = effect as Effect.Effect<unknown, unknown, never>
        watcherLabel = options?.label
      }),
    setPresentation: (presentation) =>
      Effect.sync(() => {
        presentations.push(presentation)
      }),
    setBoard: () => Effect.dieMessage("setBoard is unused here"),
    setIntake: () => Effect.void,
  }

  await Effect.runPromise(Effect.scoped(definition.setup!(toolkit)))

  // The name the region puts in front of the failure's own sentence if this
  // loop ever gives up entirely.
  expect(watcherLabel).toBe("poll pull requests")

  await Effect.runPromise(
    Effect.provide(
      Effect.gen(function* () {
        const fiber = yield* Effect.fork(watcher!)
        yield* TestClock.adjust("0 millis")
        yield* TestClock.adjust("30 seconds")
        yield* TestClock.adjust("60 seconds")
        registryIsReachable = true
        yield* TestClock.adjust("120 seconds")
        yield* Fiber.interrupt(fiber)
      }),
      TestContext.TestContext,
    ) as Effect.Effect<void>,
  )

  // The old shape said "Watching" through all of this, because the poll's
  // error went into a `catchAll` and nowhere else.
  expect(presentations.map(({ status }) => status)).toEqual([
    { text: "Watching", tone: "positive" },
    { text: "poll failed ×1", tone: "warning" },
    { text: "poll failed ×2", tone: "warning" },
    { text: "poll failed ×3", tone: "critical" },
    { text: "Watching", tone: "positive" },
  ])
})

test("a poll publishes checks and stack placements read off the branches it already watches", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-view-data-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const published: unknown[] = []
  const pullRequestsByBranch: Record<string, unknown> = {
    "feat-a": {
      number: 10,
      state: "OPEN",
      comments: [],
      baseRefName: "main",
      headRefName: "feat-a",
      statusCheckRollup: [
        {
          __typename: "CheckRun",
          name: "checks",
          status: "COMPLETED",
          conclusion: "FAILURE",
        },
        {
          __typename: "CheckRun",
          name: "islands",
          status: "COMPLETED",
          conclusion: "SUCCESS",
        },
        // The legacy commit-status shape arrives in the same rollup array.
        { __typename: "StatusContext", context: "lint", state: "FAILURE" },
      ],
    },
    "feat-b": {
      number: 11,
      state: "OPEN",
      comments: [],
      baseRefName: "feat-a",
      headRefName: "feat-b",
      statusCheckRollup: [
        { __typename: "CheckRun", name: "checks", status: "IN_PROGRESS" },
      ],
    },
    // No rollup at all: quiet, not suspicious.
    solo: {
      number: 20,
      state: "OPEN",
      comments: [],
      baseRefName: "main",
      headRefName: "solo",
    },
  }
  const command: PrBabysitterCommand = {
    run: (request) => {
      if (request.executable === "git") {
        const branch = request.cwd?.split("/").at(-1) ?? ""
        return Effect.succeed({ exitCode: 0, stdout: `${branch}\n` })
      }
      return Effect.succeed({
        exitCode: 0,
        stdout: JSON.stringify(pullRequestsByBranch[String(request.args[2])]),
      })
    },
  }
  const watched = ["feat-a", "feat-b", "solo"]
  const sessions: SessionApi = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: watched.map((branch) => ({
          id: `sitter-${branch}`,
          attachmentId: `tend-zellij-${branch}`,
          contextId: "pr-babysitters",
          archived: false,
          lifecycle: "alive" as const,
        })),
      }),
    sendInput: () => Effect.void,
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: Object.fromEntries(
          watched.map((branch) => [
            `sitter-${branch}`,
            { state: "ready", workspacePath: `/app-support/workers/${branch}` },
          ]),
        ),
      }),
    )
    const poller = createPrBabysitterPoller({
      command,
      cursorPath: join(root, "cursors", "comments.json"),
      manifestPath,
      repository: "brianjmeier/michiadas",
      onData: (data) =>
        Effect.sync(() => {
          published.push(data)
        }),
    })

    await Effect.runPromise(poller.poll(sessions))

    // Which stack and which position are computed here in userland, from the
    // same branches gh already returned; Tend carries the result as opaque
    // JSON.
    expect(published).toEqual([
      {
        pullRequests: [
          {
            sessionId: "sitter-feat-a",
            number: 10,
            state: "OPEN",
            headRefName: "feat-a",
            baseRefName: "main",
            checks: "failing",
            failingChecks: ["checks", "lint"],
            stack: { root: 10, position: 1, size: 2 },
          },
          {
            sessionId: "sitter-feat-b",
            number: 11,
            state: "OPEN",
            headRefName: "feat-b",
            baseRefName: "feat-a",
            checks: "pending",
            failingChecks: [],
            stack: { root: 10, position: 2, size: 2, onNumber: 10 },
          },
          {
            sessionId: "sitter-solo",
            number: 20,
            state: "OPEN",
            headRefName: "solo",
            baseRefName: "main",
            checks: "none",
            failingChecks: [],
          },
        ],
      },
    ])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a rollup in a shape this poller has never seen reads as no checks, never a failed poll", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pr-babysitters-odd-rollup-"))
  const manifestPath = join(root, "workers", "manifest.json")
  const published: unknown[] = []
  const sessions: SessionApi = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: [
          {
            id: "worker-1",
            attachmentId: "tend-zellij-worker-1",
            contextId: "pr-babysitters",
            archived: false,
            lifecycle: "alive" as const,
          },
        ],
      }),
    sendInput: () => Effect.void,
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  try {
    await mkdir(join(root, "workers"), { recursive: true })
    await writeFile(
      manifestPath,
      JSON.stringify({
        version: 1,
        sessions: {
          "worker-1": { state: "ready", workspacePath: "/app-support/workers/worker-1" },
        },
      }),
    )
    await Effect.runPromise(
      createPrBabysitterPoller({
        command: {
          run: ({ executable }) =>
            Effect.succeed(
              executable === "git"
                ? { exitCode: 0, stdout: "branch-42\n" }
                : {
                    exitCode: 0,
                    stdout: JSON.stringify({
                      number: 42,
                      state: "OPEN",
                      comments: [],
                      statusCheckRollup: { unexpected: "shape" },
                    }),
                  },
            ),
        },
        cursorPath: join(root, "cursors", "comments.json"),
        manifestPath,
        repository: "brianjmeier/michiadas",
        onData: (data) =>
          Effect.sync(() => {
            published.push(data)
          }),
      }).poll(sessions),
    )

    expect(published).toEqual([
      {
        pullRequests: [
          {
            sessionId: "worker-1",
            number: 42,
            state: "OPEN",
            checks: "none",
            failingChecks: [],
          },
        ],
      },
    ])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("placeInStacks reads chains off base and head branches, and a cycle cannot hang it", () => {
  expect(
    placeInStacks([
      { number: 1, headRefName: "a", baseRefName: "main" },
      { number: 2, headRefName: "b", baseRefName: "a" },
      { number: 3, headRefName: "c", baseRefName: "b" },
      { number: 9, headRefName: "z", baseRefName: "main" },
    ]),
  ).toEqual(
    new Map([
      [1, { root: 1, position: 1, size: 3 }],
      [2, { root: 1, position: 2, size: 3, onNumber: 1 }],
      [3, { root: 1, position: 3, size: 3, onNumber: 2 }],
    ]),
  )

  // Never what anyone meant, but representable in git: broken at the lowest
  // number rather than walked forever.
  expect(
    placeInStacks([
      { number: 6, headRefName: "y", baseRefName: "x" },
      { number: 5, headRefName: "x", baseRefName: "y" },
    ]),
  ).toEqual(
    new Map([
      [5, { root: 5, position: 1, size: 2 }],
      [6, { root: 5, position: 2, size: 2, onNumber: 5 }],
    ]),
  )
})

test("a failing poll keeps the last good view data beside its warning instead of erasing it", async () => {
  const presentations: ContextPresentation[] = []
  let watcher: Effect.Effect<unknown, unknown, never> | undefined
  let registryIsReachable = true

  const definition = createPrBabysittersContextDefinition({
    command: {
      run: () => Effect.dieMessage("no command runs against zero sessions"),
    },
    cursorPath: "/missing/pr-babysitters-cursors.json",
    manifestPath: "/missing/workers-manifest.json",
    repository: "brianjmeier/michiadas",
    pollInterval: "30 seconds",
  })
  const toolkit: ContextToolkit = {
    sessions: {
      archive: () => Effect.dieMessage("archive is unused here"),
      create: () => Effect.dieMessage("create is unused here"),
      inspect: () =>
        registryIsReachable
          ? Effect.succeed({ revision: 0, sessions: [] })
          : Effect.fail(new SessionOperationError("registry-unavailable")),
      restore: () => Effect.dieMessage("restore is unused here"),
      revive: () => Effect.dieMessage("revive is unused here"),
      sendInput: () => Effect.dieMessage("sendInput is unused here"),
      setDisplayName: () => Effect.dieMessage("setDisplayName is unused here"),
      transfer: () => Effect.dieMessage("transfer is unused here"),
    },
    companion: () => ({
      consult: () => Effect.dieMessage("companion is unused here"),
      dispatch: () => Effect.dieMessage("companion is unused here"),
    }),
    run: (effect) =>
      Effect.sync(() => {
        watcher = effect as Effect.Effect<unknown, unknown, never>
      }),
    setPresentation: (presentation) =>
      Effect.sync(() => {
        presentations.push(presentation)
      }),
    setBoard: () => Effect.dieMessage("setBoard is unused here"),
    setIntake: () => Effect.void,
  }

  await Effect.runPromise(Effect.scoped(definition.setup!(toolkit)))

  await Effect.runPromise(
    Effect.provide(
      Effect.gen(function* () {
        const fiber = yield* Effect.fork(watcher!)
        yield* TestClock.adjust("0 millis")
        registryIsReachable = false
        yield* TestClock.adjust("30 seconds")
        yield* Fiber.interrupt(fiber)
      }),
      TestContext.TestContext,
    ) as Effect.Effect<void>,
  )

  // A publish replaces the whole presentation, so the definition carries its
  // last data into the loop's own failure report — the region turns amber
  // without the stacks and checks going blank.
  expect(presentations).toEqual([
    { status: { text: "Watching", tone: "positive" } },
    {
      status: { text: "Watching", tone: "positive" },
      data: { pullRequests: [] },
    },
    {
      status: { text: "poll failed ×1", tone: "warning" },
      data: { pullRequests: [] },
    },
  ])
})
