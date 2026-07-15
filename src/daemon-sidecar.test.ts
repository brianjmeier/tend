import { expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, Option, Stream } from "effect"
import { makeTendClient } from "./index"

const waitForReadyDaemon = async (
  socketPath: string,
  daemon: Bun.Subprocess,
): Promise<void> => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const ready = await fetch("http://localhost/v1/health", {
      unix: socketPath,
    }).then(
      async (response) =>
        response.ok && (await response.json() as { status?: unknown }).status === "ready",
      () => false,
    )
    if (ready) {
      return
    }
    if (daemon.exitCode !== null) {
      const stderr =
        daemon.stderr instanceof ReadableStream
          ? await new Response(daemon.stderr).text()
          : ""
      throw new Error(`compiled daemon exited: ${stderr}`)
    }
    await Bun.sleep(20)
  }
  throw new Error("compiled daemon did not become ready")
}

test("the compiled daemon loads a context importing tend and effect without a source checkout", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-compiled-daemon-"))
  const contextsDirectory = join(root, "contexts")
  const contextDirectory = join(contextsDirectory, "workers")
  const repositoryPath = join(root, "repository")
  const registryPath = join(root, "sessions.json")
  const socketPath = join(root, "tend.sock")
  const binaryPath = join(root, "tend-daemon")
  let daemon: Bun.Subprocess | undefined

  try {
    await mkdir(contextDirectory, { recursive: true })
    await mkdir(repositoryPath)
    await writeFile(
      join(contextDirectory, "tend.context.ts"),
      [
        `import { Effect } from "effect"`,
        `import { defineContext } from "tend"`,
        `export default defineContext({`,
        `  id: "workers",`,
        `  title: "Workers",`,
        `  setup: () => Effect.void,`,
        `})`,
      ].join("\n"),
    )

    const build = await Bun.build({
      entrypoints: [join(import.meta.dir, "daemon-sidecar.ts")],
      compile: { outfile: binaryPath },
    })
    expect(build.success).toBe(true)

    daemon = Bun.spawn([
      binaryPath,
      "--socket-path",
      socketPath,
      "--contexts-directory",
      contextsDirectory,
      "--repository-path",
      repositoryPath,
      "--registry-path",
      registryPath,
    ], {
      cwd: root,
      stderr: "pipe",
      stdout: "pipe",
    })

    await waitForReadyDaemon(socketPath, daemon)
    const snapshot = await Effect.runPromise(
      makeTendClient({ socketPath }).snapshots.pipe(
        Stream.filter((candidate) =>
          candidate.contexts.some((context) => context.id === "workers"),
        ),
        Stream.runHead,
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.dieMessage("canvas stream ended"),
            onSome: Effect.succeed,
          }),
        ),
        Effect.timeout("2 seconds"),
      ),
    )

    expect(snapshot.contexts).toContainEqual({
      id: "workers",
      title: "Workers",
      availability: "active",
      sessions: [],
    })
  } finally {
    daemon?.kill(9)
    if (daemon !== undefined) {
      await daemon.exited
    }
    await rm(root, { recursive: true, force: true })
  }
}, 30_000)
