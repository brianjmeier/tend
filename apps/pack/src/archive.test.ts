import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"

import { realWorld } from "../../../packages/world/src/real"
import { archiveCommand, mtreeOf } from "./index"

const PATH = "/usr/bin:/bin"
const CODE = ["code/roles/builder/index.ts", "code/toolkits/it's here.ts"]
const WRITTEN_LATER = new Date(Date.UTC(2031, 0, 2, 3, 4, 5))
const FOLDERS = ["linux-x64", "code", "code/roles", "code/roles/builder", "code/toolkits"]

let root = ""

const tree = async (at: string): Promise<void> => {
  await mkdir(`${at}/linux-x64`, { recursive: true })
  await writeFile(`${at}/linux-x64/tend-daemon`, "a program")
  await chmod(`${at}/linux-x64/tend-daemon`, 0o700)
  for (const path of CODE) {
    await mkdir(`${at}/${path.slice(0, path.lastIndexOf("/"))}`, { recursive: true })
    await writeFile(`${at}/${path}`, `the file ${path}`)
  }
}

const archived = async (at: string): Promise<Uint8Array> => {
  const output = await realWorld().processes.run({ ...archiveCommand(at, "linux-x64", CODE), env: [["PATH", PATH]] }, null)
  if (output.exit.kind !== "code" || output.exit.code !== 0) throw new Error(new TextDecoder().decode(output.stderr))
  return new Uint8Array(await readFile(`${at}/linux-x64.tar.gz`))
}

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-archive-`)
})

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

describe("the system tar makes an archive from the mtree", () => {
  test("the same files written at different times and with other modes make the same bytes", async () => {
    await tree(`${root}/one`)
    await tree(`${root}/two`)
    await Promise.all(["linux-x64/tend-daemon", ...CODE, ...FOLDERS].map((path) => utimes(`${root}/two/${path}`, WRITTEN_LATER, WRITTEN_LATER)))
    await chmod(`${root}/two/linux-x64/tend-daemon`, 0o755)
    const [one, two] = [await archived(`${root}/one`), await archived(`${root}/two`)]
    expect([one.length > 0, Bun.hash(one) === Bun.hash(two)]).toEqual([true, true])
  })

  test("it holds the program at its top and the code folder beside it, each with its fixed mode, owner and time", async () => {
    await archived(`${root}/one`)
    const listed = Bun.spawnSync(["tar", "-tvzf", `${root}/one/linux-x64.tar.gz`], { env: { PATH, TZ: "UTC" } }).stdout.toString()
    const rows = listed.trim().split("\n").map((line) => line.split(/\s+/))
    expect(rows.map((row) => [row[0], row[2], row.slice(8).join(" ")])).toEqual([
      ["-rwxr-xr-x", "root", "./tend-daemon"],
      ["drwxr-xr-x", "root", "./code/"],
      ["drwxr-xr-x", "root", "./code/roles/"],
      ["drwxr-xr-x", "root", "./code/roles/builder/"],
      ["-rw-r--r--", "root", "./code/roles/builder/index.ts"],
      ["drwxr-xr-x", "root", "./code/toolkits/"],
      ["-rw-r--r--", "root", "./code/toolkits/it's here.ts"],
    ])
    expect(listed).toContain("1970")
    expect(new TextDecoder().decode(mtreeOf("linux-x64", CODE)).startsWith("#mtree\n")).toBe(true)
  })
})
