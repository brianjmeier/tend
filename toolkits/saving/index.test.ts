import { describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"

import { defineRole, done, refused, type RoleId, type YourFolder } from "tend"
import { FAKE_SDK, garden } from "tend/testing"

import { FAKE_PROGRAM } from "../../packages/world/src/fake"
import saving, { HANDED, namings, NO_FOLDER, READING, testLine, typeCheckLine } from "./index"

const saver = defineRole({ id: "saver", tools: ["saving.where"], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" } })

const FOLDER = "/Users/someone/My Tend"

const asked = async (yours: YourFolder) => {
  const g = garden({ toolkits: [saving], roles: [saver] })
  g.folder(yours)
  return g.wear("saver").call("saving.where", {})
}

const EXAMPLES = {
  folder: `${FAKE_SDK}/tests/own`,
  readme: `${FAKE_SDK}/tests/own/README.md`,
  typeCheck: `BUN_BE_BUN=1 '${FAKE_PROGRAM}' '${FAKE_SDK}/node_modules/typescript/lib/tsc.js' -p '${FAKE_SDK}/tests/own'`,
  test: `cd '${FAKE_SDK}/tests/own' && BUN_BE_BUN=1 '${FAKE_PROGRAM}' test`,
}

describe("saving.where answers where what is saved goes on this machine, and the lines that check it", () => {
  test("a loaded folder is answered with Settings' notes, what it holds, the two lines with this machine's program and SDK, and the examples the app carries", async () => {
    const answer = await asked({ kind: "current", from: "here", folder: FOLDER, notes: ["your tsconfig.json does not extend ./.tend/sdk/tsconfig.json"], roles: ["lighter" as RoleId], toolkits: ["Lamp"] })
    expect(answer).toEqual(
      done("here", {
        folder: FOLDER,
        state: { kind: "loaded", notes: ["your tsconfig.json does not extend ./.tend/sdk/tsconfig.json"], toolkits: ["Lamp"], roles: ["lighter"] },
        namesThisGarden: [],
        typeCheck: `BUN_BE_BUN=1 '${FAKE_PROGRAM}' '${FAKE_SDK}/node_modules/typescript/lib/tsc.js' -p '${FOLDER}'`,
        test: `cd '${FOLDER}' && BUN_BE_BUN=1 '${FAKE_PROGRAM}' test`,
        examples: EXAMPLES,
      }),
    )
  })

  test("a folder the daemon refused is answered with why, and the lines still check it", async () => {
    const answer = await asked({ kind: "refused", from: "here", folder: FOLDER, why: "toolkits/lamp.ts: no tool", roles: [], toolkits: [], shipped: { roles: [], toolkits: [] } })
    expect(answer).toMatchObject(done("here", { folder: FOLDER, state: { kind: "refused", why: "toolkits/lamp.ts: no tool" }, typeCheck: typeCheckLine(FAKE_PROGRAM, FAKE_SDK, FOLDER) }))
  })

  test("a folder still being read says to ask again", async () => {
    expect(await asked({ kind: "loading", from: "here", folder: FOLDER })).toMatchObject(done("here", { state: { kind: "reading", words: READING } }))
  })

  test("no folder named here, and a folder handed from the machine the person sits at, are refused in words that say what to tell the person", async () => {
    expect([await asked({ kind: "unnamed", from: "here" }), await asked({ kind: "current", from: "handed", folder: "/home/you/.local/lib/dev.tend/b1/own/Hx7Qa2Lm9P", notes: [], roles: [], toolkits: [] })]).toEqual([refused("invalid", NO_FOLDER), refused("denied", HANDED)])
  })

  test("a file under the folder's toolkits or roles that still names a Tendy of this garden, its folder, the SDK or the home folder is answered with the words it names; prose that only holds a name inside a word is not", async () => {
    const g = garden({ toolkits: [saving], roles: [saver] })
    g.folder({ kind: "current", from: "here", folder: FOLDER, notes: [], roles: [], toolkits: [] })
    const tend = g.wear("saver")
    const name = g.roster.roster().entries.find((entry) => entry.parent !== null)!.name
    const write = (path: string, text: string) => g.world.files.writeAtomic(`${FOLDER}/${path}`, new TextEncoder().encode(text))
    await write("toolkits/lamp/index.ts", `export const who = "${name}"\n`)
    await write("toolkits/lamp/index.test.ts", `const sdk = "${FAKE_SDK}/packages"\nconst word = "un${name}ed"\n`)
    await write("roles/lighter.ts", "export const plain = 1\n")
    await write("toolkits/.cache/old.ts", `"${name}"`)
    await write("tsconfig.json", `"${name}"`)
    const answer = await tend.call("saving.where", {})
    expect(answer.kind === "done" ? (answer.done.here as { namesThisGarden: unknown }).namesThisGarden : answer).toEqual([
      { file: "toolkits/lamp/index.test.ts", words: [FAKE_SDK] },
      { file: "toolkits/lamp/index.ts", words: [name] },
    ])
  })

  test("a name is found as a whole word, and a home folder is found anywhere in a file", () => {
    const here = { names: ["Fern"], paths: ["/Users/someone"] }
    expect(namings(here, [{ file: "a.ts", text: "Fern-like ferns, Fernando" }, { file: "b.ts", text: "said Fern." }, { file: "c.ts", text: "cd /Users/someone/x" }])).toEqual([
      { file: "b.ts", words: ["Fern"] },
      { file: "c.ts", words: ["/Users/someone"] },
    ])
  })

  test("a line run as given reaches a folder whose name holds a space and a quote", async () => {
    const root = await mkdtemp(`${tmpdir()}/tend-saving-`)
    const folder = `${root}/it's my folder`
    await mkdir(folder)
    await writeFile(`${folder}/test`, "")
    try {
      const child = Bun.spawn(["/bin/sh", "-c", testLine("/bin/ls", folder)], { env: { PATH: "/usr/bin:/bin" }, stdout: "pipe", stderr: "pipe" })
      const [said, code] = await Promise.all([new Response(child.stdout).text(), child.exited])
      expect([said, code]).toEqual(["test\n", 0])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
