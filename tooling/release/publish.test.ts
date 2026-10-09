import { expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { targetAssets, type PublishTarget } from "./release"

const modulePath = JSON.stringify(new URL("./release.ts", import.meta.url).pathname)
async function fakeGh(options: { state: "missing" | "published" | "draft" | "forbidden"; command: string; target?: PublishTarget; incomplete?: boolean }) {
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
if (args[0] === "api" && !["published", "draft"].includes(process.env.TEST_STATE)) {
  console.error(process.env.TEST_STATE === "missing" ? "gh: Not Found (HTTP 404)" : "gh: Forbidden (HTTP 403)");
  process.exit(1);
}
if (args[0] === "api") console.log(JSON.stringify({ draft: process.env.TEST_STATE === "draft", body: "human release notes" }));
`)
    await chmod(gh, 0o755)
    if (options.target && !options.incomplete) {
      for (const name of targetAssets(options.target, "1.2.3")) await writeFile(join(dir, name), name)
    }
    const expression = options.command === "prepare"
      ? `import { prepare } from ${modulePath}; await prepare("v1.2.3", "1.2.3", ${JSON.stringify(dir)});`
      : `import { publish } from ${modulePath}; await publish("v1.2.3", "1.2.3", ${JSON.stringify(options.target)}, ${JSON.stringify(dir)});`
    const child = Bun.spawn([process.execPath, "--eval", expression], {
      env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, GH_TOKEN: "test", GITHUB_REPOSITORY: "test/tend", TEST_LOG: log, TEST_STATE: options.state },
      stdout: "pipe", stderr: "pipe",
    })
    const code = await child.exited
    const calls = (await readFile(log, "utf8")).trim().split("\n").filter(Boolean).map(line => JSON.parse(line) as string[])
    return { code, calls }
  } finally { await rm(dir, { recursive: true, force: true }) }
}

test("release creation is one serialized operation and preserves an existing release's notes", async () => {
  const created = await fakeGh({ state: "missing", command: "prepare" })
  expect(created.code).toBe(0)
  expect(created.calls.map(call => call.slice(0, 2).join(" "))).toEqual(["api repos/test/tend/releases/tags/v1.2.3", "release create"])
  expect(created.calls[1]).toContain("--generate-notes")
  expect(created.calls[1]).not.toContain("--draft")
  const existing = await fakeGh({ state: "published", command: "prepare" })
  expect(existing.code).toBe(0)
  expect(existing.calls).toHaveLength(1)
  const draft = await fakeGh({ state: "draft", command: "prepare" })
  expect(draft.code).toBe(0)
  expect(draft.calls.at(-1)).toContain("--draft=false")
  expect(draft.calls.flat()).not.toContain("--generate-notes")
})

test("each target verifies and clobbers only its own exact assets and checksum", async () => {
  for (const target of ["macos-arm64", "linux-arm64"] satisfies PublishTarget[]) {
    const result = await fakeGh({ state: "published", command: "publish", target })
    expect(result.code).toBe(0)
    const upload = result.calls[1]!
    expect(upload).toContain("--clobber")
    expect(upload.filter(name => name.includes("Tend-1.2.3-"))).toHaveLength(target.startsWith("linux") ? 7 : 4)
    expect(upload.some(name => name.endsWith(`SHA256SUMS-${target}`))).toBe(true)
    expect(upload.some(name => name.includes("macos-x64"))).toBe(false)
  }
})

test("one missing target artifact fails before GitHub while another target can publish", async () => {
  const missing = await fakeGh({ state: "published", command: "publish", target: "linux-x64", incomplete: true })
  expect(missing.code).not.toBe(0)
  expect(missing.calls).toEqual([])
  const successful = await fakeGh({ state: "published", command: "publish", target: "macos-x64" })
  expect(successful.code).toBe(0)
  expect(successful.calls.at(-1)).toContain("--clobber")
})

test("authorization failure cannot create a release", async () => {
  const denied = await fakeGh({ state: "forbidden", command: "prepare" })
  expect(denied.code).not.toBe(0)
  expect(denied.calls).toHaveLength(1)
})
