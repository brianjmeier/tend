/**
 * The real daemon's shutdown bound: what only real seconds can show. Bun
 * runs a `*.gate.ts` file only when `test:gate` names it, never on a plain
 * `bun test`. `daemon-sidecar.test.ts` proves the same shutdown in
 * milliseconds on an injected grace ("an owner drain that never settles is
 * abandoned at the grace, and the endpoints still go"); this file keeps the
 * one witness an injected grace cannot give — a real daemon process, holding
 * admitted context code that never settles, exits on SIGTERM within the
 * product's own budget and removes its socket and lock.
 */

import { expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { STATE_DOCUMENT_FILENAME } from "../state/state-writer"

const blockingDrawWasSaved = async (statePath: string): Promise<boolean> => {
  const source = await readFile(statePath, "utf8").catch(() => undefined)
  if (source === undefined) return false
  try {
    const document = JSON.parse(source) as { contexts?: Array<{ id?: unknown; draw?: unknown }> }
    return document.contexts?.some(
      (context) =>
        context.id === "blocked" &&
        (context.draw as { phase?: unknown } | null)?.phase === "blocking",
    ) === true
  } catch {
    return false
  }
}

const waitForBlockingDraw = async (
  child: Pick<ReturnType<typeof Bun.spawn>, "exited">,
  statePath: string,
  stderr: Promise<string>,
): Promise<void> => {
  for (;;) {
    if (await blockingDrawWasSaved(statePath)) return
    /* This tick only schedules the next state read; progress is the committed
       draw, with the test's overall timeout as the separate stall guard. */
    const exitCode = await Promise.race([
      child.exited,
      Bun.sleep(10).then(() => undefined),
    ])
    if (exitCode !== undefined) {
      throw new Error(`The daemon exited ${exitCode} before its context run began: ${await stderr}`)
    }
  }
}

test("SIGTERM bounds a real daemon even when admitted context code never settles", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-term-bound-"))
  const stateDirectory = join(root, "state")
  const contextsDirectory = join(root, "contexts")
  const contextDirectory = join(contextsDirectory, "blocked")
  const socketPath = join(stateDirectory, "tend.sock")
  const lockPath = `${socketPath}.lock`
  await mkdir(contextDirectory, { recursive: true })
  await writeFile(
    join(contextDirectory, "tend.context.ts"),
    `
import { defineContext, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("unused"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineContext({
  id: "blocked",
  title: "Blocked",
  machine: local({ terminal }),
  loop: {
    every: "1m",
    async run(tend) {
      await tend.draw({ phase: "blocking" })
      await new Promise(() => {
        setInterval(() => {}, 60_000)
      })
    },
  },
})
`,
  )
  const child = Bun.spawn(
    [
      process.execPath,
      new URL("./daemon-sidecar.ts", import.meta.url).pathname,
      "--socket-path",
      socketPath,
      "--contexts-directory",
      contextsDirectory,
      "--linux-runtime-path",
      join(root, "unused-linux-runtime.gz"),
      "--linux-daemon-bundle-path",
      join(root, "unused-linux-daemon.mjs"),
      "--linux-artifact-descriptor-path",
      join(root, "unused-linux-artifact.json"),
    ],
    { stdout: "pipe", stderr: "pipe" },
  )
  const stderr = new Response(child.stderr).text()
  const statePath = join(stateDirectory, STATE_DOCUMENT_FILENAME)
  let exited = false
  void child.exited.then(() => {
    exited = true
  })

  try {
    await waitForBlockingDraw(child, statePath, stderr)

    const lock = JSON.parse(await readFile(lockPath, "utf8")) as {
      pid?: unknown
    }
    expect(lock.pid).toBe(child.pid)
    process.kill(child.pid, "SIGTERM")

    let timeout: ReturnType<typeof setTimeout> | undefined
    const outcome = await Promise.race([
      child.exited.then(() => ({ kind: "exited" as const })),
      new Promise<{ kind: "timed-out" }>((resolve) => {
        timeout = setTimeout(() => resolve({ kind: "timed-out" }), 7_000)
      }),
    ]).finally(() => clearTimeout(timeout))
    const endpoints = {
      socket: await Bun.file(socketPath).exists(),
      lock: await Bun.file(lockPath).exists(),
    }
    expect({ outcome, endpoints }).toEqual({
      outcome: { kind: "exited" },
      endpoints: { socket: false, lock: false },
    })
  } finally {
    if (!exited) {
      child.kill("SIGKILL")
      await child.exited.catch(() => undefined)
    }
    await rm(root, { recursive: true, force: true })
  }
}, 30_000)
