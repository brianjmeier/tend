import { expect, test } from "bun:test"
import { homedir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
import { piWorkerHarnessAdapter } from "./pi-program-adapter"
import {
  createWorkerLaunchResolver,
  createWorkerSessionInput,
  type WorkerHarnessAdapter,
} from "./worker-session"

test("each Pi worker launches with the personal Codex profile, Tend tools, and isolated history", () => {
  const first = piWorkerHarnessAdapter.launch({
    sessionId: "worker-123",
    task: "Fix the bridge test.",
  })
  const second = piWorkerHarnessAdapter.launch({ sessionId: "worker-456" })
  const sessionsRoot = join(
    homedir(),
    "Library",
    "Application Support",
    "dev.michiadas.tend",
    "sessions",
    "workers",
  )

  expect(first.executable).toBe("/usr/bin/env")
  expect(first.args[first.args.indexOf("--session-dir") + 1]).toBe(
    join(sessionsRoot, "id-worker-123"),
  )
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
  expect(second.args[second.args.indexOf("--session-dir") + 1]).toBe(
    join(sessionsRoot, "id-worker-456"),
  )
  expect(second.args.slice(second.args.indexOf("--session-dir") + 1)).toEqual([
    join(sessionsRoot, "id-worker-456"),
  ])
  expect(first.args[first.args.indexOf("--session-dir") + 1]).not.toBe(
    second.args[second.args.indexOf("--session-dir") + 1],
  )
  expect(first.args).toContain("-u")
  expect(first.args).toContain("OPENAI_API_KEY")
  expect(first.env).toBeUndefined()
})

test("a worker id cannot redirect Pi history outside Tend App Support", () => {
  const sessionDirectories = [".", "..", "worker-../../shared"].map(
    (sessionId) => {
      const args = piWorkerHarnessAdapter.launch({ sessionId }).args
      return args[args.indexOf("--session-dir") + 1]
    },
  )

  const sessionsRoot = join(
    homedir(),
    "Library",
    "Application Support",
    "dev.michiadas.tend",
    "sessions",
    "workers",
  )
  expect(sessionDirectories).toEqual([
    join(sessionsRoot, "id-."),
    join(sessionsRoot, "id-.."),
    join(sessionsRoot, "id-worker-..%2F..%2Fshared"),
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
