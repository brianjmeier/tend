import { expect, test } from "bun:test"
import { createHash, randomUUID } from "node:crypto"
import { spawnSync } from "node:child_process"
import { chmod, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"

import { cutoverContinuityCommand, gatedRemote, parseCutoverArguments, STAGE_FILE, STAGE_FINISH, STAGE_INIT } from "./cutover-alpha47-alpha48"

const digest = (value: string) => createHash("sha256").update(value).digest("hex")
const linuxTest = process.platform === "linux" ? test : test.skip
const remoteScript = resolve(import.meta.dir, "cutover-alpha47-alpha48-remote.sh")

type OwnedTemp = { readonly path: string; readonly parent: string; readonly prefix: string; readonly device: number; readonly inode: number; readonly token: string }
const ownerMarker = ".tend-cutover-test-owner"

const ownedTemp = async (prefix: string): Promise<OwnedTemp> => {
  if (!/^tend-(?:alpha48-cutover|cutover-continuity)-$/.test(prefix)) throw new Error("The fixture prefix was refused.")
  const parent = await realpath(tmpdir())
  const path = await mkdtemp(join(parent, prefix))
  const entry = await lstat(path)
  if (!entry.isDirectory() || entry.isSymbolicLink()) throw new Error("The fixture root was refused.")
  const token = randomUUID()
  await writeFile(join(path, ownerMarker), token, { mode: 0o600 })
  return { path, parent, prefix, device: entry.dev, inode: entry.ino, token }
}

const proveOwnedTemp = async (owner: OwnedTemp): Promise<void> => {
  if (dirname(owner.path) !== owner.parent || !basename(owner.path).startsWith(owner.prefix) || await realpath(owner.path) !== owner.path) {
    throw new Error("The fixture root escaped its temporary parent.")
  }
  const entry = await lstat(owner.path)
  const marker = await lstat(join(owner.path, ownerMarker))
  if (!entry.isDirectory() || entry.isSymbolicLink() || entry.dev !== owner.device || entry.ino !== owner.inode ||
      !marker.isFile() || marker.isSymbolicLink() || await readFile(join(owner.path, ownerMarker), "utf8") !== owner.token) {
    throw new Error("The fixture root ownership proof failed.")
  }
}

const removeOwnedTemp = async (owner: OwnedTemp): Promise<void> => {
  await proveOwnedTemp(owner)
  await rm(owner.path, { recursive: true })
}

test("the one-shot CLI requires an explicit host, canonical machine id, final artifact path, and interruption choice", () => {
  expect(() => parseCutoverArguments(["cutover", "--host", "dev-brian", "--machine-id",
    "brian@dev-brian", "--artifacts", "/tmp/final", "--interrupt-active-turns"])).not.toThrow()
  expect(() => parseCutoverArguments(["cutover", "--host", "-oProxyCommand=bad", "--machine-id",
    "brian@dev-brian", "--artifacts", "/tmp/final", "--interrupt-active-turns"])).toThrow()
  expect(() => parseCutoverArguments(["cutover", "--host", "dev-brian", "--machine-id",
    "wrong", "--artifacts", "/tmp/final", "--interrupt-active-turns"])).toThrow()
  expect(() => parseCutoverArguments(["cutover", "--host", "dev-brian", "--machine-id",
    "brian@dev-brian", "--artifacts", "/tmp/final"])).toThrow()
})

test("fixture cleanup refuses a different owned temporary directory", async () => {
  const first = await ownedTemp("tend-alpha48-cutover-")
  const second = await ownedTemp("tend-alpha48-cutover-")
  try {
    await expect(removeOwnedTemp({ ...first, path: second.path })).rejects.toThrow(/ownership proof/)
    expect(await readFile(join(second.path, ownerMarker), "utf8")).toBe(second.token)
  } finally {
    await removeOwnedTemp(first)
    await removeOwnedTemp(second)
  }
})

const fixture = async () => {
  const owner = await ownedTemp("tend-alpha48-cutover-")
  const home = owner.path
  const root = join(home, ".local/share/dev.michiadas.tend")
  const unit = join(home, ".config/systemd/user/dev.michiadas.tend.daemon.service")
  const stage = join(root, "active.incoming-aaaaaaaaaaaaaaaa")
  const previous = join(root, "active.previous-bbbbbbbbbbbbbbbb")
  const backup = root + ".alpha47-backup-aaaaaaaaaaaaaaaa"
  const status = join(home, "status")
  const events = join(home, "events")
  const bin = join(home, "bin")
  await mkdir(join(root, "active"), { recursive: true, mode: 0o700 })
  await mkdir(join(root, "state"), { mode: 0o700 })
  await mkdir(stage, { mode: 0o700 })
  await mkdir(join(home, ".config/systemd/user"), { recursive: true, mode: 0o700 })
  await mkdir(bin, { mode: 0o700 })
  await chmod(root, 0o700)
  await writeFile(unit, "exact unit\n", { mode: 0o600 })
  await writeFile(join(root, "provision.gate"), "", { mode: 0o600 })
  await writeFile(join(root, "state/state-document.json"),
    JSON.stringify({ schemaVersion: 2, buildId: "0.0.1-alpha.47", contexts: [{ id: "worker", sessions: [{ id: "session-1" }] }] }) + "\n",
    { mode: 0o600 })
  /* The packaged Linux launcher requires a bundle path and cannot act as a
   * standalone JSON parser. Cutover must read schema without invoking it. */
  const source = { runtime: "#!/bin/sh\nprintf 'launcher must not parse state\\n' >&2\nexit 77\n", bundle: "source bundle\n" }
  const target = { runtime: "#!/bin/sh\nprintf '8\\n'\n", bundle: "target bundle\n" }
  for (const [directory, pair] of [[join(root, "active"), source], [stage, target]] as const) {
    await writeFile(join(directory, "runtime"), pair.runtime, { mode: 0o700 })
    await writeFile(join(directory, "daemon.mjs"), pair.bundle, { mode: 0o600 })
    await writeFile(join(directory, "manifest"), "runtime " + digest(pair.runtime) +
      "\ndaemon " + digest(pair.bundle) + "\n", { mode: 0o600 })
  }
  await writeFile(status, "active\n")
  await writeFile(events, "")
  await writeFile(join(bin, "python3"), `#!/bin/sh
[ "$1" = -c ] || exit 1
shift 2
exec bun -e 'const value=JSON.parse(await Bun.file(Bun.argv[1]).text()); console.log(value.schemaVersion)' "$1"
`, { mode: 0o700 })
  await writeFile(join(bin, "systemctl"), `#!/bin/sh
set -eu
case "$2" in
  stop)
    printf 'stop\\n' >> "$FIXTURE_EVENTS"
    printf 'inactive\\n' > "$FIXTURE_STATUS"
    if [ "$FIXTURE_FAIL" = shutdown-write ] || [ "$FIXTURE_FAIL" = shutdown-backup ]; then
      printf '{"schemaVersion":2,"buildId":"0.0.1-alpha.47","revision":11,"contexts":[{"id":"worker","sessions":[{"id":"session-1"}]}]}\\n' > "$FIXTURE_ROOT/state/state-document.json"
    fi ;;
  show)
    if [ "$(cat "$FIXTURE_STATUS")" = active ]; then
      printf 'ActiveState=active\\nSubState=running\\nMainPID=%s\\n' "$FIXTURE_PID"
    else
      printf 'ActiveState=inactive\\nSubState=dead\\nMainPID=0\\n'
    fi ;;
  start)
    if [ -f "$FIXTURE_ROOT/active/daemon.mjs" ] &&
       [ "$(cat "$FIXTURE_ROOT/active/daemon.mjs")" = 'target bundle' ]; then
      printf 'candidate-start\\n' >> "$FIXTURE_EVENTS"
      if [ "$FIXTURE_FAIL" = candidate-write ]; then
        printf '{"schemaVersion":8,"buildId":"0.0.1-alpha.48","contexts":[]}\\n' > "$FIXTURE_ROOT/state/state-document.json"
        exit 1
      fi
    else
      printf 'source-start\\n' >> "$FIXTURE_EVENTS"
    fi
    printf 'active\\n' > "$FIXTURE_STATUS" ;;
  *) exit 1 ;;
esac
`, { mode: 0o700 })
  await writeFile(join(bin, "curl"), "#!/bin/sh\nexit 7\n", { mode: 0o700 })
  await writeFile(join(bin, "cp"),
    "#!/bin/sh\nif [ \"$FIXTURE_FAIL\" = backup ] || [ \"$FIXTURE_FAIL\" = shutdown-backup ]; then exit 1; fi\nexec /bin/cp \"$@\"\n",
    { mode: 0o700 })
  await writeFile(join(bin, "mv"),
    "#!/bin/sh\nif [ \"$FIXTURE_FAIL\" = promote ] && [ \"$3\" = \"$FIXTURE_STAGE\" ]; then exit 1; fi\nexec /bin/mv \"$@\"\n",
    { mode: 0o700 })
  const uid = String(process.getuid?.() ?? 0)
  const args = [root, uid, unit, stage, previous, backup, digest("exact unit\n"), "4242",
    digest(source.runtime), String(Buffer.byteLength(source.runtime)),
    digest(source.bundle), String(Buffer.byteLength(source.bundle)),
    digest(target.runtime), String(Buffer.byteLength(target.runtime)),
    digest(target.bundle), String(Buffer.byteLength(target.bundle))]
  const run = (failure = "", pid = "4242") => spawnSync("/bin/sh", [remoteScript, ...args], {
    encoding: "utf8",
    env: { ...process.env, HOME: home, PATH: bin + ":" + process.env.PATH,
      FIXTURE_ROOT: root, FIXTURE_STAGE: stage, FIXTURE_STATUS: status,
      FIXTURE_EVENTS: events, FIXTURE_FAIL: failure, FIXTURE_PID: pid },
  })
  return { owner, home, root, stage, previous, backup, status, events, unit, uid, run }
}

const removeOwnedStage = async (f: Awaited<ReturnType<typeof fixture>>): Promise<void> => {
  await proveOwnedTemp(f.owner)
  const expected = join(f.owner.path, ".local/share/dev.michiadas.tend/active.incoming-aaaaaaaaaaaaaaaa")
  if (f.stage !== expected) throw new Error("The staged fixture path was refused.")
  const entry = await lstat(f.stage)
  if (!entry.isDirectory() || entry.isSymbolicLink()) throw new Error("The staged fixture directory was refused.")
  await rm(f.stage, { recursive: true })
}

const pythonTest = spawnSync("python3", ["--version"]).status === 0 ? test : test.skip
pythonTest("post-start continuity parses both state documents without invoking a packaged launcher", async () => {
  const owner = await ownedTemp("tend-cutover-continuity-")
  const directory = owner.path
  const old = join(directory, "old.json")
  const current = join(directory, "current.json")
  const previous = { schemaVersion: 2, buildId: "0.0.1-alpha.47", revision: 9,
    contexts: [{ id: "workers", sessions: [{ id: "session-1" }] }], archived: [] }
  const next = { ...previous, schemaVersion: 8, buildId: "0.0.1-alpha.48", revision: 10 }
  try {
    await writeFile(old, JSON.stringify(previous))
    await writeFile(current, JSON.stringify(next))
    const argv = cutoverContinuityCommand(current, old)
    expect(argv[0]).toBe("python3")
    const accepted = spawnSync(argv[0]!, argv.slice(1), { encoding: "utf8" })
    expect(accepted.status).toBe(0)
    expect(accepted.stdout).toBe("continuity-v1\n")
    await writeFile(current, JSON.stringify({ ...next, contexts: [{ id: "workers", sessions: [{ id: "other" }] }] }))
    expect(spawnSync(argv[0]!, argv.slice(1)).status).not.toBe(0)
  } finally { await removeOwnedTemp(owner) }
})

linuxTest("Linux staging holds the persistent gate and publishes only a validated inert pair", async () => {
  const f = await fixture()
  try {
    const runtime = await readFile(join(f.stage, "runtime"))
    const bundle = await readFile(join(f.stage, "daemon.mjs"))
    await removeOwnedStage(f)
    const run = (script: string, args: string[], input?: Buffer) => {
      const command = gatedRemote(f.root, f.uid, ["/bin/sh", "-c", script, "tend-stage-test", ...args])
      return spawnSync(command[0]!, command.slice(1), { input, encoding: "utf8" })
    }
    await writeFile(join(f.root, "provision.lock"), "other holder\n", { mode: 0o600 })
    expect(run(STAGE_INIT, [f.root, f.stage, f.uid]).status).not.toBe(0)
    await rm(join(f.root, "provision.lock"))
    expect(run(STAGE_INIT, [f.root, f.stage, f.uid]).status).toBe(0)
    expect(run(STAGE_FILE, [f.stage, f.uid, "runtime", digest(runtime.toString()), String(runtime.length), "700"], runtime).status).toBe(0)
    expect(run(STAGE_FILE, [f.stage, f.uid, "daemon.mjs", digest(bundle.toString()), String(bundle.length), "600"], bundle).status).toBe(0)
    expect(run(STAGE_FINISH, [f.stage, f.uid, digest(runtime.toString()), String(runtime.length),
      digest(bundle.toString()), String(bundle.length)]).status).toBe(0)
    expect(await readFile(join(f.stage, "manifest"), "utf8")).toBe("runtime " +
      digest(runtime.toString()) + "\ndaemon " + digest(bundle.toString()) + "\n")
    expect(run(STAGE_INIT, [f.root, f.stage, f.uid]).status).not.toBe(0)
    expect(await readFile(f.events, "utf8")).toBe("")
  } finally { await removeOwnedTemp(f.owner) }
})

linuxTest("Linux stop, backup, active-pair promotion and candidate start preserve predecessor custody", async () => {
  const f = await fixture()
  try {
    const result = f.run()
    expect(result.status).toBe(0)
    expect(result.stdout).toContain("started-v1 backup=" + f.backup)
    expect(await readFile(join(f.backup, "state/state-document.json"), "utf8")).toContain('"schemaVersion":2')
    expect(await readFile(join(f.previous, "daemon.mjs"), "utf8")).toBe("source bundle\n")
    expect(await readFile(join(f.root, "active/daemon.mjs"), "utf8")).toBe("target bundle\n")
    expect(await readFile(f.events, "utf8")).toBe("stop\ncandidate-start\n")
  } finally { await removeOwnedTemp(f.owner) }
})

linuxTest("a wrong unit is refused before the service stop", async () => {
  const f = await fixture()
  try {
    await writeFile(f.unit, "wrong unit\n")
    const result = f.run()
    expect(result.status).not.toBe(0)
    expect(await readFile(f.events, "utf8")).toBe("")
    expect(await readFile(f.status, "utf8")).toBe("active\n")
  } finally { await removeOwnedTemp(f.owner) }
})

linuxTest("a changed systemd MainPID is refused before the service stop", async () => {
  const f = await fixture()
  try {
    const result = f.run("", "9999")
    expect(result.status).not.toBe(0)
    expect(await readFile(f.events, "utf8")).toBe("")
    expect(await readFile(f.status, "utf8")).toBe("active\n")
  } finally { await removeOwnedTemp(f.owner) }
})

linuxTest("a concurrent provision.lock holder is refused before the service stop", async () => {
  const f = await fixture()
  try {
    await writeFile(join(f.root, "provision.lock"), "other holder\n", { mode: 0o600 })
    const result = f.run()
    expect(result.status).not.toBe(0)
    expect(await readFile(f.events, "utf8")).toBe("")
    expect(await readFile(f.status, "utf8")).toBe("active\n")
  } finally { await removeOwnedTemp(f.owner) }
})

linuxTest("a wrong candidate byte is refused before the service stop", async () => {
  const f = await fixture()
  try {
    await writeFile(join(f.stage, "daemon.mjs"), "tampered\n")
    const result = f.run()
    expect(result.status).not.toBe(0)
    expect(await readFile(f.events, "utf8")).toBe("")
  } finally { await removeOwnedTemp(f.owner) }
})

linuxTest("a failed backup restarts only the exact unchanged source", async () => {
  const f = await fixture()
  try {
    const result = f.run("backup")
    expect(result.status).not.toBe(0)
    expect(await readFile(f.events, "utf8")).toBe("stop\nsource-start\n")
    expect(await readFile(join(f.root, "active/daemon.mjs"), "utf8")).toBe("source bundle\n")
  } finally { await removeOwnedTemp(f.owner) }
})

linuxTest("the backup captures the durable state written by an orderly alpha.47 shutdown", async () => {
  const f = await fixture()
  try {
    const before = await readFile(join(f.root, "state/state-document.json"), "utf8")
    const result = f.run("shutdown-write")
    expect(result.status).toBe(0)
    const after = await readFile(join(f.root, "state/state-document.json"), "utf8")
    expect(after).not.toBe(before)
    expect(await readFile(join(f.backup, "state/state-document.json"), "utf8")).toBe(after)
    expect(await readFile(f.events, "utf8")).toBe("stop\ncandidate-start\n")
  } finally { await removeOwnedTemp(f.owner) }
})

linuxTest("a backup failure after shutdown's durable write restarts only schema-2 alpha.47", async () => {
  const f = await fixture()
  try {
    const result = f.run("shutdown-backup")
    expect(result.status).not.toBe(0)
    expect(await readFile(f.events, "utf8")).toBe("stop\nsource-start\n")
    expect(await readFile(join(f.root, "state/state-document.json"), "utf8")).toContain('"schemaVersion":2')
  } finally { await removeOwnedTemp(f.owner) }
})

linuxTest("a failed promotion restores the exact source before any candidate start", async () => {
  const f = await fixture()
  try {
    const result = f.run("promote")
    expect(result.status).not.toBe(0)
    expect(await readFile(f.events, "utf8")).toBe("stop\nsource-start\n")
    expect(await readFile(join(f.root, "active/daemon.mjs"), "utf8")).toBe("source bundle\n")
    expect(await readFile(join(f.backup, "state/state-document.json"), "utf8")).toContain('"schemaVersion":2')
  } finally { await removeOwnedTemp(f.owner) }
})

linuxTest("a failed candidate start after a schema-8 write never starts alpha.47", async () => {
  const f = await fixture()
  try {
    const result = f.run("candidate-write")
    expect(result.status).not.toBe(0)
    expect(await readFile(f.events, "utf8")).toBe("stop\ncandidate-start\n")
    expect(await readFile(join(f.root, "state/state-document.json"), "utf8")).toContain('"schemaVersion":8')
    expect(await readFile(join(f.backup, "state/state-document.json"), "utf8")).toContain('"schemaVersion":2')
    expect(await readFile(join(f.previous, "daemon.mjs"), "utf8")).toBe("source bundle\n")
  } finally { await removeOwnedTemp(f.owner) }
})
