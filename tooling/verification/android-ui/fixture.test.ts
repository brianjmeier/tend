import { expect, test } from "bun:test"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { devices, emulatorRelayOrigin, invalidCodeFor, launcherVisible, listedSerials, lookupRefused, prepare, qaPackage, serials } from "./fixture"

test("Android QA identity and host alias cannot be confused with a release package or public relay", () => {
  expect(qaPackage("1234567890abcdef")).toBe("dev.tend.qa.r1234567890abcdef")
  expect(() => qaPackage("dev.michiadas.tend.mobile")).toThrow()
  expect(emulatorRelayOrigin("http://127.0.0.1:49152")).toBe("http://10.0.2.2:49152")
  for (const origin of ["http://localhost:49152", "http://0.0.0.0:49152", "https://127.0.0.1:49152", "http://127.0.0.1:49152/other"]) {
    expect(() => emulatorRelayOrigin(origin)).toThrow()
  }
  expect(devices.map(device => device.serial)).toEqual(["emulator-5580", "emulator-5582"])
  expect(new Set(devices.map(device => device.avd)).size).toBe(2)
})

test("ADB inventory distinguishes an owned serial from offline or unrelated devices", () => {
  expect(serials("List of devices attached\nemulator-5580\tdevice\nemulator-5582\toffline\nR58N\tdevice product:other\n")).toEqual(new Set(["emulator-5580", "R58N"]))
  expect(listedSerials("List of devices attached\nemulator-5580\tdevice\nemulator-5582\toffline\n")).toEqual(new Set(["emulator-5580", "emulator-5582"]))
})

test("launcher and failed lookup need actual accessibility text", () => {
  const launcher = '<hierarchy><node text="" content-desc="Pairing code" bounds="[20,100][300,160]"/><node text="Scan"/></hierarchy>'
  expect(launcherVisible(launcher)).toBe(true)
  expect(launcherVisible('<node text="Tend"/>')).toBe(false)
  expect(lookupRefused('<node text="That code was not found."/>')).toBe(true)
  expect(lookupRefused('<node text="Connecting…"/>')).toBe(false)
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
