import { afterAll, describe, expect, test } from "bun:test"
import { mkdtemp, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { envContract, filesContract, httpContract, idsContract, processesContract, randomContract, timeContract, type Programs } from "./contract"
import { fakeEnv, fakeHttp, fakeProcesses, FAKE_START, manualClock, memFiles, seededRandom, seqIds } from "./fake"
import { command, sleep, type Command } from "./index"
import { realWorld } from "./real"

const encoded = (words: string): Uint8Array => new TextEncoder().encode(words)
const ended = (stdout: string) => ({ kind: "ends", output: { exit: { kind: "code", code: 0 }, stdout: encoded(stdout), stderr: new Uint8Array() } }) as const

const FAKE_PROGRAMS: Programs = { echo: "/bin/echo", env: "/usr/bin/env", sleep: "/bin/sleep", cat: "/bin/cat", missing: "/no/such/program" }

timeContract("fake", () => {
  const clock = manualClock(FAKE_START)
  return { clock, pass: async (ms) => { clock.advance(ms) } }
})
idsContract("fake", seqIds)
randomContract("fake", () => seededRandom(0n))
envContract("fake", () => {
  const env = fakeEnv()
  env.set("TEND_WORLD_SET", "set")
  return { env, set: ["TEND_WORLD_SET", "set"], unset: "TEND_WORLD_UNSET" }
})
processesContract("fake", async () => {
  const processes = fakeProcesses()
  processes.scriptArgs(FAKE_PROGRAMS.echo, ["hello"], ended("hello\n"))
  processes.script(FAKE_PROGRAMS.env, ended("TEND_ONLY=this\n"))
  processes.script(FAKE_PROGRAMS.sleep, { kind: "runs" })
  processes.script(FAKE_PROGRAMS.cat, { kind: "runs" })
  const playCat = async (): Promise<void> => {
    const cat = await processes.piped()
    await cat.says.write(await new Response(cat.sent).bytes())
    await cat.says.close()
    processes.end(cat.group, { kind: "code", code: 0 })
    await playCat()
  }
  void playCat()
  return { processes, cwd: "/fake", programs: FAKE_PROGRAMS }
})
filesContract("fake", async () => {
  const files = memFiles()
  await files.createDirAll("/fake/root")
  return { files, root: "/fake/root" }
})
httpContract("fake", () => {
  const http = fakeHttp()
  const base = "http://fake.test"
  http.respond("GET", `${base}/ping`, { kind: "response", status: 200, headers: [], body: encoded("pong") })
  http.respond("POST", `${base}/echo`, { kind: "response", status: 200, headers: [], body: encoded("hi") })
  http.respondNever("GET", `${base}/stall`)
  return { http, base, unreachable: "http://127.0.0.1:1" }
})

const real = realWorld()
const folders: string[] = []
const scratch = async (): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), "tend-world-"))
  folders.push(folder)
  return folder
}

const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: async (request) => {
    const path = new URL(request.url).pathname
    if (path === "/ping") return new Response("pong")
    if (path === "/echo") return new Response(await request.arrayBuffer())
    if (path === "/stall") return new Promise<Response>(() => {})
    return new Response("not here", { status: 404 })
  },
})

afterAll(async () => {
  await server.stop(true)
  await Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true })))
})

process.env.TEND_WORLD_SET = "set"
delete process.env.TEND_WORLD_UNSET

timeContract("real", () => ({ clock: real.clock, pass: (ms) => sleep(real.clock, ms + 2, null) }))
idsContract("real", () => real.ids)
randomContract("real", () => real.random)
envContract("real", () => ({ env: real.env, set: ["TEND_WORLD_SET", "set"], unset: "TEND_WORLD_UNSET" }))
processesContract("real", async () => {
  const cwd = await scratch()
  return { processes: real.processes, cwd, programs: { ...FAKE_PROGRAMS, missing: join(cwd, "no-such-program") } }
})
filesContract("real", async () => ({ files: real.files, root: await scratch() }))
httpContract("real", () => ({ http: real.http, base: `http://127.0.0.1:${server.port}`, unreachable: "http://127.0.0.1:1" }))

const HOLDER = join(import.meta.dir, "real.ts")

const holdingChild = (lockFile: string, cwd: string): Command => ({
  ...command(process.execPath, ["-e", [
    `const { realWorld } = await import(${JSON.stringify(HOLDER)})`,
    `const taken = await realWorld().files.lock(${JSON.stringify(lockFile)}, "the child")`,
    `console.log(taken.kind)`,
    `setInterval(() => {}, 1000)`,
  ].join("\n")], cwd),
  env: [["PATH", real.env.var("PATH") ?? ""], ["HOME", real.env.var("HOME") ?? cwd]],
})

describe("real adapters, beyond the shared contract", () => {
  test("a lock holds against another process and ends with its holder's process", async () => {
    const root = await scratch()
    const lockFile = `${root}/held.lock`
    const started = await real.processes.pipe(holdingChild(lockFile, root))
    if (started.kind !== "started") throw new Error(`the holding child did not start: ${started.kind}`)
    const reader = started.piped.output.getReader()
    const said = await reader.read()
    expect(new TextDecoder().decode(said.value)).toBe("locked\n")
    expect(await real.files.lock(lockFile, "this process")).toEqual({ kind: "held", by: "the child" })
    await started.piped.group.kill()
    const taken = await real.files.lock(lockFile, "this process")
    expect(taken.kind).toBe("locked")
    if (taken.kind === "locked") await taken.lock.release()
  })

  test("a run hands its program the input it was given", async () => {
    const cwd = await scratch()
    const fed = await real.processes.run({ ...command("/bin/cat", [], cwd), stdin: encoded("fed\n") }, null)
    expect(new TextDecoder().decode(fed.stdout)).toBe("fed\n")
  })

  test("a run keeps what its program says on its error stream apart from what it prints", async () => {
    const cwd = await scratch()
    const both = await real.processes.run(command("/bin/sh", ["-c", "echo out; echo err >&2; exit 3"], cwd), null)
    expect([both.exit, new TextDecoder().decode(both.stdout), new TextDecoder().decode(both.stderr)]).toEqual([{ kind: "code", code: 3 }, "out\n", "err\n"])
  })

  test("a private write is readable only by its owner, inside a folder only its owner opens", async () => {
    const root = await scratch()
    await real.files.writePrivate(`${root}/own/secret`, encoded("secret"))
    expect([(await stat(`${root}/own`)).mode & 0o777, (await stat(`${root}/own/secret`)).mode & 0o777]).toEqual([0o700, 0o600])
  })
})
