import { expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expectedAssets } from "./release"

// Exercise the real publisher against a fake gh executable, never the network.
async function publication(state: "missing" | "published" | "draft" | "forbidden", failUpload = false, incomplete = false) {
  const dir = await mkdtemp(join(tmpdir(), "tend-publish-test-"))
  try {
    await mkdir(join(dir, "bin"))
    const log = join(dir, "calls.jsonl")
    await writeFile(log, "")
    const gh = join(dir, "bin/gh")
    await writeFile(gh, `#!/usr/bin/env bun
import { appendFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(process.env.TEST_LOG, JSON.stringify(args) + "\\n");
if (args[0] === "api") {
  if (process.env.TEST_STATE === "missing" || process.env.TEST_STATE === "forbidden") {
    console.error(process.env.TEST_STATE === "missing" ? "gh: Not Found (HTTP 404)" : "gh: Forbidden (HTTP 403)");
    process.exit(1);
  }
  console.log(JSON.stringify({ draft: process.env.TEST_STATE === "draft", body: "human release notes" }));
}
if (args[1] === "upload" && process.env.TEST_FAIL_UPLOAD === "true") process.exit(1);
`)
    await chmod(gh, 0o755)
    for (const name of expectedAssets("1.2.3").slice(incomplete ? 1 : 0)) await writeFile(join(dir, name), "artifact")
    const script = `import { publish } from ${JSON.stringify(new URL("./release.ts", import.meta.url).pathname)}; await publish("v1.2.3", "1.2.3", ${JSON.stringify(dir)});`
    const child = Bun.spawn([process.execPath, "--eval", script], {
      env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, GH_TOKEN: "test-only", GITHUB_REPOSITORY: "test/tend", TEST_LOG: log, TEST_STATE: state, TEST_FAIL_UPLOAD: String(failUpload) },
      stdout: "pipe", stderr: "pipe",
    })
    const [code] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
    const calls = (await readFile(log, "utf8")).trim().split("\n").filter(Boolean).map(line => JSON.parse(line) as string[])
    return { code, calls }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test("a new release stays draft until every asset uploads", async () => {
  const { code, calls } = await publication("missing")
  expect(code).toBe(0)
  expect(calls.map(args => args.slice(0, 2).join(" "))).toEqual(["api repos/test/tend/releases/tags/v1.2.3", "release create", "release upload", "release edit"])
  expect(calls[1]).toContain("--draft")
  expect(calls[2]!.filter(arg => /Tend-1\.2\.3-/.test(arg))).toHaveLength(5)
  expect(calls[2]!.some(arg => arg.endsWith("TESTFLIGHT.txt"))).toBe(true)
  expect(calls[2]!.some(arg => arg.endsWith(".ipa"))).toBe(false)
  expect(calls[3]).toContain("--draft=false")
})

test("an interrupted upload never publishes its draft", async () => {
  const { code, calls } = await publication("missing", true)
  expect(code).not.toBe(0)
  expect(calls.some(args => args[1] === "edit")).toBe(false)
})

test("retrying a draft completes it, while an existing release preserves its metadata", async () => {
  const draft = await publication("draft")
  expect(draft.code).toBe(0)
  expect(draft.calls.some(args => args[1] === "create")).toBe(false)
  expect(draft.calls.at(-1)).toContain("--draft=false")
  const published = await publication("published")
  expect(published.code).toBe(0)
  expect(published.calls).toHaveLength(2)
  expect(published.calls[1]).toContain("--clobber")
})

test("missing platform files and GitHub authorization errors cannot create a release", async () => {
  const incomplete = await publication("missing", false, true)
  expect(incomplete.code).not.toBe(0)
  expect(incomplete.calls).toEqual([])
  const forbidden = await publication("forbidden")
  expect(forbidden.code).not.toBe(0)
  expect(forbidden.calls).toHaveLength(1)
})
