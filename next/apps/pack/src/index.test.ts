import { describe, expect, test } from "bun:test"

import { BuildId } from "../../../packages/protocol/src/index"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../packages/world/src/fake"
import type { Command, Output, Processes } from "../../../packages/world/src/index"
import { pack, planOf, type Asked, type PackWorld } from "./index"

const REPO = "/checkout"
const OUT = "/checkout/.cache/next-build"
const BUN = "/opt/bun/bin/bun"
const ENV = [["PATH", "/usr/bin:/bin"], ["HOME", "/Users/someone"], ["TMPDIR", "/tmp/someone"]] as const
const ASKED: Asked = { repo: REPO, out: OUT, bun: BUN, dirty: false }

const said = (text: string, code = 0): Output => ({ exit: { kind: "code", code }, stdout: new TextEncoder().encode(text), stderr: new TextEncoder().encode(code === 0 ? "" : text) })

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text)

const sha256 = (bytes: Uint8Array): string => new Bun.CryptoHasher("sha256").update(bytes).digest("hex")

const benched = async (porcelain: string): Promise<FakeWorld> => {
  const bench = fakeWorld(FAKE_START)
  for (const [name, value] of ENV) bench.env.set(name, value)
  bench.env.set("SECRET_TOKEN", "never handed on")
  bench.processes.scriptArgs("git", ["status", "--porcelain", "--untracked-files=all", "--", "next"], { kind: "ends", output: said(porcelain) })
  bench.processes.scriptArgs("git", ["rev-parse", "--short", "HEAD"], { kind: "ends", output: said("abc1234\n") })
  await bench.files.writeAtomic(`${REPO}/next/roles/builder/index.ts`, encoded("export default 1\n"))
  await bench.files.writeAtomic(`${REPO}/next/roles/builder/index.test.ts`, encoded("test\n"))
  await bench.files.writeAtomic(`${REPO}/next/tools/shelf.ts`, encoded("export default 2\n"))
  await bench.files.writeAtomic(`${REPO}/next/tools/shelf.test.ts`, encoded("test\n"))
  await bench.files.writeAtomic(`${REPO}/next/tools/pr/fixtures.ts`, encoded("export const one = 1\n"))
  return bench
}

const compiled = (folder: string): Uint8Array => encoded(`a compiled tend-daemon for ${folder}`)

const compiling = (bench: FakeWorld, failing: string | null): PackWorld => {
  const processes: Processes = {
    ...bench.processes,
    run: async (cmd: Command, signal) => {
      if (cmd.program !== BUN) return bench.processes.run(cmd, signal)
      const outfile = cmd.args[cmd.args.indexOf("--outfile") + 1]!
      const folder = outfile.split("/").at(-2)!
      if (folder === failing) return said(`could not fetch the ${folder} runtime`, 1)
      await bench.files.writeProgram(outfile, compiled(folder))
      return said("")
    },
  }
  return { files: bench.files, processes, env: bench.env }
}

const compileOf = (target: string, folder: string, build: string): Command => ({
  program: BUN,
  args: ["build", "--compile", `--target=${target}`, "--define", `TEND_BUILT_AS=${JSON.stringify(build)}`, "--outfile", `${OUT}/${build}/${folder}/tend-daemon`, `${REPO}/next/apps/daemon/src/tend-daemon.ts`],
  cwd: REPO,
  env: ENV,
  stdin: new Uint8Array(),
})

describe("the build command's plan", () => {
  test("a clean tree is named for its short commit: one compile per machine, and the code folder's files with the tests left out", async () => {
    const bench = await benched("")
    expect(await planOf(bench.world, ASKED)).toEqual({
      kind: "planned",
      plan: {
        build: BuildId.spelled("abc1234"),
        at: `${OUT}/abc1234`,
        compiles: [
          { folder: "macos-arm64", command: compileOf("bun-darwin-arm64", "macos-arm64", "abc1234") },
          { folder: "linux-x64", command: compileOf("bun-linux-x64", "linux-x64", "abc1234") },
        ],
        copies: [
          { from: `${REPO}/next/roles/builder/index.ts`, to: `${OUT}/abc1234/code/roles/builder/index.ts` },
          { from: `${REPO}/next/tools/pr/fixtures.ts`, to: `${OUT}/abc1234/code/tools/pr/fixtures.ts` },
          { from: `${REPO}/next/tools/shelf.ts`, to: `${OUT}/abc1234/code/tools/shelf.ts` },
        ],
      },
    })
  })

  test("a tree with changes under next/ is refused, naming them and --dirty, and nothing runs but git", async () => {
    const bench = await benched(" M next/apps/daemon/src/main.ts\n?? next/tools/new.ts\n")
    const answer = await pack(compiling(bench, null), ASKED)
    expect(answer).toEqual({ kind: "refused", why: "next/ has changes not committed (next/apps/daemon/src/main.ts, next/tools/new.ts): commit them, or build with --dirty" })
    expect(bench.processes.ran().map((one) => one.program)).toEqual(["git"])
    expect(await bench.files.kind(OUT)).toEqual({ kind: "missing" })
  })

  test("with --dirty the same tree builds, and its name ends -dirty", async () => {
    const bench = await benched(" M next/apps/daemon/src/main.ts\n")
    const answer = await planOf(bench.world, { ...ASKED, dirty: true })
    expect(answer.kind === "planned" ? [answer.plan.build, answer.plan.at, answer.plan.compiles[0]!.command.args[4]] : answer).toEqual(["abc1234-dirty", `${OUT}/abc1234-dirty`, 'TEND_BUILT_AS="abc1234-dirty"'])
  })

  test("a checkout git cannot name a commit in is refused in git's words", async () => {
    const bench = await benched("")
    bench.processes.scriptArgs("git", ["rev-parse", "--short", "HEAD"], { kind: "ends", output: said("fatal: not a git repository", 128) })
    expect(await planOf(bench.world, ASKED)).toEqual({ kind: "refused", why: "git rev-parse --short HEAD failed in /checkout: fatal: not a git repository" })
  })
})

describe("what the build command writes", () => {
  test("both files, the code folder and a manifest naming the build and each file's size and sha256", async () => {
    const bench = await benched("")
    const answer = await pack(compiling(bench, null), ASKED)
    const at = `${OUT}/abc1234`
    const files = [
      ["code/roles/builder/index.ts", encoded("export default 1\n")],
      ["code/tools/pr/fixtures.ts", encoded("export const one = 1\n")],
      ["code/tools/shelf.ts", encoded("export default 2\n")],
      ["linux-x64/tend-daemon", compiled("linux-x64")],
      ["macos-arm64/tend-daemon", compiled("macos-arm64")],
    ] as const
    const manifest = { build: BuildId.spelled("abc1234"), files: files.map(([path, bytes]) => ({ path, bytes: bytes.length, sha256: sha256(bytes) })) }
    expect(answer).toEqual({ kind: "packed", at, manifest, failed: [] })
    expect(JSON.parse(new TextDecoder().decode(await bench.files.read(`${at}/manifest.json`)))).toEqual(manifest)
    expect(await bench.files.read(`${at}/code/tools/shelf.ts`)).toEqual(encoded("export default 2\n"))
    expect(await bench.files.kind(`${at}/code/tools/shelf.test.ts`)).toEqual({ kind: "missing" })
  })

  test("a compile that fails leaves the rest built, and is named with its words; the manifest holds only what was written", async () => {
    const bench = await benched("")
    const answer = await pack(compiling(bench, "linux-x64"), ASKED)
    expect(answer.kind === "packed" ? [answer.failed, answer.manifest.files.map((one) => one.path)] : answer).toEqual([
      [{ folder: "linux-x64", why: "could not fetch the linux-x64 runtime" }],
      ["code/roles/builder/index.ts", "code/tools/pr/fixtures.ts", "code/tools/shelf.ts", "macos-arm64/tend-daemon"],
    ])
  })

  test("a build built again starts from an empty folder: nothing of the last one is left in it", async () => {
    const bench = await benched("")
    await bench.files.writeAtomic(`${OUT}/abc1234/code/tools/gone.ts`, encoded("export default 3\n"))
    await pack(compiling(bench, null), ASKED)
    expect(await bench.files.kind(`${OUT}/abc1234/code/tools/gone.ts`)).toEqual({ kind: "missing" })
  })
})
