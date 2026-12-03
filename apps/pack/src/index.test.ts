import { describe, expect, test } from "bun:test"

import { BuildId } from "../../../packages/protocol/src/index"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../packages/world/src/fake"
import { parseCommitId, type CommitId, type Command, type Output, type Processes } from "../../../packages/world/src/index"
import { VERSION_PIN } from "../../../packages/world/src/install"
import { FIXED_DIGEST, scriptedDigest } from "./digest-fixture"
import { filesUnder, mtreeOf, pack, planOf, sdkDigest, SOURCE_FOLDERS, type Asked, type PackWorld } from "./index"
import { RELAY_CARRIED, SDK_FIXTURE, wholeRelay, wholeSdk } from "./sdk-fixture"

const REPO = "/checkout"
const OUT = "/checkout/.cache/tend/build"
const BUN = "/opt/bun/bin/bun"
const ENV = [["PATH", "/usr/bin:/bin"], ["HOME", "/Users/someone"], ["TMPDIR", "/tmp/someone"]] as const
const ASKED: Asked = { repo: REPO, out: OUT, bun: BUN, dirty: false }
const NAME = `${VERSION_PIN}+${FIXED_DIGEST}`
const HEAD = ((): CommitId => {
  const head = parseCommitId("7a3f9c1e5b2d4086a1c3e5f7092b4d6f8a0c2e4b")
  if (typeof head !== "string") throw new Error("the head is no commit")
  return head
})()
const HEAD_ASKED = ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]

const said = (text: string, code = 0): Output => ({ exit: { kind: "code", code }, stdout: new TextEncoder().encode(text), stderr: new TextEncoder().encode(code === 0 ? "" : text) })

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text)

const sha256 = (bytes: Uint8Array): string => new Bun.CryptoHasher("sha256").update(bytes).digest("hex")

const benched = async (porcelain: string): Promise<FakeWorld> => {
  const bench = fakeWorld(FAKE_START)
  for (const [name, value] of ENV) bench.env.set(name, value)
  bench.env.set("SECRET_TOKEN", "never handed on")
  bench.processes.scriptArgs("git", ["status", "--porcelain", "--untracked-files=all", "--", ...SOURCE_FOLDERS], { kind: "ends", output: said(porcelain) })
  await scriptedDigest(bench, REPO, BUN)
  bench.processes.scriptArgs("git", HEAD_ASKED, { kind: "ends", output: said(`${HEAD}\n`) })
  await bench.files.writeAtomic(`${REPO}/roles/builder/index.ts`, encoded("export default 1\n"))
  await bench.files.writeAtomic(`${REPO}/roles/builder/index.test.ts`, encoded("test\n"))
  await bench.files.writeAtomic(`${REPO}/toolkits/shelf.ts`, encoded("export default 2\n"))
  await bench.files.writeAtomic(`${REPO}/toolkits/shelf.test.ts`, encoded("test\n"))
  await bench.files.writeAtomic(`${REPO}/toolkits/pr/fixtures.ts`, encoded("export const one = 1\n"))
  await wholeSdk(bench.files, REPO)
  await wholeRelay(bench.files, REPO)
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

const sdkOf = async (bench: FakeWorld): Promise<string> => {
  const digested = await sdkDigest(bench.files, REPO)
  return digested.kind === "digest" ? digested.digest : digested.why
}

const SDK_SHIPPED = /^code\/(node_modules|packages|tests|tsconfig\.json)/

const SORTED_SDK = [...SDK_FIXTURE].sort()

const RELAY_PATHS = RELAY_CARRIED.map(([path]) => path)

const compileOf = (target: string, folder: string, build: string, sdk: string): Command => ({
  program: BUN,
  args: ["build", "--compile", `--target=${target}`, "--define", `TEND_BUILT_AS=${JSON.stringify(build)}`, "--define", `TEND_SDK_AS=${JSON.stringify(sdk)}`, "--define", `TEND_FROM_AS=${JSON.stringify(HEAD)}`, "--outfile", `${OUT}/${build}/${folder}/tend-daemon`, `${REPO}/apps/daemon/src/tend-daemon.ts`],
  cwd: REPO,
  env: ENV,
  stdin: new Uint8Array(),
})

describe("the build command's plan", () => {
  test("a clean tree is named for its version and source digest and knows the commit it stands on: one compile per machine, each told that commit, and the code folder's files with the tests left out", async () => {
    const bench = await benched("")
    const sdk = await sdkOf(bench)
    expect(await planOf(bench.world, ASKED)).toEqual({
      kind: "planned",
      plan: {
        build: BuildId.spelled(NAME),
        commit: HEAD,
        at: `${OUT}/${NAME}`,
        compiles: [
          { folder: "macos-arm64", command: compileOf("bun-darwin-arm64", "macos-arm64", NAME, sdk) },
          { folder: "linux-x64", command: compileOf("bun-linux-x64", "linux-x64", NAME, sdk) },
        ],
        copies: [
          { from: `${REPO}/roles/builder/index.ts`, to: `${OUT}/${NAME}/code/roles/builder/index.ts` },
          { from: `${REPO}/toolkits/pr/fixtures.ts`, to: `${OUT}/${NAME}/code/toolkits/pr/fixtures.ts` },
          { from: `${REPO}/toolkits/shelf.ts`, to: `${OUT}/${NAME}/code/toolkits/shelf.ts` },
          ...SORTED_SDK.map((path) => ({ from: `${REPO}/${path}`, to: `${OUT}/${NAME}/code/${path}` })),
          ...RELAY_PATHS.map((path) => ({ from: `${REPO}/${path}`, to: `${OUT}/${NAME}/code/${path}` })),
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

  test("the SDK your folder tests against is carried in the code folder laid out as in the tree: its sources without their tests, the tsconfig, the declarations and licences of the type packages, the least of TypeScript that type-checks, and the examples with their own tests but not the tests of the folder or one that reaches into the daemon; the digest of what is carried is compiled into each daemon", async () => {
    const bench = await benched("")
    const added = ["packages/tend/src/testing/index.ts", "packages/protocol/src/cases.json", "node_modules/@types/node/ts5.6/index.d.ts", "node_modules/@types/node/LICENSE", "node_modules/typescript/ThirdPartyNoticeText.txt", "node_modules/typescript/lib/lib.es2022.full.d.ts", "tests/own/toolkits/notes/index.ts", "tests/own/toolkits/notes/index.test.ts", "tests/own/roles/greeter.ts", "tests/own/toolkits/follow-ups/notes.md"]
    const left = ["packages/tend/src/tend.test.ts", "packages/view/src/index.ts", "node_modules/bun-types/docs/api.md", "node_modules/typescript/README.md", "node_modules/typescript/lib/typescript.js", "node_modules/typescript/lib/tsserver.js", "node_modules/typescript/lib/de/diagnosticMessages.generated.json", "apps/daemon/src/main.ts", "tests/own/index.test.ts", "tests/own/readme.test.ts", "tests/own/toolkits/approval/index.test.ts", "tests/acceptance/code/roles/builder.ts"]
    for (const path of [...added, ...left]) await bench.files.writeAtomic(`${REPO}/${path}`, encoded(`${path}\n`))
    const carried = [...SDK_FIXTURE, ...added]
    const answer = await planOf(bench.world, ASKED)
    const at = `${OUT}/${NAME}`
    const sdk = await sdkOf(bench)
    expect(answer.kind === "planned" ? [answer.plan.copies.filter((copy) => !/\/code\/(roles|toolkits|apps)\//.test(copy.to)), answer.plan.compiles.map((one) => one.command)] : answer).toEqual([
      [...carried].sort().map((path) => ({ from: `${REPO}/${path}`, to: `${at}/code/${path}` })),
      [compileOf("bun-darwin-arm64", "macos-arm64", NAME, sdk), compileOf("bun-linux-x64", "linux-x64", NAME, sdk)],
    ])
  })

  test.each([
    ["a type package with no package.json", "node_modules/@types/node/package.json", "/checkout/node_modules/@types/node holds no package.json as a plain file, so the SDK cannot be carried whole"],
    ["a type package with no declarations", "node_modules/undici-types/index.d.ts", "/checkout/node_modules/undici-types holds no .d.ts as a plain file, so the SDK cannot be carried whole"],
    ["TypeScript without its compiler", "node_modules/typescript/lib/tsc.js", "/checkout/node_modules/typescript holds no lib/tsc.js as a plain file, so the SDK cannot be carried whole"],
    ["TypeScript without its licence", "node_modules/typescript/LICENSE.txt", "/checkout/node_modules/typescript holds no LICENSE.txt as a plain file, so the SDK cannot be carried whole"],
    ["an SDK source folder with no source", "packages/world/src/index.ts", "/checkout/packages/world/src holds no TypeScript source as a plain file, so the SDK cannot be carried whole"],
    ["no tsconfig.json", "tsconfig.json", "/checkout/tsconfig.json is not a plain file, so the SDK cannot be carried whole"],
    ["examples with no README", "tests/own/README.md", "/checkout/tests/own holds no README.md as a plain file, so the SDK cannot be carried whole"],
  ])("%s is refused in words before anything compiles", async (_named, gone, why) => {
    const bench = await benched("")
    await bench.files.remove(`${REPO}/${gone}`)
    expect(await pack(compiling(bench, null), ASKED)).toEqual({ kind: "refused", why })
    expect(bench.processes.ran().map((one) => one.program).filter((program) => program === BUN || program === "tar")).toEqual([BUN])
  })

  test("a type package that is a link and not a folder of plain files is refused, as its files would not be carried", async () => {
    const bench = await benched("")
    await bench.files.remove(`${REPO}/node_modules/bun-types`)
    await bench.files.symlink("/elsewhere/bun-types", `${REPO}/node_modules/bun-types`)
    expect(await planOf(bench.world, ASKED)).toEqual({ kind: "refused", why: "/checkout/node_modules/bun-types holds no package.json and no .d.ts as a plain file, so the SDK cannot be carried whole" })
  })

  test("the SDK's digest is of what is carried alone: a file left out does not move it, and one byte of a carried file does", async () => {
    const bench = await benched("")
    await bench.files.writeAtomic(`${REPO}/tsconfig.json`, encoded("{}\n"))
    await bench.files.writeAtomic(`${REPO}/packages/tend/src/index.ts`, encoded("export const one = 1\n"))
    const first = await sdkOf(bench)
    await bench.files.writeAtomic(`${REPO}/packages/tend/src/index.test.ts`, encoded("test\n"))
    await bench.files.writeAtomic(`${REPO}/packages/view/src/index.ts`, encoded("export const two = 2\n"))
    const unmoved = await sdkOf(bench)
    await bench.files.writeAtomic(`${REPO}/packages/tend/src/index.ts`, encoded("export const one = 2\n"))
    expect([unmoved, await sdkOf(bench)]).toEqual([first, expect.not.stringMatching(first)])
  })

  test("the code folder carries the relay's program, the files its main file imports, and no other file of the relay: its Worker, its tests and its README stay behind, and what it imports from the SDK is carried once", async () => {
    const bench = await benched("")
    const answer = await planOf(bench.world, ASKED)
    const carried = answer.kind === "planned" ? answer.plan.copies.map((copy) => copy.to.slice(`${OUT}/${NAME}/code/`.length)) : []
    expect([carried.filter((path) => path.startsWith("apps/")), carried.length - new Set(carried).size]).toEqual([RELAY_PATHS, 0])
  })

  test.each([
    ["a package", 'import { Effect } from "effect"\n', "the relay's apps/relay/src/core.ts imports effect, which is not a file of Tend's repository, so the relay cannot be carried with nothing installed"],
    ["a file that is not there", 'import { gone } from "./gone"\n', "the relay's apps/relay/src/core.ts imports ./gone, which is no file, so the relay cannot be carried"],
  ])("a relay that imports %s is refused in words before anything compiles", async (_named, text, why) => {
    const bench = await benched("")
    await bench.files.writeAtomic(`${REPO}/apps/relay/src/core.ts`, encoded(text))
    expect(await pack(compiling(bench, null), ASKED)).toEqual({ kind: "refused", why })
  })

  test("a checkout whose head git cannot name as a commit is refused in git's words before anything compiles", async () => {
    const bench = await benched("")
    bench.processes.scriptArgs("git", HEAD_ASKED, { kind: "ends", output: said("fatal: needed a single revision", 128) })
    expect(await pack(compiling(bench, null), ASKED)).toEqual({ kind: "refused", why: "git rev-parse --verify --quiet HEAD^{commit} failed in /checkout: fatal: needed a single revision" })
    expect(bench.processes.ran().map((one) => one.program).filter((program) => program === BUN || program === "tar")).toEqual([])
  })

  test("a checkout git cannot name a tree in is refused in git's words", async () => {
    const bench = await benched("")
    bench.processes.scriptArgs("git", ["write-tree"], { kind: "ends", output: said("fatal: not a git repository", 128) })
    expect(await planOf(bench.world, ASKED)).toEqual({ kind: "refused", why: "git write-tree failed in /checkout: fatal: not a git repository" })
  })
})

describe("what the build command writes", () => {
  test("both files, the code folder and a manifest naming the build, the commit it was made from, and each file's size and sha256", async () => {
    const bench = await benched("")
    const answer = await pack(compiling(bench, null), ASKED)
    const at = `${OUT}/${NAME}`
    const listed: readonly (readonly [string, Uint8Array])[] = [
      ["code/roles/builder/index.ts", encoded("export default 1\n")],
      ["code/toolkits/pr/fixtures.ts", encoded("export const one = 1\n")],
      ["code/toolkits/shelf.ts", encoded("export default 2\n")],
      ...SDK_FIXTURE.map((path): readonly [string, Uint8Array] => [`code/${path}`, encoded(`${path}\n`)]),
      ...RELAY_CARRIED.map(([path, text]): readonly [string, Uint8Array] => [`code/${path}`, encoded(text)]),
      ["linux-x64/tend-daemon", compiled("linux-x64")],
      ["macos-arm64/tend-daemon", compiled("macos-arm64")],
    ]
    const files = [...listed].sort(([one], [other]) => one.localeCompare(other))
    const archives = await Promise.all(["linux-x64", "macos-arm64"].map(async (system) => {
      const bytes = await bench.files.read(`${at}/${system}.tar.gz`)
      return { system, path: `${system}.tar.gz`, bytes: bytes.length, sha256: sha256(bytes) }
    }))
    const manifest = { build: BuildId.spelled(NAME), commit: HEAD, files:files.map(([path, bytes]) => ({ path, bytes: bytes.length, sha256: sha256(bytes) })), archives }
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
    expect(new TextDecoder().decode(tars[0]!.stdin).split("\n").filter((line) => !/^\.\/code\/(node_modules|packages|tests|tsconfig\.json)/.test(line)).join("\n")).toBe([
      "#mtree",
      "./tend-daemon type=file mode=0755 uid=0 gid=0 uname=root gname=root time=0.0 contents=macos-arm64/tend-daemon",
      "./code type=dir mode=0755 uid=0 gid=0 uname=root gname=root time=0.0",
      "./code/apps type=dir mode=0755 uid=0 gid=0 uname=root gname=root time=0.0",
      "./code/apps/relay type=dir mode=0755 uid=0 gid=0 uname=root gname=root time=0.0",
      "./code/apps/relay/src type=dir mode=0755 uid=0 gid=0 uname=root gname=root time=0.0",
      ...RELAY_PATHS.map((path) => `./code/${path} type=file mode=0644 uid=0 gid=0 uname=root gname=root time=0.0 contents=code/${path}`),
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
    expect(answer.kind === "packed" ? [answer.failed, answer.manifest.files.map((one) => one.path).filter((path) => !SDK_SHIPPED.test(path))] : answer).toEqual([
      [{ folder: "linux-x64", why: "could not fetch the linux-x64 runtime" }],
      [...RELAY_PATHS.map((path) => `code/${path}`), "code/roles/builder/index.ts", "code/toolkits/pr/fixtures.ts", "code/toolkits/shelf.ts", "macos-arm64/tend-daemon"],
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
