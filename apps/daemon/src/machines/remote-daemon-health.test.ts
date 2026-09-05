import { expect, test } from "bun:test"
import { lstat, mkdtemp, readFile, rm } from "node:fs/promises"
import { join } from "node:path"

import {
  decodeRemoteDaemonHealthIdentity,
  remoteDaemonHealthCommand,
} from "./remote-daemon-health"

const readyBody = JSON.stringify({
  protocolVersion: 1,
  daemonInstanceId: "remote-daemon",
  buildId: "0.1.8",
  artifactGeneration: "a".repeat(64),
  status: "ready",
})

const executeHealth = async (status: number) => {
  const directory = await mkdtemp("/tmp/tend-health-")
  const socketPath = join(directory, "daemon.sock")
  const serverSource = `
const server = Bun.serve({
  unix: ${JSON.stringify(socketPath)},
  fetch: () => new Response(${JSON.stringify(readyBody)}, { status: ${status} }),
})
process.once("SIGTERM", () => {
  void server.stop(true).then(() => process.exit(0))
})
`
  const server = Bun.spawn([process.execPath, "-e", serverSource], {
    stdout: "ignore",
    stderr: "pipe",
  })

  try {
    let ready = false
    for (let attempt = 0; attempt < 100; attempt += 1) {
      ready = await lstat(socketPath).then(
        (entry) => entry.isSocket(),
        () => false,
      )
      if (ready) break
      await Bun.sleep(5)
    }
    if (!ready) throw new Error("The health test server did not start.")

    const command = remoteDaemonHealthCommand(socketPath)
    const outputPath = join(directory, "curl.stdout")
    const executed = Bun.spawnSync(
      [
        "sh",
        "-c",
        'output=$1; shift; exec "$@" > "$output"',
        "tend-health-test",
        outputPath,
        ...command,
      ],
      { env: { ...process.env, CURL_HOME: directory } },
    )
    return {
      exitCode: executed.exitCode,
      stdout: await readFile(outputPath, "utf8"),
      stderr: executed.stderr.toString(),
    }
  } finally {
    server.kill("SIGTERM")
    await server.exited
    await rm(directory, { recursive: true, force: true })
  }
}

test("exact HTTP 200 carries ready daemon health", async () => {
  const result = await executeHealth(200)

  expect(result).toEqual({
    exitCode: 0,
    stdout: `${readyBody}\n200\n`,
    stderr: "",
  })
  const identity = decodeRemoteDaemonHealthIdentity(result)
  expect(identity?.buildId).toBe("0.1.8")
  expect(String(identity?.artifactGeneration)).toBe("a".repeat(64))
})

test.each([302, 503])(
  "HTTP %i cannot masquerade as ready daemon health",
  async (status) => {
    const result = await executeHealth(status)

    expect(decodeRemoteDaemonHealthIdentity(result)).toBeUndefined()
  },
)
