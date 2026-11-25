import { describe, expect, test } from "bun:test"

import { BuildId } from "../../../packages/protocol/src/index"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../packages/world/src/fake"
import type { Command, Output, Processes } from "../../../packages/world/src/index"
import { VERSION_PIN } from "../../../packages/world/src/install"
import { FIXED_DIGEST, scriptedDigest } from "./digest-fixture"
import { filesUnder, mtreeOf, pack, planOf, sdkDigest, SOURCE_FOLDERS, type Asked, type PackWorld } from "./index"

const REPO = "/checkout"
const OUT = "/checkout/.cache/gardens/build"
const BUN = "/opt/bun/bin/bun"
const ENV = [["PATH", "/usr/bin:/bin"], ["HOME", "/Users/someone"], ["TMPDIR", "/tmp/someone"]] as const
const ASKED: Asked = { repo: REPO, out: OUT, bun: BUN, dirty: false }
const NAME = `${VERSION_PIN}+${FIXED_DIGEST}`

const said = (text: string, code = 0): Output => ({ exit: { kind: "code", code }, stdout: new TextEncoder().encode(text), stderr: new TextEncoder().encode(code === 0 ? "" : text) })

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text)

const sha256 = (bytes: Uint8Array): string => new Bun.CryptoHasher("sha256").update(bytes).digest("hex")

const benched = async (porcelain: string): Promise<FakeWorld> => {
  const bench = fakeWorld(FAKE_START)
  for (const [name, value] of ENV) bench.env.set(name, value)
  bench.env.set("SECRET_TOKEN", "never handed on")
  bench.processes.scriptArgs("git", ["status", "--porcelain", "--untracked-files=all", "--", ...SOURCE_FOLDERS], { kind: "ends", output: said(porcelain) })
  await scriptedDigest(bench, REPO, BUN)
  await bench.files.writeAtomic(`${REPO}/roles/builder/index.ts`, encoded("export default 1\n"))
  await bench.files.writeAtomic(`${REPO}/roles/builder/index.test.ts`, encoded("test\n"))
  await bench.files.writeAtomic(`${REPO}/toolkits/shelf.ts`, encoded("export default 2\n"))
  await bench.files.writeAtomic(`${REPO}/toolkits/shelf.test.ts`, encoded("test\n"))
  await bench.files.writeAtomic(`${REPO}/toolkits/pr/fixtures.ts`, encoded("export const one = 1\n"))
  return bench
}

const compiled = (folder: string): Uint8Array => encoded(`a compiled tend-daemon for ${folder}`)

const archived = (stdin: Uint8Array): Uint8Array => encoded(`an archive of\n${new TextDecoder().decode(stdin)}`)

const tars: Command[] = []

const compiling = (bench: FakeWorld, failing: string | null, tarFails = false): PackWorld => {
  tars.splice(0)
  const processes: Processes = {
    ...bench.processes,
    run: async (cmd: Command, signal) => {
      if (cmd.program === "tar") {
        tars.push(cmd)
        if (tarFails) return said("tar: could not write", 1)
        await bench.files.writeAtomic(cmd.args[cmd.args.indexOf("-czf") + 1]!, archived(cmd.stdin))
        return said("")
      }
      if (cmd.program !== BUN || cmd.args[0] === "--version") return bench.processes.run(cmd, signal)
      const outfile = cmd.args[cmd.args.indexOf("--outfile") + 1]!
      const folder = outfile.split("/").at(-2)!
      if (folder === failing) return said(`could not fetch the ${folder} runtime`, 1)
      await bench.files.writeProgram(outfile, compiled(folder))
      return said("")
    },
  }
  return { files: bench.files, processes, env: bench.env }
}

const NO_SDK = new Bun.CryptoHasher("sha256").digest("hex")

const compileOf = (target: string, folder: string, build: string, sdk: string): Command => ({
  program: BUN,
  args: ["build", "--compile", `--target=${target}`, "--define", `TEND_BUILT_AS=${JSON.stringify(build)}`, "--define", `TEND_SDK_AS=${JSON.stringify(sdk)}`, "--outfile", `${OUT}/${build}/${folder}/tend-daemon`, `${REPO}/apps/daemon/src/tend-daemon.ts`],
  cwd: REPO,
  env: ENV,
  stdin: new Uint8Array(),
})

describe("the build command's plan", () => {
  test("a clean tree is named for its version and source digest: one compile per machine, and the code folder's files with the tests left out", async () => {
    const bench = await benched("")
    expect(await planOf(bench.world, ASKED)).toEqual({
      kind: "planned",
      plan: {
        build: BuildId.spelled(NAME),
        at: `${OUT}/${NAME}`,
        compiles: [
          { folder: "macos-arm64", command: compileOf("bun-darwin-arm64", "macos-arm64", NAME, NO_SDK) },
          { folder: "linux-x64", command: compileOf("bun-linux-x64", "linux-x64", NAME, NO_SDK) },
        ],
        copies: [
          { from: `${REPO}/roles/builder/index.ts`, to: `${OUT}/${NAME}/code/roles/builder/index.ts` },
          { from: `${REPO}/toolkits/pr/fixtures.ts`, to: `${OUT}/${NAME}/code/toolkits/pr/fixtures.ts` },
          { from: `${REPO}/toolkits/shelf.ts`, to: `${OUT}/${NAME}/code/toolkits/shelf.ts` },
        ],
      },
    })
  })

  test("a tree with changes in its source is refused, naming them and --dirty, and nothing runs but git", async () => {
    const bench = await benched(" M apps/daemon/src/main.ts\n?? toolkits/new.ts\n")
    const answer = await pack(compiling(bench, null), ASKED)
    expect(answer).toEqual({ kind: "refused", why: "The source has changes not committed (apps/daemon/src/main.ts, toolkits/new.ts): commit them, or build with --dirty" })
    expect(bench.processes.ran().map((one) => one.program)).toEqual(["git"])
    expect(await bench.files.kind(OUT)).toEqual({ kind: "missing" })
  })

  test("with --dirty the same tree builds, and its name ends -dirty", async () => {
    const bench = await benched(" M apps/daemon/src/main.ts\n")
    const answer = await planOf(bench.world, { ...ASKED, dirty: true })
    expect(answer.kind === "planned" ? [answer.plan.build, answer.plan.at, answer.plan.compiles[0]!.command.args[4]] : answer).toEqual([`${NAME}-dirty`, `${OUT}/${NAME}-dirty`, `TEND_BUILT_AS="${NAME}-dirty"`])
  })

  test("the SDK your folder tests against is carried in the code folder laid out as in the tree: its sources without their tests, the tsconfig, and the declarations of the type packages; the digest of what is carried is compiled into each daemon", async () => {
    const bench = await benched("")
    const carried = ["tsconfig.json", "packages/tend/src/index.ts", "packages/tend/src/testing/index.ts", "packages/protocol/src/cases.json", "packages/world/src/index.ts", "node_modules/@types/bun/index.d.ts", "node_modules/@types/bun/package.json", "node_modules/bun-types/index.d.ts", "node_modules/@types/node/ts5.6/index.d.ts", "node_modules/undici-types/index.d.ts"]
    const left = ["packages/tend/src/tend.test.ts", "packages/view/src/index.ts", "node_modules/bun-types/docs/api.md", "node_modules/typescript/lib/lib.d.ts", "apps/daemon/src/main.ts"]
    for (const path of [...carried, ...left]) await bench.files.writeAtomic(`${REPO}/${path}`, encoded(`${path}\n`))
    const answer = await planOf(bench.world, ASKED)
    const at = `${OUT}/${NAME}`
    const sdk = await sdkDigest(bench.files, REPO)
    expect(answer.kind === "planned" ? [answer.plan.copies.filter((copy) => !/\/(roles|toolkits)\//.test(copy.to)), answer.plan.compiles.map((one) => one.command)] : answer).toEqual([
      [...carried].sort().map((path) => ({ from: `${REPO}/${path}`, to: `${at}/code/${path}` })),
      [compileOf("bun-darwin-arm64", "macos-arm64", NAME, sdk), compileOf("bun-linux-x64", "linux-x64", NAME, sdk)],
    ])
    expect(sdk).not.toBe(NO_SDK)
  })

  test("the SDK's digest is of what is carried alone: a file left out does not move it, and one byte of a carried file does", async () => {
    const bench = await benched("")
    await bench.files.writeAtomic(`${REPO}/tsconfig.json`, encoded("{}\n"))
    await bench.files.writeAtomic(`${REPO}/packages/tend/src/index.ts`, encoded("export const one = 1\n"))
    const first = await sdkDigest(bench.files, REPO)
    await bench.files.writeAtomic(`${REPO}/packages/tend/src/index.test.ts`, encoded("test\n"))
    await bench.files.writeAtomic(`${REPO}/packages/view/src/index.ts`, encoded("export const two = 2\n"))
    const unmoved = await sdkDigest(bench.files, REPO)
    await bench.files.writeAtomic(`${REPO}/packages/tend/src/index.ts`, encoded("export const one = 2\n"))
    expect([unmoved, await sdkDigest(bench.files, REPO)]).toEqual([first, expect.not.stringMatching(first)])
  })

  test("a checkout git cannot name a tree in is refused in git's words", async () => {
    const bench = await benched("")
    bench.processes.scriptArgs("git", ["write-tree"], { kind: "ends", output: said("fatal: not a git repository", 128) })
    expect(await planOf(bench.world, ASKED)).toEqual({ kind: "refused", why: "git write-tree failed in /checkout: fatal: not a git repository" })
  })
})

describe("what the build command writes", () => {
  test("both files, the code folder and a manifest naming the build and each file's size and sha256", async () => {
    const bench = await benched("")
    const answer = await pack(compiling(bench, null), ASKED)
    const at = `${OUT}/${NAME}`
    const files = [
      ["code/roles/builder/index.ts", encoded("export default 1\n")],
      ["code/toolkits/pr/fixtures.ts", encoded("export const one = 1\n")],
      ["code/toolkits/shelf.ts", encoded("export default 2\n")],
      ["linux-x64/tend-daemon", compiled("linux-x64")],
      ["macos-arm64/tend-daemon", compiled("macos-arm64")],
    ] as const
    const archives = await Promise.all(["linux-x64", "macos-arm64"].map(async (system) => {
      const bytes = await bench.files.read(`${at}/${system}.tar.gz`)
      return { system, path: `${system}.tar.gz`, bytes: bytes.length, sha256: sha256(bytes) }
    }))
    const manifest = { build: BuildId.spelled(NAME), files: files.map(([path, bytes]) => ({ path, bytes: bytes.length, sha256: sha256(bytes) })), archives }
    expect(answer).toEqual({ kind: "packed", at, manifest, failed: [] })
    expect(JSON.parse(new TextDecoder().decode(await bench.files.read(`${at}/manifest.json`)))).toEqual(manifest)
    expect(await bench.files.read(`${at}/code/toolkits/shelf.ts`)).toEqual(encoded("export default 2\n"))
    expect(await bench.files.kind(`${at}/code/toolkits/shelf.test.ts`)).toEqual({ kind: "missing" })
  })

  test("each system's archive is made by the system tar from the build folder, reading an mtree of the program and the code folder with every owner, time and mode fixed, and gzip told to write no time", async () => {
    const bench = await benched("")
    await pack(compiling(bench, null), ASKED)
    const at = `${OUT}/${NAME}`
    expect(tars.map((one) => [one.args, one.cwd, one.env])).toEqual(["macos-arm64", "linux-x64"].map((system) => [["--format", "ustar", "--options", "gzip:!timestamp", "-czf", `${at}/${system}.tar.gz`, "@-"], at, ENV]))
    expect(new TextDecoder().decode(tars[0]!.stdin)).toBe([
      "#mtree",
      "./tend-daemon type=file mode=0755 uid=0 gid=0 uname=root gname=root time=0.0 contents=macos-arm64/tend-daemon",
      "./code type=dir mode=0755 uid=0 gid=0 uname=root gname=root time=0.0",
      "./code/roles type=dir mode=0755 uid=0 gid=0 uname=root gname=root time=0.0",
      "./code/roles/builder type=dir mode=0755 uid=0 gid=0 uname=root gname=root time=0.0",
      "./code/roles/builder/index.ts type=file mode=0644 uid=0 gid=0 uname=root gname=root time=0.0 contents=code/roles/builder/index.ts",
      "./code/toolkits type=dir mode=0755 uid=0 gid=0 uname=root gname=root time=0.0",
      "./code/toolkits/pr type=dir mode=0755 uid=0 gid=0 uname=root gname=root time=0.0",
      "./code/toolkits/pr/fixtures.ts type=file mode=0644 uid=0 gid=0 uname=root gname=root time=0.0 contents=code/toolkits/pr/fixtures.ts",
      "./code/toolkits/shelf.ts type=file mode=0644 uid=0 gid=0 uname=root gname=root time=0.0 contents=code/toolkits/shelf.ts",
      "",
    ].join("\n"))
  })

  test("an mtree name holding anything but letters, digits and ._/+- is written as octal escapes, so a space or a quote cannot split it", () => {
    expect(new TextDecoder().decode(mtreeOf("linux-x64", ["code/toolkits/it's here.ts"]))).toContain("./code/toolkits/it\\047s\\040here.ts type=file mode=0644 uid=0 gid=0 uname=root gname=root time=0.0 contents=code/toolkits/it\\047s\\040here.ts")
  })

  test("an archive tar cannot make is named with tar's words, and only the archives made are listed", async () => {
    const bench = await benched("")
    const answer = await pack(compiling(bench, "linux-x64", true), ASKED)
    expect(answer.kind === "packed" ? [answer.failed, answer.manifest.archives] : answer).toEqual([
      [{ folder: "linux-x64", why: "could not fetch the linux-x64 runtime" }, { folder: "macos-arm64", why: "its archive was not made: tar: could not write" }],
      [],
    ])
  })

  test("a compile that fails leaves the rest built, and is named with its words; the manifest holds only what was written", async () => {
    const bench = await benched("")
    const answer = await pack(compiling(bench, "linux-x64"), ASKED)
    expect(answer.kind === "packed" ? [answer.failed, answer.manifest.files.map((one) => one.path)] : answer).toEqual([
      [{ folder: "linux-x64", why: "could not fetch the linux-x64 runtime" }],
      ["code/roles/builder/index.ts", "code/toolkits/pr/fixtures.ts", "code/toolkits/shelf.ts", "macos-arm64/tend-daemon"],
    ])
  })

  test("a build built again starts from an empty folder: nothing of the last one is left in it", async () => {
    const bench = await benched("")
    await bench.files.writeAtomic(`${OUT}/${NAME}/code/toolkits/gone.ts`, encoded("export default 3\n"))
    await pack(compiling(bench, null), ASKED)
    expect(await bench.files.kind(`${OUT}/${NAME}/code/toolkits/gone.ts`)).toEqual({ kind: "missing" })
  })
})

describe("the files under a folder", () => {
  test("every file at any depth that the filter keeps, and no folder", async () => {
    const bench = fakeWorld(FAKE_START)
    for (const path of ["/w/a.ts", "/w/a.test.ts", "/w/deep/b.ts", "/w/deep/deeper/c.test.ts"]) await bench.files.writeAtomic(path, encoded("x\n"))
    const kept = await filesUnder(bench.files, "/w", (path) => !path.endsWith(".test.ts"))
    const all = await filesUnder(bench.files, "/w", () => true)
    expect([[...kept].sort(), [...all].sort()]).toEqual([["/w/a.ts", "/w/deep/b.ts"], ["/w/a.test.ts", "/w/a.ts", "/w/deep/b.ts", "/w/deep/deeper/c.test.ts"]])
  })
})
