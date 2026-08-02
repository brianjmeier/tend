import { expect, test } from "bun:test"
import { homedir } from "node:os"
import { basename, dirname, isAbsolute, join } from "node:path"
import { Effect } from "effect"
import { createPiWorkerHarnessAdapter } from "./pi-program-adapter"
import {
  createWorkerLaunchResolver,
  createWorkerSessionInput,
  type WorkerHarnessAdapter,
} from "./worker-session"

// The adapter is told its root — the entry file passes
// `join(tend.stateDirectory("workers"), "sessions")` — so the tests own both
// the root and the structure beneath it.
const sessionRoot = "/stub/state/workers/sessions"
const piWorkerHarnessAdapter = createPiWorkerHarnessAdapter({ sessionRoot })

test("each Pi worker launches with the personal Codex profile, Tend tools, and isolated history", () => {
  const first = piWorkerHarnessAdapter.launch({
    sessionId: "worker-123",
    task: "Fix the bridge test.",
  })
  const second = piWorkerHarnessAdapter.launch({ sessionId: "worker-456" })
  const firstSessionDirectory = first.args[first.args.indexOf("--session-dir") + 1]!
  const secondSessionDirectory =
    second.args[second.args.indexOf("--session-dir") + 1]!

  expect(first.executable).toBe("/usr/bin/env")
  expect(isAbsolute(firstSessionDirectory)).toBe(true)
  expect(dirname(firstSessionDirectory)).toBe(sessionRoot)
  expect(basename(firstSessionDirectory)).toBe("id-worker-123")
  expect(first.args.at(-1)).toContain("worker-123")
  expect(first.args.at(-1)).toContain("Work from the dedicated workspace Tend")
  expect(first.args.at(-1)).toContain("Fix the bridge test.")
  expect(first.args).toContain("openai-codex/gpt-5.4")
  expect(first.args).toContain(
    join(
      homedir(),
      ".config",
      "tend",
      "profiles",
      "pi-personal-subscription",
      "pi-extension.ts",
    ),
  )
  expect(second.executable).toBe("/usr/bin/env")
  expect(basename(secondSessionDirectory)).toBe("id-worker-456")
  expect(dirname(secondSessionDirectory)).toBe(dirname(firstSessionDirectory))
  expect(second.args.slice(second.args.indexOf("--session-dir") + 1)).toEqual([
    secondSessionDirectory,
  ])
  expect(firstSessionDirectory).not.toBe(secondSessionDirectory)
  expect(first.args).toContain("-u")
  expect(first.args).toContain("OPENAI_API_KEY")
  expect(first.env).toBeUndefined()
})

test("a worker id is encoded so it cannot escape the sessions root", () => {
  const sessionDirectories = [".", "..", "worker-../../shared"].map(
    (sessionId) => {
      const args = piWorkerHarnessAdapter.launch({ sessionId }).args
      return args[args.indexOf("--session-dir") + 1]!
    },
  )

  // The guard is the encoding, not the root. Every hostile id must land as a
  // direct child of one shared absolute root, its separators percent-encoded
  // away — a raw `..` would normalise out of the root and land in a different
  // parent, which the single-parent assertion catches.
  const parents = new Set(
    sessionDirectories.map((directory) => dirname(directory)),
  )
  expect(parents.size).toBe(1)
  expect(isAbsolute([...parents][0]!)).toBe(true)
  expect(sessionDirectories.map((directory) => basename(directory))).toEqual([
    "id-.",
    "id-..",
    "id-worker-..%2F..%2Fshared",
  ])
})

test("worker session creation is neutral to the selected harness", () => {
  const requests: unknown[] = []
  const adapter: WorkerHarnessAdapter = {
    launch: (request) => {
      requests.push(request)
      return {
        executable: "other-harness",
        args: ["--worker", request.sessionId],
        env: { HARNESS_MODE: "test" },
      }
    },
  }

  const input = createWorkerSessionInput({
    adapter,
    createId: () => "fixed-id",
  })

  expect(input).toEqual({
    id: "worker-fixed-id",
    contextId: "workers",
    displayName: "worker fixed-id",
    launch: {
      executable: "other-harness",
      args: ["--worker", "worker-fixed-id"],
      env: { HARNESS_MODE: "test" },
    },
  })
  expect(requests).toEqual([{ sessionId: "worker-fixed-id" }])
})

test("the session-create resolver changes only the final launch working directory", async () => {
  const requests: unknown[] = []
  const resolveLaunch = createWorkerLaunchResolver(async (request) => {
    requests.push(request)
    return "/app-support/workers/workspace-one"
  })

  const launch = await Effect.runPromise(
    resolveLaunch({
      sessionId: "worker-123",
      contextId: "workers",
      repositoryPath: "/source/repository",
      requestedLaunch: {
        executable: "other-harness",
        args: ["--interactive"],
        env: { HARNESS_MODE: "test" },
      },
    }),
  )

  expect(requests).toEqual([
    {
      sessionId: "worker-123",
      repositoryPath: "/source/repository",
    },
  ])
  expect(launch).toEqual({
    executable: "other-harness",
    args: ["--interactive"],
    cwd: "/app-support/workers/workspace-one",
    env: { HARNESS_MODE: "test" },
  })
})
