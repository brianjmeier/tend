import { expect, test } from "bun:test"
import { brotliCompressSync } from "node:zlib"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { boundLaunchActivity, checkedLookupReceipts, completedUiDump, createLookupHandler, devices, emulatorRelayOrigin, failedDeviceEvidence, invalidCodeFor, launcherCodeCenter, launcherVisible, listedSerials,
  lookupRefused, ownedAdbCommand, ownedAdbOperation, prepare, qaPackage, serials, verifyEmbeddedLauncher } from "./fixture"

test("Android QA identity and host alias cannot be confused with a release package or public relay", () => {
  expect(qaPackage("1234567890abcdef")).toBe("dev.tend.qa.r1234567890abcdef")
  expect(() => qaPackage("dev.michiadas.tend.mobile")).toThrow()
  expect(emulatorRelayOrigin("http://127.0.0.1:49152")).toBe("http://10.0.2.2:49152")
  for (const origin of ["http://localhost:49152", "http://0.0.0.0:49152", "https://127.0.0.1:49152", "http://127.0.0.1:49152/other"]) {
    expect(() => emulatorRelayOrigin(origin)).toThrow()
  }
  expect(devices.map(device => device.serial)).toEqual(["emulator-5580", "emulator-5582"])
  expect(new Set(devices.map(device => device.avd)).size).toBe(2)
  const badge = "package: name='dev.tend.qa.r1234567890abcdef' versionCode='1'\nlaunchable-activity: name='dev.tend.qa.r1234567890abcdef.MainActivity' label='Tend QA'"
  expect(boundLaunchActivity(badge, qaPackage("1234567890abcdef"))).toBe("dev.tend.qa.r1234567890abcdef.MainActivity")
  expect(() => boundLaunchActivity(badge, qaPackage("fedcba0987654321"))).toThrow("unique QA package")
})

test("ADB inventory distinguishes an owned serial from offline or unrelated devices", () => {
  expect(serials("List of devices attached\nemulator-5580\tdevice\nemulator-5582\toffline\nR58N\tdevice product:other\n")).toEqual(new Set(["emulator-5580", "R58N"]))
  expect(listedSerials("List of devices attached\nemulator-5580\tdevice\nemulator-5582\toffline\n")).toEqual(new Set(["emulator-5580", "emulator-5582"]))
})

test("launcher and failed lookup need actual accessibility text", () => {
  const qa = qaPackage("1234567890abcdef")
  // Android WebView omits the input's HTML aria-label in uiautomator's tree.
  const launcher = `<hierarchy><node package="${qa}" class="android.widget.TextView" text="Enter the code or scan the QR code."/><node package="${qa}" class="android.widget.EditText" content-desc="" bounds="[20,100][300,160]"/><node package="${qa}" class="android.widget.Button" text="Scan"/></hierarchy>`
  expect(launcherVisible(launcher, qa)).toBe(true)
  expect(launcherCodeCenter(launcher, qa)).toEqual([160, 130])
  expect(completedUiDump(137, "UI hierchary dumped to: /sdcard/tend-qa-window.xml\n")).toBe(true)
  expect(completedUiDump(137, "killed before writing XML")).toBe(false)
  expect(completedUiDump(251, "UI hierchary dumped to: /sdcard/tend-qa-window.xml\n")).toBe(false)
  expect(launcherVisible('<node text="Pairing code"/><node text="Scan"/>', qa)).toBe(false)
  expect(launcherVisible('<node text="Tend"/>', qa)).toBe(false)
  expect(lookupRefused(`<node package="${qa}" text="That code was not found."/>`, qa)).toBe(true)
  expect(lookupRefused('<node text="Connecting…"/>', qa)).toBe(false)
  const mixed = `<hierarchy><node package="${qa}" text=""/><node package="other.app" class="android.widget.TextView" text="Enter the code or scan the QR code."/><node package="other.app" class="android.widget.EditText" bounds="[20,100][300,160]"/><node package="other.app" class="android.widget.Button" text="Scan"/><node package="other.app" text="That code was not found."/></hierarchy>`
  expect(launcherVisible(mixed, qa)).toBe(false)
  expect(() => launcherCodeCenter(mixed, qa)).toThrow("owned QA launcher")
  expect(lookupRefused(mixed, qa)).toBe(false)
  const split = `<hierarchy><node package="${qa}" class="android.widget.TextView" text="Enter the code or scan the QR code."/><node package="other.app" class="android.widget.EditText" bounds="[20,100][300,160]"/><node package="${qa}" class="android.widget.Button" text="Scan"/></hierarchy>`
  expect(launcherVisible(split, qa)).toBe(false)
  expect(invalidCodeFor("AAAA-AAAA")).toBe("ZZZZZZZZ")
  expect(invalidCodeFor("ZZZZ-ZZZZ")).toBe("AAAAAAAA")
  expect(() => invalidCodeFor("INVALID-0")).toThrow()
})

test("fixture keeps product bootstrap literal for a separate QA flavor", () => {
  const original = readFileSync(join(import.meta.dir, "../../../apps/mobile/bootstrap/launcher.js"), "utf8")
  expect(original).toContain('const RELAY_ORIGIN = "https://tend-relay.tend-relay.workers.dev";')
})

test("preparation copies the source and changes only the QA bootstrap origin", async () => {
  const root = mkdtempSync("/private/tmp/tend-android-prepare-test-")
  try {
    const source = join(root, "source"), run = join(root, "run")
    mkdirSync(join(source, "apps/mobile/bootstrap"), { recursive: true })
    mkdirSync(join(source, "node_modules"))
    mkdirSync(run)
    const literal = 'const RELAY_ORIGIN = "https://tend-relay.tend-relay.workers.dev";'
    writeFileSync(join(source, "apps/mobile/bootstrap/launcher.js"), literal)
    const calls: string[][] = []
    const command = async (args: string[]) => {
      calls.push(args)
      cpSync(source, args.at(-1)!, { recursive: true })
      rmSync(join(args.at(-1)!, "node_modules"), { recursive: true })
      return { returncode: 0, stdout: "" }
    }
    await expect(prepare(run, source, "http://127.0.0.1:49152", qaPackage("1234567890abcdef"), process.env, command)).rejects.toThrow("exact emulator host alias")
    await expect(prepare(run, source, "http://10.0.2.2:49152", "dev.michiadas.tend.mobile", process.env, command)).rejects.toThrow()
    const result = await prepare(run, source, "http://10.0.2.2:49152", qaPackage("1234567890abcdef"), process.env, command)
    expect(calls).toHaveLength(1)
    expect(calls[0]![0]).toBe("rsync")
    expect(readFileSync(join(source, "apps/mobile/bootstrap/launcher.js"), "utf8")).toBe(literal)
    expect(readFileSync(join(result.candidate, "apps/mobile/bootstrap/launcher.js"), "utf8")).toBe(literal)
    expect(readFileSync(join(result.bootstrap, "launcher.js"), "utf8")).toBe('const RELAY_ORIGIN = "http://10.0.2.2:49152";')
    expect(JSON.parse(readFileSync(result.config, "utf8")).identifier).toBe("dev.tend.qa.r1234567890abcdef")
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test("lookup door receipts prove the private relay answered the exact launcher request", async () => {
  const seen: string[] = []
  const handler = createLookupHandler("http://127.0.0.1:49152", async request => {
    seen.push(request.url)
    return new Response(null, { status: 404, headers: { "access-control-allow-origin": "*" } })
  })
  await handler.fetch(new Request("http://10.0.2.2:61234/other", { method: "POST" }))
  expect(handler.receipts()).toEqual([])
  const response = await handler.fetch(new Request("http://10.0.2.2:61234/pair-lookup", { method: "POST", body: '{"code":"AAAA-AAAA"}' }))
  expect(response.status).toBe(404)
  expect(seen).toEqual(["http://127.0.0.1:49152/pair-lookup"])
  expect(checkedLookupReceipts(handler.receipts(), 0)).toEqual([{ sequence: 1, status: 404 }])
  expect(() => checkedLookupReceipts([], 0)).toThrow("Expected one private relay lookup refusal")
  expect(() => checkedLookupReceipts([{ sequence: 1, status: 200 }], 0)).toThrow()
  expect(() => checkedLookupReceipts([{ sequence: 1, status: 404 }, { sequence: 2, status: 404 }], 0)).toThrow()
})

test("cleanup skips every later ADB mutation when its child exits or serial ownership changes", async () => {
  const root = mkdtempSync("/private/tmp/tend-android-owner-test-")
  try {
    const child: { pid: number; exitCode: number | null } = { pid: 4242, exitCode: null }
    const calls: string[][] = []
    const fake = async (args: string[]) => {
      calls.push(args)
      if (args[0] === "lsof") return { returncode: 0, stdout: "emulator 4242 user 25u IPv4 0t0 TCP 127.0.0.1:5580 (LISTEN)" }
      if (args.at(-1) === "devices") return { returncode: 0, stdout: "List of devices attached\nemulator-5580\tdevice\n" }
      if (args.at(-1) === "name") return { returncode: 0, stdout: "tend-phone\nOK\n" }
      if (args.includes("uninstall")) child.exitCode = 0
      return { returncode: 0, stdout: "" }
    }
    expect(await ownedAdbOperation(root, process.env, "adb", devices[0]!, child, "uninstall", ["uninstall", "dev.tend.qa.r1234567890abcdef"], 10, fake)).toBe("ran")
    const count = calls.length
    expect(await ownedAdbOperation(root, process.env, "adb", devices[0]!, child, "kill", ["emu", "kill"], 10, fake)).toBe("child-exited")
    expect(calls).toHaveLength(count)
    child.exitCode = null
    const wrongPort = async (args: string[]) => { calls.push(args); return { returncode: 0, stdout: "another 77 user TCP 127.0.0.1:5582 (LISTEN)" } }
    expect(await ownedAdbOperation(root, process.env, "adb", devices[0]!, child, "remove-xml", ["shell", "rm", "-f", "/sdcard/tend-qa-window.xml"], 10, wrongPort)).toBe("ownership-lost")
    expect(calls.at(-1)![0]).toBe("lsof")
    child.exitCode = null
    const racing = async (args: string[]) => {
      calls.push(args)
      if (args[0] === "lsof") return { returncode: 0, stdout: "emulator 4242 user TCP 127.0.0.1:5580 (LISTEN)" }
      if (args.at(-1) === "devices") return { returncode: 0, stdout: "List of devices attached\nemulator-5580\tdevice\n" }
      if (args.at(-1) === "name") { child.exitCode = 0; return { returncode: 0, stdout: "tend-phone\nOK\n" } }
      throw new Error("destructive ADB command ran after owned child exit")
    }
    expect(await ownedAdbOperation(root, process.env, "adb", devices[0]!, child, "uninstall-race", ["uninstall", "dev.tend.qa.r1234567890abcdef"], 10, racing)).toBe("child-exited")
    expect(calls.at(-1)!.at(-1)).toBe("name")
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test("pre-install and input mutations refuse a reused serial or child exit before command dispatch", async () => {
  const root = mkdtempSync("/private/tmp/tend-android-install-owner-test-")
  try {
    const child: { pid: number; exitCode: number | null } = { pid: 4242, exitCode: null }
    const calls: string[][] = []
    const exiting = async (args: string[]) => {
      calls.push(args)
      if (args[0] === "lsof") return { returncode: 0, stdout: "emulator 4242 user TCP 127.0.0.1:5580 (LISTEN)" }
      if (args.at(-1) === "devices") return { returncode: 0, stdout: "List of devices attached\nemulator-5580\tdevice\n" }
      if (args.at(-1) === "name") { child.exitCode = 0; return { returncode: 0, stdout: "tend-phone\nOK\n" } }
      throw new Error("install reached a reused serial")
    }
    await expect(ownedAdbCommand(root, process.env, "adb", devices[0]!, child, "install", ["install", "qa.apk"], 10, undefined, exiting)).rejects.toThrow("child-exited")
    expect(calls.at(-1)!.at(-1)).toBe("name")
    child.exitCode = null
    const transferred = async (args: string[]) => {
      calls.push(args)
      if (args[0] === "lsof") return { returncode: 0, stdout: "emulator 4242 user TCP 127.0.0.1:5580 (LISTEN)" }
      if (args.at(-1) === "devices") return { returncode: 0, stdout: "List of devices attached\nemulator-5582\tdevice\n" }
      throw new Error("input reached another serial")
    }
    await expect(ownedAdbCommand(root, process.env, "adb", devices[0]!, child, "type-code", ["shell", "input", "text", "AAAAAAAA"], 10, undefined, transferred)).rejects.toThrow("ownership-lost")
    expect(calls.at(-1)!.at(-1)).toBe("devices")
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test("failed-device report keeps primary, skipped cleanup and cleanup errors", () => {
  const evidence = { formFactor: "phone", serial: "emulator-5580", status: "failed" as const, launcher: true, rejectedCode: false,
    lookupReceipts: [], screenshots: ["launcher.png"], uiDumps: [{ phase: "launcher", returncode: 137, validated: true }], shutdown: true,
    skippedCleanup: ["uninstall: child-exited"], cleanupErrors: ["data: failed"], primaryError: "lookup timed out" }
  expect(failedDeviceEvidence(devices[0]!, { evidence })).toEqual(evidence)
  expect(failedDeviceEvidence(devices[1]!, new Error("boot failed"))).toMatchObject({ formFactor: "tablet", serial: "emulator-5582", status: "failed", primaryError: "boot failed" })
})

test("APK proof requires the exact prepared launcher bytes in its native library", async () => {
  const root = mkdtempSync("/private/tmp/tend-android-apk-test-")
  try {
    const packageName = qaPackage("1234567890abcdef"), bootstrap = join(root, "qa-bootstrap"), ziproot = join(root, "zip"), apk = join(root, "qa.apk")
    const assets = join(root, "cargo/aarch64-linux-android/debug/build/tend-native-abc/out/tauri-codegen-assets")
    mkdirSync(bootstrap); mkdirSync(assets, { recursive: true })
    mkdirSync(join(ziproot, "assets"), { recursive: true }); mkdirSync(join(ziproot, "lib/arm64-v8a"), { recursive: true })
    const launcher = Buffer.from('const RELAY_ORIGIN = "http://10.0.2.2:49152";')
    const compressed = brotliCompressSync(launcher)
    writeFileSync(join(bootstrap, "launcher.js"), launcher)
    writeFileSync(join(assets, "asset.js"), compressed)
    writeFileSync(join(ziproot, "assets/tauri.conf.json"), JSON.stringify({ identifier: packageName, build: { frontendDist: bootstrap } }))
    const native = join(ziproot, "lib/arm64-v8a/libtend_native.so")
    const archive = () => {
      rmSync(apk, { force: true })
      const result = Bun.spawnSync(["zip", "-qr", apk, "assets", "lib"], { cwd: ziproot, stdout: "pipe", stderr: "pipe" })
      expect(result.exitCode).toBe(0)
    }
    writeFileSync(native, Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), compressed]))
    archive()
    const env = { ...process.env, CARGO_TARGET_DIR: join(root, "cargo") }
    const proof = await verifyEmbeddedLauncher(root, apk, bootstrap, packageName, env)
    expect(proof.launcherSha256).toMatch(/^[a-f0-9]{64}$/)
    writeFileSync(native, Buffer.from([0x7f, 0x45, 0x4c, 0x46]))
    archive()
    await expect(verifyEmbeddedLauncher(root, apk, bootstrap, packageName, env)).rejects.toThrow("does not embed")
    writeFileSync(join(ziproot, "assets/tauri.conf.json"), JSON.stringify({ identifier: "dev.michiadas.tend.mobile", build: { frontendDist: bootstrap } }))
    archive()
    await expect(verifyEmbeddedLauncher(root, apk, bootstrap, packageName, env)).rejects.toThrow("does not bind")
  } finally { rmSync(root, { recursive: true, force: true }) }
})
