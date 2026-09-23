/** CFG-05 redaction: a provider credential's value lives in its 0600 file
 * and nowhere else a real daemon writes — not daemon.log, not the board, not
 * the ledgers or the invocation store, not a transfer snapshot, and it has no
 * road into a transcript because no agent tool or wire read answers it. */
import { expect, test } from "bun:test"
import { appendFile, mkdir, mkdtemp, readFile, readdir, realpath, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"
import { collectContextTransferSnapshotInProcess } from "../contexts/context-discovery"
import type { StateDocument } from "../state/state-document"

const SECRET = "1//0gSECRET-refresh-token-8d3f2a"
const ROTATED = `${SECRET}-rotated-rotated`

const station = `
import { defineStation, local, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}
export default defineStation({
  id: "day",
  title: "Day",
  machine: local({ terminal }),
  credentials: [{ name: "GOOGLE_REFRESH_TOKEN", writable: true }],
  loop: {
    every: "1s",
    async run(tend) {
      const token = await tend.credentials.read("GOOGLE_REFRESH_TOKEN").catch(() => "")
      await tend.draw({ signedIn: token.length > 0 })
    },
  },
  actions: {
    sync: {
      description: "Use the token, then fail upstream",
      input: {},
      async run(tend) {
        await tend.credentials.read("GOOGLE_REFRESH_TOKEN")
        throw new Error("Google refused the sync.")
      },
    },
    rotate: {
      description: "Google rotated the token",
      input: {},
      async run(tend) {
        const token = await tend.credentials.read("GOOGLE_REFRESH_TOKEN")
        await tend.credentials.write("GOOGLE_REFRESH_TOKEN", token + "-rotated")
        return { rotated: true }
      },
    },
  },
})
`

const filesUnder = async (directory: string): Promise<string[]> => {
  const entries = await readdir(directory, { withFileTypes: true, recursive: true })
  return entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name))
}

test("a credential's value never leaves its store: log, board, ledgers, answers, snapshot and tools stay clean", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tend-credential-redaction-")))
  const directory = join(root, "contexts", "day")
  const socketPath = join(root, "tend.sock")
  const credentialsDirectory = join(root, "state", "credentials")
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, "tend.context.ts"), station)

  const child = Bun.spawn([process.execPath, new URL("./credential-redaction-daemon.ts", import.meta.url).pathname, root], {
    env: { ...process.env, TEND_TEST_NO_INSTALL: "1" },
    stdout: "pipe", stderr: "pipe",
  })
  const stderr = new Response(child.stderr as ReadableStream<Uint8Array>).text()
  const stdout = new Response(child.stdout as ReadableStream<Uint8Array>).text()
  const rpc = async (name: string, input: object) => {
    const response = await fetch(`http://tend.local/v1/rpc/${name}`, {
      unix: socketPath, method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input), signal: AbortSignal.timeout(10_000),
    })
    const text = await response.text()
    return { status: response.status, text, body: JSON.parse(text) as { error?: { message: string } } & Record<string, unknown> }
  }
  const answers: string[] = []
  const call = async (name: string, input: object) => {
    const answer = await rpc(name, input)
    answers.push(answer.text)
    return answer
  }
  const boardLine = async (): Promise<string> => {
    const response = await fetch("http://tend.local/v1/board/stream", { unix: socketPath, signal: AbortSignal.timeout(10_000) })
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    let buffered = ""
    try {
      while (!buffered.includes("\n")) {
        const next = await reader.read()
        if (next.done) break
        buffered += decoder.decode(next.value, { stream: true })
      }
      return buffered
    } finally { await reader.cancel() }
  }
  const until = async (ready: () => Promise<boolean>) => {
    const deadline = Date.now() + 15_000
    while (!(await ready())) {
      if (Date.now() > deadline) throw new Error(`The proof daemon never got there: ${await Promise.race([stderr, Bun.sleep(100).then(() => "")])}`)
      await Bun.sleep(50)
    }
  }
  const socketAnswers = async () => rpc("credentials.list", {}).then((answer) => answer.status === 200, () => false)

  try {
    await until(socketAnswers)
    await until(async () => (await rpc("credentials.list", {})).text.includes("GOOGLE_REFRESH_TOKEN"))

    const oversized = await call("credentials.enter", { name: "GOOGLE_REFRESH_TOKEN", value: SECRET.repeat(3000), invocationId: "enter-oversized" })
    expect(oversized.body.error?.message).toBe("A credential's value must be a non-empty string of at most 65536 characters.")
    const undeclared = await call("credentials.enter", { name: "JEV_KEY", value: SECRET, invocationId: "enter-undeclared" })
    expect(undeclared.body.error?.message).toBe('No station on this host declares the credential "JEV_KEY".')
    expect((await call("credentials.enter", { name: "GOOGLE_REFRESH_TOKEN", value: SECRET, invocationId: "enter" })).status).toBe(200)

    const sync = await call("actions.day.sync", { invocationId: "sync" })
    expect(sync.body.error?.message).toContain("Google refused the sync.")
    expect((await call("actions.day.rotate", { invocationId: "rotate" })).body).toEqual({ rotated: true })
    await until(async () => (await boardLine()).includes('"signedIn":true'))
    const listed = await call("credentials.list", {})
    expect(listed.text).toContain('"entered":true')

    const tools = await call("tools", {})
    expect(tools.text).toContain("actions.day.rotate")
    expect(tools.text).not.toContain("credentials.")
    expect((await call("credentials.read", { name: "GOOGLE_REFRESH_TOKEN" })).body.error?.message)
      .toBe('The procedure "credentials.read" does not exist.')

    await appendFile(join(directory, "tend.context.ts"), "\n// reloaded with the credential in use\n")
    const pending = async () => {
      const document = JSON.parse(await readFile(join(root, "state", "state-document.json"), "utf8")) as StateDocument
      return document.contexts.find((context) => context.id === "day")?.pendingVersion?.fingerprint
    }
    await until(async () => (await pending()) !== undefined)
    const reloaded = await call("host.reload", { contextId: "day", expectedFingerprint: (await pending())!, invocationId: "reload" })
    expect(reloaded.status).toBe(200)
    expect((await call("actions.day.rotate", { invocationId: "rotate-after-reload" })).body).toEqual({ rotated: true })

    answers.push(await boardLine())
  } finally {
    child.kill("SIGTERM")
    expect(await child.exited).toBe(0)
  }

  const stored = join(credentialsDirectory, "GOOGLE_REFRESH_TOKEN")
  expect(await readFile(stored, "utf8")).toBe(ROTATED)
  expect((await stat(stored)).mode & 0o777).toBe(0o600)

  const log = await readFile(join(root, "state", "daemon.log"), "utf8")
  expect(log).toContain("Credential proof daemon serving")

  const written = (await filesUnder(root)).filter((path) => !path.startsWith(`${credentialsDirectory}/`))
  expect(written.map((path) => relative(root, path))).toEqual(expect.arrayContaining([
    "state/daemon.log",
    "state/state-document.json",
    "contexts/day/tend.context.ts",
    "state/context-changes/day.json",
  ]))
  const snapshot = JSON.stringify(await collectContextTransferSnapshotInProcess(directory))
  const surfaces = [
    ...await Promise.all(written.map(async (path) => ({ where: relative(root, path), text: await readFile(path, "latin1") }))),
    { where: "transfer snapshot", text: snapshot },
    { where: "wire answers", text: answers.join("\n") },
    { where: "daemon stdout", text: await stdout },
    { where: "daemon stderr", text: await stderr },
  ]
  const leaks = surfaces.filter(({ text }) => text.includes(SECRET.slice(0, 20)) || text.includes("8d3f2a"))
  expect(leaks.map(({ where }) => where)).toEqual([])
}, 60_000)
