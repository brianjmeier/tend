import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"

import { CODE, MAIN } from "./daemon"

let root = ""

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-flags-`)
})

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

const started = async (build: readonly string[]): Promise<readonly [number, string, string]> => {
  const daemon = Bun.spawn([process.execPath, MAIN, "--under", `${root}/under`, "--code", CODE, ...build], { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  return [await daemon.exited, await new Response(daemon.stderr).text(), await new Response(daemon.stdout).text()]
}

const USAGE = "usage: bun next/apps/daemon/src/tend-daemon.ts --under <folder> --code <folder> --build <name>"

describe("the daemon is told which build it is, never guesses", () => {
  test("a missing or empty --build is refused with the usage line naming it", async () => {
    const said = await Promise.all([started([]), started(["--build", ""])])
    expect(said.map(([exit, , out]) => [exit, out])).toEqual([[2, ""], [2, ""]])
    for (const [, words] of said) {
      expect(words).toContain(USAGE)
      expect(words).toContain("(missing --build)")
    }
  })

  test("a build that is not a build's name, or a misspelled flag, is refused in words", async () => {
    const [spaced, misspelled] = await Promise.all([started(["--build", "next 7"]), started(["--built", "next-7"])])
    expect([spaced[0], misspelled[0]]).toEqual([2, 2])
    expect(spaced[1].trim()).toBe(`--build next 7 is not a build's name: 1 to 64 letters, digits, '.', '-' or '_'`)
    expect(misspelled[1]).toContain(`unknown flag --built; ${USAGE}`)
  })

  test("no program is named on the command line: --program is a flag the daemon does not know", async () => {
    const [exit, words] = await started(["--program", "/bin/claude", "--build", "next-7"])
    expect([exit, words.includes(`unknown flag --program; ${USAGE}`)]).toEqual([2, true])
  })
})
