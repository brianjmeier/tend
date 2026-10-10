import { expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

const cli = join(import.meta.dir, "cli.ts")
const run = async (args: string[]) => {
  const child = Bun.spawn([process.execPath, cli, ...args], { stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { stdout, stderr, code }
}

test("reading lists only sorted matching paths from the station's reads file without analyzing sources", async () => {
  const station = await mkdtemp(join(tmpdir(), "tend-reading-"))
  try {
    await writeFile(join(station, "rules.reads.ts"), `export const READS = {
  zebra: ["gh.head.sha", "gh.author", "gh.head.ref"],
  ignored: ["gh.headline"],
  alpha: ["gh"],
} as const`)
    expect(await run(["reading", station, "gh.head"])).toEqual({
      code: 0,
      stdout: "alpha  gh\nzebra  gh.head.ref gh.head.sha\n",
      stderr: "",
    })
    expect(await run(["reading", station, "memory"])).toEqual({
      code: 0,
      stdout: "No rules read memory.\n",
      stderr: "",
    })
  } finally {
    await rm(station, { recursive: true, force: true })
  }
})

test("reading exits one with usage for bad arguments", async () => {
  for (const args of [["reading"], ["reading", "station"], ["reading", "station", "gh", "extra"], ["reading", "", "gh"], ["reading", "station", ""]]) {
    const result = await run(args)
    expect(result.code).toBe(1)
    expect(result.stdout).toBe("")
    expect(result.stderr).toContain("Usage:")
    expect(result.stderr).toContain("reading <station dir> <path>")
  }
})

test("reading exits one with usage for a station without a reads file", async () => {
  const station = await mkdtemp(join(tmpdir(), "tend-reading-"))
  try {
    const result = await run(["reading", station, "gh"])
    expect(result.code).toBe(1)
    expect(result.stdout).toBe("")
    expect(result.stderr).toContain("Usage:")
    expect(result.stderr).toContain("reading <station dir> <path>")
    expect(result.stderr).toContain("missing rules.reads.ts")
  } finally {
    await rm(station, { recursive: true, force: true })
  }
})
