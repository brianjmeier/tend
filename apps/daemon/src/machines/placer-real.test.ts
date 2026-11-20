import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"

import { archiveCommand } from "../../../pack/src/index"
import { fakePipe } from "../../../../packages/pipe/src/fake"
import type { Pipe } from "../../../../packages/pipe/src/index"
import { sshPipe } from "../../../../packages/pipe/src/ssh"
import { standInSsh } from "../../../../packages/pipe/src/stand-in-ssh"
import { BuildId } from "../../../../packages/protocol/src/index"
import type { MachineId } from "../../../../packages/world/src/index"
import { realWorld } from "../../../../packages/world/src/real"
import { placer, type Ships } from "./placer"
import { shellWord } from "./start"

const devbox = "devbox" as MachineId
const BUILD = BuildId.spelled("home-1")
const world = realWorld()

let root = ""
let home = ""
let ships: Ships = { folder: "", build: BUILD, archives: [] }
let handed = 0

const sha256 = (bytes: Uint8Array): string => new Bun.CryptoHasher("sha256").update(bytes).digest("hex")

const shellTo = (alias: string): Pipe => {
  const pipe = sshPipe(world, { ssh: `${root}/ssh`, host: () => alias, remote: [] })
  return { ...pipe, hand: (machine, bytes, path, signal) => { handed += 1; return pipe.hand(machine, bytes, path, signal) } }
}

const placed = (with_: Ships, alias: string) => placer({ files: world.files, ships: with_, shell: shellTo, lanes: () => () => fakePipe() })(devbox, alias)

const ready = (reached: ReturnType<typeof placed>) => reached.ready(() => {}, new AbortController().signal)

const exists = (path: string): Promise<boolean> => stat(path).then(() => true, () => false)

const modeOf = async (path: string): Promise<number> => (await stat(path)).mode & 0o777

beforeAll(async () => {
  root = await mkdtemp("/tmp/tend-placer-")
  home = `${root}/it's here`
  await mkdir(home)
  const at = `${root}/ships`
  await mkdir(`${at}/linux-x64`, { recursive: true })
  await mkdir(`${at}/code/roles`, { recursive: true })
  await writeFile(`${at}/linux-x64/tend-daemon`, "#!/bin/sh\necho placed\n")
  await writeFile(`${at}/code/roles/one.ts`, "export default 1\n")
  const made = await world.processes.run({ ...archiveCommand(at, "linux-x64", ["code/roles/one.ts"]), env: [["PATH", "/usr/bin:/bin"]] }, null)
  if (made.exit.kind !== "code" || made.exit.code !== 0) throw new Error(new TextDecoder().decode(made.stderr))
  const bytes = new Uint8Array(await readFile(`${at}/linux-x64.tar.gz`))
  ships = { folder: at, build: BUILD, archives: [{ system: "linux-x64", path: "linux-x64.tar.gz", bytes: bytes.length, sha256: sha256(bytes) }] }
  const as = (path: string): string => `HOME=${shellWord(home)} PATH=${path} exec /bin/sh -c "$command"`
  await mkdir(`${root}/linux`)
  await writeFile(`${root}/linux/uname`, "#!/bin/sh\nprintf 'Linux x86_64\\n'\n")
  await chmod(`${root}/linux/uname`, 0o755)
  const linux = (path: string): string => as(`${shellWord(`${root}/linux`)}:${path}`)
  await writeFile(`${root}/ssh`, standInSsh({ "tend-sha256sum": linux("/sbin:/usr/bin:/bin"), "tend-shasum": linux("/usr/bin:/bin"), "tend-mac": as("/usr/bin:/bin") }))
  await chmod(`${root}/ssh`, 0o755)
})

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

describe("placing over the real ssh pipe, through a stand-in ssh, onto a home with a space and a quote in it", () => {
  const ROOT = (): string => `${home}/.local/lib/dev.tend`

  test("the archive is handed, checked with sha256sum, unpacked owner-only, marked with its sha256, and nothing else is left beside the place", async () => {
    handed = 0
    const answer = await ready(placed(ships, "tend-sha256sum"))
    const folder = `${ROOT()}/home-1`
    expect(answer).toEqual({ kind: "ready", far: { helper: [`${folder}/tend-daemon`, "helper"], daemon: [`${folder}/tend-daemon`, "--under", `${home}/.local/share/dev.tend`, "--code", `${folder}/code`], log: `${ROOT()}/daemon.log` } })
    expect([handed, (await readdir(ROOT())).sort(), (await readdir(folder)).sort()]).toEqual([1, ["home-1"], ["code", "placed", "tend-daemon"]])
    expect([await modeOf(`${folder}/tend-daemon`), await modeOf(`${folder}/code/roles/one.ts`), (await readFile(`${folder}/placed`, "utf8")).trim()]).toEqual([0o700, 0o600, ships.archives[0]!.sha256])
    expect(Bun.spawnSync([`${folder}/tend-daemon`]).stdout.toString()).toBe("placed\n")
  })

  test("a place that already holds the build is sent nothing", async () => {
    handed = 0
    expect([(await ready(placed(ships, "tend-sha256sum"))).kind, handed]).toEqual(["ready", 0])
  })

  test("a machine with shasum and no sha256sum checks with shasum, and a place marked with another sha256 is placed again", async () => {
    await writeFile(`${ROOT()}/home-1/placed`, `${"0".repeat(64)}\n`)
    handed = 0
    expect([(await ready(placed(ships, "tend-shasum"))).kind, handed, (await readFile(`${ROOT()}/home-1/placed`, "utf8")).trim()]).toEqual(["ready", 1, ships.archives[0]!.sha256])
  })

  test("an archive whose sha256 does not match is refused there: the archive is removed and nothing is moved into place", async () => {
    const wrong: Ships = { ...ships, build: BuildId.spelled("home-2"), archives: [{ ...ships.archives[0]!, sha256: "f".repeat(64) }] }
    const answer = await ready(placed(wrong, "tend-sha256sum"))
    expect(answer.kind === "refused" ? answer.why : answer.kind).toContain(`where the machine you sit at sent ${"f".repeat(64)}`)
    expect((await readdir(ROOT())).sort()).toEqual(["home-1"])
  })

  test("once linked, every other build folder is removed and the log and Home's build are kept", async () => {
    await mkdir(`${ROOT()}/old-1/code`, { recursive: true })
    await mkdir(`${ROOT()}/it's old/code`, { recursive: true })
    await writeFile(`${ROOT()}/daemon.log`, "kept\n")
    const reached = placed(ships, "tend-sha256sum")
    await ready(reached)
    expect(await reached.linked(new AbortController().signal)).toEqual({ kind: "done" })
    expect([(await readdir(ROOT())).sort(), await exists(`${ROOT()}/home-1/tend-daemon`)]).toEqual([["daemon.log", "home-1"], true])
  })

  test("this Mac, asked as it is, is refused for want of a macOS archive, naming its system", async () => {
    const answer = await ready(placed(ships, "tend-mac"))
    expect(answer).toEqual({ kind: "refused", why: "devbox runs Darwin arm64, and the machine you sit at has Tend for linux-x64 only" })
  })
})
