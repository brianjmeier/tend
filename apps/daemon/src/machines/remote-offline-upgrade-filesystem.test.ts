import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { spawnSync } from "node:child_process"
import { chmod, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"

import {
  MOVE_ACTIVE_TO_PREVIOUS,
  PREPARE_ACTIVE_GENERATION,
  PROMOTE_ACTIVE_GENERATION,
  PUBLISH_ACTIVE_MANIFEST,
  RESTORE_PREVIOUS_ACTIVE_GENERATION,
  WRITE_ACTIVE_MANIFEST_TEMP,
} from "./provision-activation-filesystem"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const linuxTest = process.platform === "linux" ? test : test.skip
const digest = (value: string): string => createHash("sha256").update(value).digest("hex")
const run = (script: string, ...args: string[]) => {
  const result = spawnSync("/bin/sh", ["-c", script, "tend-offline-fixture", ...args], { encoding: "utf8" })
  if (result.error !== undefined) throw result.error
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}
const requireSuccess = (script: string, ...args: string[]) => {
  const result = run(script, ...args)
  expect(result).toMatchObject({ status: 0 })
  return result
}

const fixture = async () => {
  const root = await temporary.create("tend-offline-active-")
  await chmod(root, 0o700)
  const uid = String(process.getuid?.() ?? 0)
  const active = join(root, "active")
  const stage = join(root, "active.incoming-aaaaaaaaaaaaaaaa")
  const previous = join(root, "active.previous-bbbbbbbbbbbbbbbb")
  const rejected = join(root, "active.incoming-cccccccccccccccc")
  const cache = join(root, "artifacts")
  const state = join(root, "state")
  await mkdir(active, { mode: 0o700 })
  await mkdir(cache, { mode: 0o700 })
  await mkdir(state, { mode: 0o700 })
  const oldRuntime = "old runtime\n"
  const oldBundle = "old bundle\n"
  const nextRuntime = "new runtime\n"
  const nextBundle = "new bundle\n"
  const old = {
    runtimeDigest: digest(oldRuntime), runtimeBytes: String(Buffer.byteLength(oldRuntime)),
    bundleDigest: digest(oldBundle), bundleBytes: String(Buffer.byteLength(oldBundle)),
  }
  const next = {
    runtimeDigest: digest(nextRuntime), runtimeBytes: String(Buffer.byteLength(nextRuntime)),
    bundleDigest: digest(nextBundle), bundleBytes: String(Buffer.byteLength(nextBundle)),
  }
  await writeFile(join(active, "runtime"), oldRuntime, { mode: 0o700 })
  await writeFile(join(active, "daemon.mjs"), oldBundle, { mode: 0o600 })
  await writeFile(join(active, "manifest"), `runtime ${old.runtimeDigest}\ndaemon ${old.bundleDigest}\n`, { mode: 0o600 })
  await writeFile(join(cache, "runtime"), nextRuntime, { mode: 0o700 })
  await writeFile(join(cache, "daemon.mjs"), nextBundle, { mode: 0o600 })
  await writeFile(join(state, "state-document.json"), "original state\n", { mode: 0o600 })
  return { root, uid, active, stage, previous, rejected, cache, state, old, next }
}

const stageCandidate = (f: Awaited<ReturnType<typeof fixture>>) => {
  requireSuccess(PREPARE_ACTIVE_GENERATION, join(f.cache, "runtime"), join(f.cache, "daemon.mjs"), f.stage, f.uid)
  requireSuccess(WRITE_ACTIVE_MANIFEST_TEMP, f.stage, f.uid, f.next.runtimeDigest, f.next.bundleDigest)
  requireSuccess(PUBLISH_ACTIVE_MANIFEST, f.stage, f.uid)
}

const restore = (f: Awaited<ReturnType<typeof fixture>>) => run(
  RESTORE_PREVIOUS_ACTIVE_GENERATION,
  f.root, f.active, f.previous, f.rejected, f.uid,
  f.old.runtimeDigest, f.old.runtimeBytes, f.old.bundleDigest, f.old.bundleBytes,
  f.next.runtimeDigest, f.next.runtimeBytes, f.next.bundleDigest, f.next.bundleBytes,
)

linuxTest("real Linux active-pair commands preserve state and restore an exact pre-start candidate", async () => {
  const f = await fixture()
  try {
    stageCandidate(f)
    requireSuccess(MOVE_ACTIVE_TO_PREVIOUS, f.active, f.previous, f.uid)
    requireSuccess(PROMOTE_ACTIVE_GENERATION, f.stage, f.active, f.uid, f.next.runtimeBytes, f.next.bundleBytes)
    expect(await readFile(join(f.active, "runtime"), "utf8")).toBe("new runtime\n")
    expect(await readFile(join(f.state, "state-document.json"), "utf8")).toBe("original state\n")
    expect(restore(f)).toMatchObject({ status: 0, stdout: "restored-v1\n" })
    expect(await readFile(join(f.active, "runtime"), "utf8")).toBe("old runtime\n")
    expect(await readFile(join(f.state, "state-document.json"), "utf8")).toBe("original state\n")
  } finally {
    await rm(f.root, { recursive: true, force: true })
  }
})

linuxTest("a changed stage is refused after source move, with previous retained", async () => {
  const f = await fixture()
  try {
    stageCandidate(f)
    requireSuccess(MOVE_ACTIVE_TO_PREVIOUS, f.active, f.previous, f.uid)
    await writeFile(join(f.stage, "daemon.mjs"), "tampered bundle\n")
    expect(run(PROMOTE_ACTIVE_GENERATION, f.stage, f.active, f.uid, f.next.runtimeBytes, f.next.bundleBytes).status).not.toBe(0)
    expect(restore(f).status).not.toBe(0)
    expect(await readFile(join(f.previous, "runtime"), "utf8")).toBe("old runtime\n")
    expect((await stat(f.previous)).isDirectory()).toBe(true)
  } finally {
    await rm(f.root, { recursive: true, force: true })
  }
})
