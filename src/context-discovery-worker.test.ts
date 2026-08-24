import { expect, test, setDefaultTimeout } from "bun:test"

/* Worker-per-call tests spawn real processes; under a loaded machine the
   default 5s per-test bound flakes. The bound is about hangs, not speed. */
setDefaultTimeout(30_000)
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { fingerprintContextDirectories } from "./context-discovery"

const createContext = async (root: string, name: string, label: string) => {
  const directory = join(root, name)
  await mkdir(directory)
  await writeFile(
    join(directory, "tend.context.ts"),
    `import { defineContext, local } from "tend"
export default defineContext({ id: ${JSON.stringify(name)}, title: ${JSON.stringify(label)}, machine: local({ terminal: "zellij" }) })`,
  )
  await writeFile(
    join(directory, "tend.view.tsx"),
    `export default function View() { return ${JSON.stringify(label)} }`,
  )
  return directory
}

test("one worker preserves stable input order across a discovery pass", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-discovery-worker-order-"))
  try {
    const alpha = await createContext(root, "alpha", "Alpha")
    const beta = await createContext(root, "beta", "Beta")

    const [alphaFirst, betaSecond] = await fingerprintContextDirectories([
      alpha,
      beta,
    ])
    const [betaFirst, alphaSecond] = await fingerprintContextDirectories([
      beta,
      alpha,
    ])

    expect(alphaFirst).toEqual(alphaSecond)
    expect(betaFirst).toEqual(betaSecond)
    expect(alphaFirst).not.toEqual(betaFirst)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("repeated fingerprints keep the caller's resident memory bounded", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-discovery-worker-memory-"))
  try {
    const directory = await createContext(root, "bounded", "Bounded")
    const harness = join(
      import.meta.dir,
      "test-fixtures",
      "context-discovery-memory-harness.ts",
    )
    const child = Bun.spawn({
      cmd: [process.execPath, harness, directory, "15"],
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    })
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ])
    expect(exitCode, stderr).toBe(0)
    const report = JSON.parse(stdout.trim()) as { growth: number }
    expect(report.growth).toBeLessThan(96 * 1024 * 1024)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a worker over its time budget is killed and speaks, not parked on", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-discovery-worker-budget-"))
  try {
    await createContext(root, "slow", "Slow")
    /* A real worker needs far more than one millisecond to boot; the
       deadline fires first, the bracket kills the child, and the caller
       hears the budget named. */
    const error = await fingerprintContextDirectories([root], {
      timeoutMs: 1,
    }).then(
      () => undefined,
      (failure: unknown) => failure,
    )
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain("budget")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
