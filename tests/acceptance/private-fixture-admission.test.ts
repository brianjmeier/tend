import { expect, test } from "bun:test"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { admitControlledLaunch } from "./private-fixture-admission"
import { patientLeaseTiming } from "./private-fixture-lease"
import { createFixtureLeaseOwner } from "./private-fixture-lease-owner"
import { labBunRuntime } from "../../tooling/verification/rules-engine-lab/runtime"

const homeFor = () => realpathSync(mkdtempSync(join(tmpdir(), "tend-fixture-admission-")))

test("controlled terminal admission refuses arbitrary binaries, eval and escaped session files", () => {
  const home = "/private/owned/children"
  const allowed = [{ executable: "/private/owned/program/fake-pi", kind: "pi" as const, runtime: "/opt/homebrew/bin/bun", participants: ["main"] as const }]
  const lease = { identity: { home, sessionId: "sess-test", receipt: "8036f318-e21c-4aad-b31d-e9bf99214cc7", token: "df873e0f-e6df-4c2b-bc98-b967ea9b37fa" }, socket: "/private/control.sock", shim: "/private/owned/program/lease-runtime",
    participants: [{ participant: "main", incarnation: "e049fdae-2efb-46db-9899-e883492156a4", releaseFile: "/private/owned/children/lease-releases/main.json" }], timing: patientLeaseTiming }
  expect(() => admitControlledLaunch({ executable: "/bin/sh", args: ["-c", "setsid sleep 60"], env: {} }, home, allowed, lease)).toThrow("controlled")
  expect(() => admitControlledLaunch({ executable: "/opt/homebrew/bin/bun", args: ["-e", "process.exit(0)"], env: {} }, home, allowed, lease)).toThrow("controlled")
  expect(() => admitControlledLaunch({ executable: allowed[0]!.executable, args: ["--mode", "rpc", "--session", "/tmp/outside"], env: {} }, home, allowed, lease)).toThrow()
  expect(() => admitControlledLaunch({ executable: "/bin/sleep", args: ["60"], env: {} }, home, allowed, lease)).toThrow("controlled")
})

test("startup and loader injection is refused before controlled child or preload execution", () => {
  const root = homeFor(), home = join(root, "children")
  const marker = join(root, "preload-ran"), preload = join(root, "preload.ts")
  writeFileSync(preload, `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(marker)}, "injected")`)
  const executable = join(root, "program/fake-pi")
  const allowed = [{ kind: "pi" as const, executable, runtime: "/opt/homebrew/bin/bun", participants: ["main"] as const }]
  const lease = { identity: { home, sessionId: "sess-test", receipt: "8036f318-e21c-4aad-b31d-e9bf99214cc7", token: "df873e0f-e6df-4c2b-bc98-b967ea9b37fa" }, socket: "/private/control.sock", shim: join(root, "program/lease-runtime"),
    participants: [{ participant: "main", incarnation: "e049fdae-2efb-46db-9899-e883492156a4", releaseFile: join(home, "lease-releases/main.json") }], timing: patientLeaseTiming }
  try {
    for (const [key, value] of [
      ["BUN_OPTIONS", `--preload ${preload}`], ["NODE_OPTIONS", `--require ${preload}`],
      ["DYLD_INSERT_LIBRARIES", preload], ["LD_PRELOAD", preload], ["BASH_ENV", preload], ["ENV", preload],
    ]) {
      expect(() => admitControlledLaunch({ executable, args: ["--mode", "rpc", "--session", join(root, "state/session.jsonl")], env: { [key!]: value! } }, home, allowed, lease)).toThrow("startup")
      expect(existsSync(marker)).toBe(false)
    }
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test("controlled Pi starts through the owned shim without inheriting a caller secret", async () => {
  const runtime = labBunRuntime()
  const root = homeFor(), home = join(root, "children")
  const short = realpathSync(mkdtempSync(join(tmpdir(), "tend-lease-control-")))
  for (const name of ["children", "home", "tmp", "config", "state-home", "data", "cache", "daemon", "program", "state", "children/lease-releases"]) mkdirSync(join(root, name), { mode: 0o700, recursive: true })
  const executable = join(root, "program/fake-pi"), script = join(root, "program/fake-pi.ts"), shim = join(root, "program/lease-runtime")
  writeFileSync(executable, '#!/bin/sh\nexec "${TEND_FAKE_PI_RUNTIME:-bun}" "$(dirname "$0")/fake-pi.ts" "$@"\n', { mode: 0o700 })
  writeFileSync(shim, '#!/bin/sh\nexec "$TEND_FIXTURE_BUN" --preload="$(dirname "$0")/lease.ts" "$@"\n', { mode: 0o700 })
  const marker = join(root, "main-imported")
  writeFileSync(script, `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(marker)}, "imported"); console.log(JSON.stringify({ secret: process.env.PRIVATE_SECRET ?? null, socket: process.env.TEND_SOCKET, token: process.env.TEND_SESSION_TOKEN, home: process.env.HOME, keys: Object.keys(process.env).filter((key) => key.startsWith("BUN_") || key.startsWith("NODE_")) })); process.exit(0)\n`)
  copyFileSync(join(import.meta.dir, "private-fixture-preload.ts"), join(root, "program/lease.ts"))
  for (const file of ["private-fixture-lease.ts", "private-fixture-lease-owner.ts"]) copyFileSync(join(import.meta.dir, file), join(root, "program", file))
  const sessionId = "sess-test", receipt = "8036f318-e21c-4aad-b31d-e9bf99214cc7", leaseToken = "df873e0f-e6df-4c2b-bc98-b967ea9b37fa", incarnation = "e049fdae-2efb-46db-9899-e883492156a4"
  const releaseFile = join(home, "lease-releases", `${sessionId}.main.${incarnation}.json`)
  writeFileSync(releaseFile, "", { mode: 0o600, flag: "wx" })
  const owner = createFixtureLeaseOwner({ home, sessionId, receipt, token: leaseToken, participants: [{ participant: "main", incarnation, releaseFile }] }, patientLeaseTiming, {
    now: () => 0, readRelease: (file) => { const value = readFileSync(file, "utf8"); return value === "" ? null : JSON.parse(value) },
  })
  const requested = Promise.withResolvers<void>()
  const admit = Promise.withResolvers<void>()
  const control = Bun.serve({ unix: join(short, "control.sock"), fetch: async (incoming) => {
    if (incoming.headers.get("authorization") !== `Bearer ${leaseToken}`) return Response.json({ error: "unauthorized" }, { status: 403 })
    requested.resolve()
    await admit.promise
    try { return Response.json(owner.acknowledge(await incoming.json())) }
    catch (error) { return Response.json({ error: String(error) }, { status: 403 }) }
  } })
  const daemon = Bun.serve({ unix: join(root, "daemon/tend.sock"), fetch: () => new Response("fixture") })
  try {
    const token = "0123456789abcdef0123456789abcdef"
    const lease = { identity: { home, sessionId, receipt, token: leaseToken }, socket: join(short, "control.sock"), shim, participants: [{ participant: "main", incarnation, releaseFile }], timing: patientLeaseTiming }
    const original = { executable, args: ["--mode", "rpc", "--session", join(root, "state/session.jsonl")], cwd: root,
      env: { PRIVATE_SECRET: "fictional-only", HOME: "/outside", PATH: "/untrusted", TEND_FAKE_PI_RUNTIME: runtime.executable, TEND_SOCKET: join(root, "daemon/tend.sock"), TEND_SESSION_TOKEN: token, TEND_PI_GUIDANCE_SUPPLIED: "1" } }
    writeFileSync(join(root, "program/lease.ts"), "console.log('untrusted preload')")
    expect(() => admitControlledLaunch(original, home, [{ kind: "pi", executable, runtime: runtime.executable, participants: ["main"] }], lease)).toThrow("private preload source changed")
    copyFileSync(join(import.meta.dir, "private-fixture-preload.ts"), join(root, "program/lease.ts"))
    const launch = admitControlledLaunch(original,
      home, [{ kind: "pi", executable, runtime: runtime.executable, participants: ["main"] }], lease)
    const child = Bun.spawn([launch.executable, ...launch.args], { cwd: launch.cwd, env: launch.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
    await requested.promise
    expect(existsSync(marker)).toBe(false)
    admit.resolve()
    const [code, output, error] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
    if (code !== 0) throw new Error(error)
    expect(readFileSync(marker, "utf8")).toBe("imported")
    expect(JSON.parse(output.trim())).toEqual({ secret: null, socket: join(root, "daemon/tend.sock"), token, home: join(root, "home"), keys: [] })
    expect(owner.admitted()).toBe(true)
    expect(owner.released()).toBe(true)
  } finally { daemon.stop(true); control.stop(true); rmSync(root, { recursive: true, force: true }); rmSync(short, { recursive: true, force: true }) }
})
