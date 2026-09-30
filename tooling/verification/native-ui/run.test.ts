/** Behavior at the command boundary. No Xcode build or simulator is started. */
import { afterEach, expect, test } from "bun:test"
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { join, basename } from "node:path"
import { tmpdir } from "node:os"
import { isDeepStrictEqual } from "node:util"
import { decodePlist, encodePlist, type Plist } from "./plist"
import { HarnessFailure, type Command, type CommandOptions, type CommandResult } from "./command"
import { AppearanceStimulus, appBuildEnv, appInputs, digest, executionSpec, persistJson, prepareBootstrap, prepareSigning,
  qaSigning, recordBuild, runNativeTest, runnerInputs, runStage, sourceHashes, treeHashes, verifyTestInputs, type Manifest } from "./run"

const DEVICE = "12345678-1234-1234-1234-123456789ABC"
const BUNDLE = "dev.tend.qa.fixture"
const ENTITLEMENTS = { "application-identifier": BUNDLE, "keychain-access-groups": [BUNDLE] }
const SIGNING = { identifier: BUNDLE, signature: "adhoc" as const, entitlements: ENTITLEMENTS }
const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })
const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"))
const readPlist = (path: string): any => decodePlist(readFileSync(path))
const failureOf = async (operation: Promise<unknown>): Promise<HarnessFailure> => {
  try { await operation } catch (error) { expect(error).toBeInstanceOf(HarnessFailure); return error as HarnessFailure }
  throw new Error("Expected harness refusal")
}
const attempt = (manifest: Manifest) => manifest.attempts!.at(-1)!

function otoolOutput(entitlements: Plist) {
  const data = encodePlist(entitlements), rows: string[] = []
  for (let offset = 0; offset < data.length; offset += 16) {
    const words: string[] = []
    for (let index = offset; index < Math.min(offset + 16, data.length); index += 4) {
      const part = data.subarray(index, Math.min(index + 4, data.length))
      words.push(...(part.length === 4 ? [Buffer.from(part).reverse().toString("hex")] : [...part].map(byte => byte.toString(16).padStart(2, "0"))))
    }
    rows.push(offset.toString(16).padStart(16, "0") + "\t" + words.join(" "))
  }
  return rows.join("\n")
}

class Commands {
  calls: string[] = []
  failures: Record<string, unknown> = {}
  shutdownCode = 0
  name = ""
  entitlements: Plist | null = ENTITLEMENTS
  state = "Shutdown"
  async run(args: string[], options: CommandOptions): Promise<CommandResult> {
    const operation = args[0] === "xcrun" && args[1] === "simctl" ? args[2]! : args[1]!
    this.calls.push(operation)
    if (["create", "shutdown", "list", "-version"].includes(operation)) {
      expect(options.timeout).toBeGreaterThan(0)
      expect(options.timeout).toBeLessThanOrEqual(30)
    }
    if (operation === "create") this.name = args[3]!
    if (Object.hasOwn(this.failures, operation)) throw this.failures[operation]
    let output = ""
    if (operation === "create") output = DEVICE
    else if (operation === "--display") output = `Identifier=${BUNDLE}\nSignature=adhoc\nTeamIdentifier=not set\n` + encodePlist({}).toString()
    else if (operation === "otool") output = this.entitlements === null ? "" : otoolOutput(this.entitlements)
    else if (operation === "-version") output = "Xcode fixture"
    else if (operation === "list") output = JSON.stringify({ devices: { runtime: [{ udid: DEVICE, name: this.name, state: this.state }] } })
    else if (operation === "shutdown") this.state = "Shutdown"
    writeFileSync(options.log, output)
    await options.observe?.()
    return { returncode: operation === "shutdown" ? this.shutdownCode : 0, stdout: output }
  }
  command: Command = (args, options) => this.run(args, options)
}

class BuildCommands extends Commands {
  steps: { args: string[]; env: NodeJS.ProcessEnv; cwd: string; log: string }[] = []
  overlay: any
  settings: any
  buildEntitlements: any
  constructor(readonly app?: string) { super() }
  override async run(args: string[], options: CommandOptions): Promise<CommandResult> {
    if (args[0] === "bun" && args[1] === "run" && args[2] === "build:mobile") {
      this.steps.push({ args, env: options.env, cwd: options.cwd, log: options.log })
      const dist = join(options.cwd, "apps/mobile/web/dist")
      mkdirSync(dist, { recursive: true })
      writeFileSync(join(dist, "index.html"), '<script type="module" src="./assets/app.js"></script>')
      return { returncode: 0, stdout: "" }
    }
    if (args[1] !== "ios" && !["bash", "xcodegen"].includes(args[0]!)) return super.run(args, options)
    this.steps.push({ args, env: options.env, cwd: options.cwd, log: options.log })
    if (args[0] === "xcodegen") {
      this.overlay = readJson(join(options.cwd, args[args.indexOf("--spec") + 1]!))
      this.settings = this.overlay.targets["tend-native_iOS"].settings.base
      this.buildEntitlements = readPlist(this.settings["CODE_SIGN_ENTITLEMENTS[sdk=iphonesimulator*]"])
    }
    if (args.includes("build") && this.app) writeFileSync(join(this.app, "app"), "artifact signed by Xcode")
    return { returncode: 0, stdout: "" }
  }
}

class AppearanceCommands extends Commands {
  phases: [number, string][] = [[0, "light"], [1, "dark"], [2, "light"], [3, "dark"]]
  appearance = "light"
  ready = false
  primary?: Error
  failure?: Error
  readback?: string
  shutdownAfterTest = true
  restoreFailure?: Error
  spec?: string
  override async run(args: string[], options: CommandOptions): Promise<CommandResult> {
    if (args[0] === "xcrun" && args[2] === "ui") {
      expect(args[3]).toBe(DEVICE)
      expect(options.timeout).toBeLessThanOrEqual(2)
      if (this.state !== "Booted" || !this.ready) throw new Error("appearance service not ready")
      if (args.length === 6) {
        if (basename(options.log) === "appearance-restore.log" && this.restoreFailure) throw this.restoreFailure
        if (this.failure && args[5] === "dark") throw this.failure
        this.appearance = args[5]!
      }
      const output = this.readback ?? this.appearance
      writeFileSync(options.log, output)
      return { returncode: 0, stdout: output }
    }
    if (args.includes("bootstatus")) { expect(args.slice(3)).toEqual([DEVICE, "-b"]); this.state = "Booted"; this.ready = true }
    if (args.includes("boot")) throw new Error("must use bootstatus for running or shut-down devices")
    if (args.includes("shutdown")) this.ready = false
    if (args.includes("test-without-building")) {
      this.state = "Booted"; this.ready = true
      this.spec = args[args.indexOf("-xctestrun") + 1]!
      const nonce = readPlist(this.spec).Smoke.EnvironmentVariables.TEND_QA_APPEARANCE_NONCE
      writeFileSync(options.log, "test startup\n")
      try {
        for (const [index, phase] of this.phases) {
          const marker = `TEND_QA_APPEARANCE:${nonce}:${index}:${phase}\n`
          appendFileSync(options.log, marker.slice(0, 20))
          const previous = this.appearance
          await options.observe!()
          expect(this.appearance).toBe(previous)
          appendFileSync(options.log, marker.slice(20))
          await options.observe!()
        }
        if (this.primary) throw this.primary
        return { returncode: 0, stdout: "" }
      } finally { if (this.shutdownAfterTest) { this.state = "Shutdown"; this.ready = false } }
    }
    return super.run(args, options)
  }
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "tend-native-run-")); roots.push(root)
  const write = (path: string, data: string | Buffer) => {
    const target = join(root, path)
    mkdirSync(join(target, ".."), { recursive: true }); writeFileSync(target, data)
  }
  write("candidate/native/tend-shell/src/lib.rs", "reviewed source")
  write("candidate/package.json", "{}")
  write("qa.tauri.json", JSON.stringify({ identifier: BUNDLE }))
  const signingInputs = prepareSigning(root, BUNDLE)
  write("runner/LauncherSmoke.swift", "original assertions")
  write("runner/project.json", "{}")
  const appRelative = "candidate/native/tend-shell/gen/apple/build/arm64-sim/QA.app"
  const app = join(root, appRelative)
  write(appRelative + "/app", "compiled app")
  write(appRelative + "/Info.plist", encodePlist({ CFBundleIdentifier: BUNDLE, CFBundleSupportedPlatforms: ["iPhoneSimulator"], CFBundleExecutable: "app" }))
  const products = join(root, "derived/Build/Products")
  write("derived/Build/Products/Runner.app/runner", "compiled assertions")
  write("derived/Build/Products/smoke.xctestrun", encodePlist({ __xctestrun_metadata__: { FormatVersion: 1 },
    Smoke: { TestHostPath: "__TESTROOT__/Runner.app", TestBundlePath: "__TESTHOST__/PlugIns/Smoke.xctest" } }))
  const manifest: Manifest = { bundleIdentifier: BUNDLE, app, runtime: "runtime", deviceType: "device", qaSigningSha256: signingInputs }
  recordBuild(root, manifest, "app", appInputs(root), app, { signing: SIGNING })
  recordBuild(root, manifest, "runner", runnerInputs(root), products)
  return { root, app, products, manifest, write,
    native: (commands = new Commands(), persist = persistJson) => runNativeTest(root, manifest, {}, { command: commands.command, persist }),
    paired: (commands: Commands) => { manifest.mode = "paired"; return runNativeTest(root, manifest, {}, { command: commands.command, pairCode: "ABCDEF", formFactor: "phone" }) },
    prepareApp: () => { manifest.sourceSha256 = sourceHashes(join(root, "candidate")); manifest.qaConfigSha256 = digest(join(root, "qa.tauri.json")); persistJson(join(root, "provenance.json"), manifest) },
    enableProbe: () => {
      manifest.qaSigningSha256 = prepareSigning(root, BUNDLE, join(import.meta.dir, "AppearanceProbe.mm"))
      manifest.qaProbeSha256 = treeHashes(join(root, "qa-probe"))
      recordBuild(root, manifest, "app", appInputs(root), app, { signing: SIGNING })
    },
  }
}

test("paired acceptance needs all four host appearance phases and restores the original", async () => {
  const f = fixture()
  await expect(f.paired(new Commands())).rejects.toThrow(/appearance.*missing/)
  for (const shutdown of [true, false]) {
    const commands = new AppearanceCommands(); commands.shutdownAfterTest = shutdown
    const result = await f.paired(commands)
    expect(result.status).toBe("passed")
    expect(result.appearanceStimulus).toEqual({ applied: ["light", "dark", "light", "dark"], original: "light", restored: "light" })
    expect([commands.appearance, commands.state]).toEqual(["light", "Shutdown"])
  }
})

test("missing, duplicate and out-of-order phases fail closed and still restore and shut down", async () => {
  const f = fixture()
  const cases: [number, string][][] = [[], [[0, "light"]], [[1, "dark"]], [[0, "light"], [0, "light"]], [[0, "light"], [1, "dark"], [2, "light"], [3, "dark"], [3, "dark"]]]
  for (const phases of cases) {
    const commands = new AppearanceCommands(); commands.phases = phases
    await expect(f.paired(commands)).rejects.toThrow("appearance")
    expect([commands.appearance, commands.state]).toEqual(["light", "Shutdown"])
    expect(attempt(f.manifest).status).toBe("failed")
  }
})

test("appearance readback, timeout and restoration failures cannot become acceptance", async () => {
  const f = fixture()
  for (const option of ["failure", "readback", "restoreFailure"] as const) {
    const commands = new AppearanceCommands()
    if (option === "readback") commands.readback = "dark"
    else commands[option] = new Error("appearance refused")
    const error = await failureOf(f.paired(commands))
    expect(commands.state).toBe("Shutdown")
    if (option === "restoreFailure") {
      expect(error.primary).toBeUndefined()
      expect(error.cleanupErrors).toEqual([["appearance restoration", commands.restoreFailure]])
      expect(attempt(f.manifest).testStatus).toBe("passed")
    }
    expect(attempt(f.manifest).status).toBe("failed")
  }
})

test("native failure retains incomplete stimulus as a separate cleanup error", async () => {
  const f = fixture(), commands = new AppearanceCommands()
  commands.phases = [[0, "light"], [1, "dark"]]; commands.primary = new Error("pixel predicate failed")
  const error = await failureOf(f.paired(commands))
  expect(error.primary).toBe(commands.primary)
  expect(error.cleanupErrors.map(([label]) => label)).toEqual(["appearance stimulus"])
  expect([commands.appearance, commands.state]).toEqual(["light", "Shutdown"])
})

test("wrong nonce, incomplete markers and excessive backlog refuse without changing appearance", async () => {
  const f = fixture(), log = join(f.root, "invalid-marker.log")
  for (const content of ["TEND_QA_APPEARANCE:other:0:light\n", "TEND_QA_APPEARANCE:nonce:0:light", "x".repeat(1024 * 1024 + 1), "x".repeat(65537)]) {
    writeFileSync(log, content)
    const stimulus = new AppearanceStimulus(log, "nonce", DEVICE, async () => { throw new Error("unexpected device call") })
    await expect((async () => { await stimulus.observe(); stimulus.finish() })()).rejects.toThrow("appearance")
    expect(stimulus.original).toBeNull()
  }
})

test("source, runner, config, signing and artifact tampering refuse before any command", async () => {
  const f = fixture()
  for (const path of ["candidate/native/tend-shell/src/lib.rs", "candidate/new-source.ts", "qa.tauri.json",
    "candidate/native/tend-shell/gen/apple/build/arm64-sim/QA.app/app", "runner/LauncherSmoke.swift", "runner/project.json",
    "derived/Build/Products/Runner.app/runner", "qa.entitlements", "qa-project.json"]) {
    const target = join(f.root, path), previous = existsSync(target) ? readFileSync(target) : undefined
    f.write(path, "changed")
    const commands = new Commands()
    await expect(f.native(commands)).rejects.toThrow("drift")
    expect(commands.calls).toEqual([])
    if (previous) writeFileSync(target, previous); else rmSync(target)
  }
  f.write("candidate/native/tend-shell/gen/apple/generated.swift", "generated")
  verifyTestInputs(f.root, f.manifest)
})

test("missing signing binding and altered identity refuse before simulator creation", async () => {
  const f = fixture(), record = f.manifest.builds!.app!
  delete record.signing
  await expect(f.native()).rejects.toThrow("signing")
  record.signing = { ...SIGNING, identifier: "dev.tend.qa.other" }
  const commands = new Commands()
  await expect(f.native(commands)).rejects.toThrow("signing binding drift")
  expect(commands.calls).toEqual([])
  record.signing = SIGNING
  for (const entitlements of [null, {}, { ...ENTITLEMENTS, "application-identifier": "dev.tend.qa.other" },
    { ...ENTITLEMENTS, "keychain-access-groups": ["dev.tend.qa.other"] }, { ...ENTITLEMENTS, "keychain-access-groups": [BUNDLE, "dev.tend.qa.other"] }]) {
    const command = new Commands(); command.entitlements = entitlements
    await expect(f.native(command)).rejects.toThrow("signing")
    expect(command.calls).not.toContain("create")
  }
  const invalid = new Commands(); invalid.failures["--verify"] = new Error("codesign refused")
  await expect(f.native(invalid)).rejects.toThrow("codesign refused")
  expect(invalid.calls).not.toContain("create")
})

test("artifact or signing drift during creation refuses launch and cleans the owned device", async () => {
  for (const mutateSigning of [true, false]) {
    const f = fixture()
    class Drifting extends Commands {
      override async run(args: string[], options: CommandOptions) {
        const result = await super.run(args, options)
        if (this.calls.at(-1) === "create") {
          if (mutateSigning) this.entitlements = { ...ENTITLEMENTS, "keychain-access-groups": ["dev.tend.qa.other"] }
          else writeFileSync(join(f.app, "app"), "changed after initial verification")
        }
        return result
      }
    }
    const commands = new Drifting()
    const error = await failureOf(f.native(commands))
    expect(String(error.primary)).toContain(mutateSigning ? "signing" : "artifact drift")
    expect(commands.calls).not.toContain("test-without-building")
    expect(commands.calls.slice(-2)).toEqual(["shutdown", "list"])
  }
})

test("app stage binds only a simulator artifact signed with private QA inputs", async () => {
  const f = fixture(); f.prepareApp()
  const commands = new BuildCommands(f.app)
  await runStage("app", f.root, { command: commands.command })
  expect(commands.steps.map(({ args }) => args.slice(0, 2))).toEqual([
    ["bun", "run"], [join(f.root, "candidate/node_modules/.bin/tauri"), "ios"], ["bash", "-c"], ["xcodegen", "generate"],
    [join(f.root, "candidate/node_modules/.bin/tauri"), "ios"],
  ])
  expect(commands.steps[0]).toMatchObject({ args: ["bun", "run", "build:mobile"], cwd: join(f.root, "candidate"), log: join(f.root, "app-mobile-build.log") })
  for (const { args, env } of commands.steps) {
    expect(args).not.toContain("--no-sign"); expect(env.XCODE_XCCONFIG_FILE).toBeUndefined(); expect(env.APPLE_DEVELOPMENT_TEAM).toBeUndefined()
  }
  expect(commands.buildEntitlements).toEqual(ENTITLEMENTS)
  expect(commands.overlay).toEqual(readJson(join(f.root, "qa-project.json")))
  expect(commands.settings).toEqual(Object.fromEntries(Object.entries({ CODE_SIGN_IDENTITY: "-", CODE_SIGN_STYLE: "Manual",
    CODE_SIGNING_ALLOWED: "YES", CODE_SIGNING_REQUIRED: "YES", DEVELOPMENT_TEAM: "", PROVISIONING_PROFILE: "",
    PROVISIONING_PROFILE_SPECIFIER: "", CODE_SIGN_ENTITLEMENTS: join(f.root, "qa.entitlements") }).map(([key, value]) => [`${key}[sdk=iphonesimulator*]`, value])))
  const binding = readJson(join(f.root, "provenance.json")).builds.app
  expect(binding.signing).toEqual(SIGNING)
  expect(binding.artifacts.app).toBe(digest(join(f.app, "app")))
})

test("app stage requires a fresh real mobile dist before native commands", async () => {
  for (const output of ["missing", "empty-index", "symlink"] as const) {
    const f = fixture(); f.prepareApp()
    f.write("candidate/apps/mobile/web/dist/stale.txt", "old build")
    class NoMobileDist extends BuildCommands {
      override async run(args: string[], options: CommandOptions): Promise<CommandResult> {
        if (args[0] !== "bun") return super.run(args, options)
        this.steps.push({ args, env: options.env, cwd: options.cwd, log: options.log })
        if (output === "symlink") {
          f.write("elsewhere/index.html", "external")
          symlinkSync(join(f.root, "elsewhere"), join(options.cwd, "apps/mobile/web/dist"))
        } else if (output === "empty-index") {
          f.write("candidate/apps/mobile/web/dist/index.html", "")
        }
        return { returncode: 0, stdout: "" }
      }
    }
    const commands = new NoMobileDist()
    await expect(runStage("app", f.root, { command: commands.command })).rejects.toThrow("real nonempty mobile dist")
    expect(commands.steps.map(step => step.args[0])).toEqual(["bun"])
    expect(readJson(join(f.root, "provenance.json")).builds.app).toBeUndefined()
  }
})

test("mobile build preserves paired QA bootstrap binding and refuses drift", async () => {
  for (const mutate of [false, true]) {
    const f = fixture()
    f.write("candidate/apps/mobile/bootstrap/index.html", '<script type="module" src="./launcher.js"></script>')
    f.write("candidate/apps/mobile/bootstrap/launcher.js", 'const RELAY_ORIGIN = "https://tend-relay.tend-relay.workers.dev";')
    const flavor = prepareBootstrap(f.root, "http://127.0.0.1:49152")
    f.manifest.bootstrapFlavor = flavor
    f.write("qa.tauri.json", JSON.stringify({ identifier: BUNDLE, build: { frontendDist: join(f.root, "qa-bootstrap") } }))
    f.prepareApp()
    class PairedBuild extends BuildCommands {
      override async run(args: string[], options: CommandOptions): Promise<CommandResult> {
        const result = await super.run(args, options)
        if (mutate && args[0] === "bun") f.write("qa-bootstrap/launcher.js", "changed during mobile build")
        return result
      }
    }
    const commands = new PairedBuild(f.app)
    if (mutate) {
      await expect(runStage("app", f.root, { command: commands.command })).rejects.toThrow("Prepared input drift during mobile web build")
      expect(commands.steps.map(step => step.args[0])).toEqual(["bun"])
      expect(readJson(join(f.root, "provenance.json")).builds.app).toBeUndefined()
    } else {
      await runStage("app", f.root, { command: commands.command })
      const saved = readJson(join(f.root, "provenance.json"))
      expect(saved.bootstrapFlavor).toEqual(flavor)
      expect(saved.builds.app.inputs.qaBootstrap).toEqual(flavor.prepared)
      expect(saved.builds.app.inputs.source).toEqual(f.manifest.sourceSha256)
      expect(readJson(join(f.root, "qa.tauri.json")).build.frontendDist).toBe(join(f.root, "qa-bootstrap"))
    }
  }
})

test("mobile build failure stops before native packaging", async () => {
  const f = fixture(); f.prepareApp()
  class FailedMobileBuild extends BuildCommands {
    override async run(args: string[], options: CommandOptions): Promise<CommandResult> {
      if (args[0] === "bun") throw new Error("mobile web build failed")
      return super.run(args, options)
    }
  }
  const commands = new FailedMobileBuild()
  await expect(runStage("app", f.root, { command: commands.command })).rejects.toThrow("mobile web build failed")
  expect(commands.steps).toEqual([])
  expect(readJson(join(f.root, "provenance.json")).builds.app).toBeUndefined()
})

test("failed project generation or signing cannot leave a successful build binding", async () => {
  for (const failedGeneration of [true, false]) {
    const f = fixture(); f.prepareApp()
    class BrokenBuild extends BuildCommands {
      override async run(args: string[], options: CommandOptions) {
        if (failedGeneration && args[0] === "xcodegen") throw new Error("cancel generation")
        return super.run(args, options)
      }
    }
    const commands = new BrokenBuild(); if (!failedGeneration) commands.entitlements = null
    await expect(runStage("app", f.root, { command: commands.command })).rejects.toThrow(failedGeneration ? "cancel generation" : "signing")
    expect(readJson(join(f.root, "provenance.json")).builds.app).toBeUndefined()
    if (failedGeneration) expect(commands.steps.some(({ args }) => args.includes("build"))).toBe(false)
  }
})

test("app build strips inherited real credentials and rejects changed prepared signing", async () => {
  const keys = ["IOS_CERTIFICATE", "IOS_CERTIFICATE_PASSWORD", "IOS_MOBILE_PROVISION", "APPLE_API_KEY", "APPLE_API_ISSUER", "APPLE_API_KEY_PATH", "APPLE_DEVELOPMENT_TEAM", "XCODE_XCCONFIG_FILE"]
  const inherited: NodeJS.ProcessEnv = { ...Object.fromEntries(keys.map(key => [key, "unrelated credential"])), PATH: "kept" }
  expect(appBuildEnv(inherited)).toEqual({ PATH: "kept" })
  expect(inherited.APPLE_DEVELOPMENT_TEAM).toBe("unrelated credential")
  const f = fixture(); f.prepareApp(); f.write("qa-project.json", "changed")
  const commands = new Commands()
  await expect(runStage("app", f.root, { command: commands.command })).rejects.toThrow("signing input drift")
  expect(commands.calls).toEqual([])
})

test("build binding refuses input drift during compilation", () => {
  const f = fixture(), before = runnerInputs(f.root)
  f.write("runner/LauncherSmoke.swift", "edited during compilation")
  expect(() => recordBuild(f.root, f.manifest, "runner", before, f.products)).toThrow("drift")
})

test("manifest failure after creation still shuts down the owned device", async () => {
  const f = fixture(), commands = new Commands(); let writes = 0
  const error = await failureOf(f.native(commands, (path, value) => { if (++writes === 1) throw new Error("first manifest write failed"); persistJson(path, value) }))
  expect(String(error.primary)).toContain("first manifest")
  expect(commands.calls.slice(-2)).toEqual(["shutdown", "list"])
  expect(readJson(join(f.root, "provenance.json")).attempts.at(-1).status).toBe("failed")
})

test("cancellation reaches active work while bounded device cleanup remains admitted", async () => {
  const f = fixture(), abort = new AbortController(), primary = new Error("stage cancelled")
  class Cancelled extends Commands {
    override async run(args: string[], options: CommandOptions) {
      if (args.includes("test-without-building")) {
        expect(options.signal).toBe(abort.signal)
        abort.abort(primary)
        options.signal!.throwIfAborted()
      }
      if (abort.signal.aborted) expect(options.signal).toBeUndefined()
      return super.run(args, options)
    }
  }
  const commands = new Cancelled()
  const error = await failureOf(runNativeTest(f.root, f.manifest, {}, { command: commands.command, signal: abort.signal }))
  expect(error.primary).toBe(primary)
  expect(error.cleanupErrors).toEqual([])
  expect(commands.calls.slice(-2)).toEqual(["shutdown", "list"])
  expect(attempt(f.manifest).status).toBe("failed")
})

test("primary and every cleanup failure survive, with fallback outcome evidence", async () => {
  const f = fixture(), commands = new Commands(), primary = new Error("native test failed")
  commands.failures = { "test-without-building": primary, shutdown: new Error("shutdown denied"), list: new Error("list denied") }
  const writes: string[] = []
  const error = await failureOf(f.native(commands, (path, value) => {
    writes.push(path)
    if (writes.length > 1 && basename(path) === "provenance.json") throw new Error("final manifest write failed")
    persistJson(path, value)
  }))
  expect(error.primary).toBe(primary)
  expect(error.cleanupErrors.map(([label]) => label)).toEqual(["shutdown", "list", "manifest"])
  expect(readJson(writes.at(-1)!).status).toBe("failed")
})

test("shutdown must be verified even after a passed test or a nonzero shutdown exit", async () => {
  const f = fixture(), failed = new Commands(); failed.failures.shutdown = new Error("shutdown timeout")
  await expect(f.native(failed)).rejects.toThrow("shutdown timeout")
  expect(attempt(f.manifest).testStatus).toBe("passed")
  expect(attempt(f.manifest).status).toBe("failed")
  const already = new Commands(); already.shutdownCode = 149
  expect((await f.native(already)).status).toBe("passed")
})

test("version failure creates no simulator; uncertain creation reconciles only its exact name", async () => {
  const f = fixture(), version = new Commands(); version.failures["-version"] = new Error("version timeout")
  await expect(f.native(version)).rejects.toThrow("version timeout")
  expect(version.calls).not.toContain("create")
  const creation = new Commands(); creation.failures.create = new Error("create timeout")
  const error = await failureOf(f.native(creation))
  expect(error.primary).toBe(creation.failures.create)
  expect(creation.calls.slice(-3)).toEqual(["list", "shutdown", "list"])
  expect(attempt(f.manifest).simulator).toBe(DEVICE)
})

test("bootstrap flavor is loopback-only, exact and bound before launch", async () => {
  const f = fixture(), original = 'const RELAY_ORIGIN = "https://tend-relay.tend-relay.workers.dev";\n'
  const bootstrap = join(f.root, "candidate/apps/mobile/bootstrap")
  f.write("candidate/apps/mobile/bootstrap/index.html", '<script type="module" src="./launcher.js"></script>\n')
  f.write("candidate/apps/mobile/bootstrap/launcher.js", original)
  f.write("candidate/apps/mobile/bootstrap/pair-url.js", "unchanged companion")
  for (const origin of ["https://example.com", "http://localhost:1234", "http://127.0.0.1:1234/path", "http://127.0.0.1:1234/", "http://user@127.0.0.1:1234", "http://127.0.0.1:1234?x=1"]) {
    expect(() => prepareBootstrap(f.root, origin)).toThrow("loopback")
  }
  const flavor = prepareBootstrap(f.root, "http://127.0.0.1:49152")
  expect(readFileSync(join(bootstrap, "launcher.js"), "utf8")).toBe(original)
  expect(readFileSync(join(f.root, "qa-bootstrap/launcher.js"), "utf8")).toBe('const RELAY_ORIGIN = "http://127.0.0.1:49152";\n')
  expect(readFileSync(join(f.root, "qa-bootstrap/index.html"), "utf8")).toBe(readFileSync(join(bootstrap, "index.html"), "utf8"))
  expect(readFileSync(join(f.root, "qa-bootstrap/pair-url.js"), "utf8")).toBe("unchanged companion")
  expect(flavor.origin).toBe("http://127.0.0.1:49152")
  expect(flavor.original).toEqual(treeHashes(bootstrap))
  expect(flavor.prepared).toEqual(treeHashes(join(f.root, "qa-bootstrap")))
  expect(Object.keys(flavor.original).sort()).toEqual(["index.html", "launcher.js", "pair-url.js"])
  expect(Object.entries(flavor.prepared).filter(([path, hash]) => hash !== flavor.original[path]).map(([path]) => path)).toEqual(["launcher.js"])
  recordBuild(f.root, f.manifest, "app", appInputs(f.root), f.app, { signing: SIGNING })
  f.write("qa-bootstrap/pair-url.js", "changed companion")
  const commands = new Commands()
  await expect(f.native(commands)).rejects.toThrow("input drift")
  expect(commands.calls).toEqual([])
  for (const launcher of ["no literal", original + original]) {
    const bad = fixture()
    bad.write("candidate/apps/mobile/bootstrap/index.html", '<script type="module" src="./launcher.js"></script>\n')
    bad.write("candidate/apps/mobile/bootstrap/launcher.js", launcher)
    expect(() => prepareBootstrap(bad.root, "http://127.0.0.1:49152")).toThrow("exactly one")
    expect(existsSync(join(bad.root, "qa-bootstrap"))).toBe(false)
  }
})

test("source snapshot binds an in-tree directory alias without following it", () => {
  const f = fixture(), candidate = join(f.root, "candidate")
  f.write("candidate/examples/stations/brian/lib/shared.ts", "shared source")
  mkdirSync(join(candidate, "examples/stations/brian/stations/backlog"), { recursive: true })
  symlinkSync("../../lib", join(candidate, "examples/stations/brian/stations/backlog/lib"))
  const hashes = sourceHashes(candidate)
  expect(hashes["examples/stations/brian/lib/shared.ts"]).toBe(digest(join(candidate, "examples/stations/brian/lib/shared.ts")))
  expect(hashes["examples/stations/brian/stations/backlog/lib"]).toMatch(/^[0-9a-f]{64}$/)
  expect(hashes["examples/stations/brian/stations/backlog/lib/shared.ts"]).toBeUndefined()
  expect(() => treeHashes(candidate)).toThrow("Unbound directory symlink")
})

test("source snapshot binds alias target even when target bytes match", () => {
  const f = fixture(), candidate = join(f.root, "candidate"), alias = join(candidate, "alias")
  f.write("candidate/one/shared.ts", "same source")
  f.write("candidate/two/shared.ts", "same source")
  symlinkSync("one", alias)
  const first = sourceHashes(candidate)
  rmSync(alias)
  symlinkSync("two", alias)
  const second = sourceHashes(candidate)
  expect(first.one).toBeUndefined()
  expect(first.alias).not.toBe(second.alias)
  expect(first["one/shared.ts"]).toBe(second["one/shared.ts"])
  expect(first["two/shared.ts"]).toBe(second["two/shared.ts"])
})

test("source snapshot records a __proto__ symlink and its retargeting through JSON", () => {
  const f = fixture(), candidate = join(f.root, "candidate"), alias = join(candidate, "__proto__")
  f.write("candidate/one", "same bytes")
  f.write("candidate/two", "same bytes")
  symlinkSync("one", alias)
  const first = sourceHashes(candidate)
  expect(Object.hasOwn(first, "__proto__")).toBe(true)
  expect(Object.hasOwn(JSON.parse(JSON.stringify(first)), "__proto__")).toBe(true)
  expect(isDeepStrictEqual(first, JSON.parse(JSON.stringify(first)))).toBe(true)
  rmSync(alias)
  symlinkSync("two", alias)
  const second = sourceHashes(candidate)
  expect(second["__proto__"]).not.toBe(first["__proto__"])
  expect(JSON.stringify(second)).not.toBe(JSON.stringify(first))
})

test("ordinary __proto__ files remain bound in source and artifact hashes", () => {
  const f = fixture(), candidate = join(f.root, "candidate")
  f.write("candidate/__proto__", "first")
  for (const hashes of [sourceHashes, treeHashes]) {
    const first = hashes(candidate)
    expect(Object.hasOwn(first, "__proto__")).toBe(true)
    expect(first["__proto__"]).toBe(digest(join(candidate, "__proto__")))
    expect(Object.hasOwn(JSON.parse(JSON.stringify(first)), "__proto__")).toBe(true)
    expect(isDeepStrictEqual(first, JSON.parse(JSON.stringify(first)))).toBe(true)
    f.write("candidate/__proto__", "second")
    expect(hashes(candidate)["__proto__"]).not.toBe(first["__proto__"])
    f.write("candidate/__proto__", "first")
  }
})

test("source snapshot refuses external, escaped, and excluded symlink targets", () => {
  const f = fixture(), candidate = join(f.root, "candidate"), alias = join(candidate, "alias")
  f.write("outside.txt", "external")
  f.write("candidate/node_modules/private.ts", "excluded")
  f.write("candidate/.git/config", "excluded")
  for (const target of [join(f.root, "outside.txt"), "../outside.txt", "node_modules", ".git/config"]) {
    symlinkSync(target, alias)
    expect(() => sourceHashes(candidate)).toThrow(/symlink/)
    rmSync(alias)
  }
})

test("source snapshot refuses directory alias cycles", () => {
  const f = fixture(), candidate = join(f.root, "candidate")
  mkdirSync(join(candidate, "one"))
  mkdirSync(join(candidate, "two"))
  symlinkSync("..", join(candidate, "one/root"))
  expect(() => sourceHashes(candidate)).toThrow(/cycle/)
  rmSync(join(candidate, "one/root"))
  symlinkSync("../two", join(candidate, "one/other"))
  symlinkSync("../one", join(candidate, "two/other"))
  expect(() => sourceHashes(candidate)).toThrow(/cycle/)
})

test("pairing secrets live only in the mode-0600 execution spec and overrides do not mutate preparation", async () => {
  const f = fixture(); f.manifest.mode = "paired"
  class PairingCommands extends AppearanceCommands {
    override async run(args: string[], options: CommandOptions) {
      if (args.includes("test-without-building")) {
        const path = args[args.indexOf("-xctestrun") + 1]!
        expect(readPlist(path).Smoke.EnvironmentVariables.TEND_QA_PAIR_CODE).toBe("ABCD EFGH")
        expect(statSync(path).mode & 0o777).toBe(0o600)
      }
      if (args.includes("create")) expect(args.at(-2)).toBe("phone-device")
      return super.run(args, options)
    }
  }
  const commands = new PairingCommands()
  const result = await runNativeTest(f.root, f.manifest, {}, { command: commands.command, pairCode: "ABCD EFGH", deviceType: "phone-device", formFactor: "phone" })
  expect(result.deviceType).toBe("phone-device")
  expect(f.manifest.deviceType).toBe("device")
  expect(existsSync(commands.spec!)).toBe(false)
  expect(readFileSync(join(f.root, "provenance.json"), "utf8")).not.toContain("ABCD EFGH")
})

test("execution specs support both Xcode formats and preserve unrelated plist values", () => {
  const f = fixture()
  const source = join(f.products, "smoke.xctestrun")
  writeFileSync(source, encodePlist({ __xctestrun_metadata__: { FormatVersion: 2 }, TestConfigurations: [
    { TestTargets: [{ TestHostPath: "__TESTROOT__/Runner.app", Data: Buffer.from([1, 2]), EnvironmentVariables: { existing: "kept" } }] },
  ] }))
  const out = join(f.root, "spec-attempt"); mkdirSync(out)
  const spec = executionSpec(f.root, f.manifest, out)
  const target = readPlist(spec).TestConfigurations[0].TestTargets[0]
  expect(target.TestHostPath).toBe(join(f.products, "Runner.app"))
  expect(target.Data).toEqual(Buffer.from([1, 2]))
  expect(target.EnvironmentVariables).toEqual({ existing: "kept", TEND_QA_BUNDLE_ID: BUNDLE })
  expect(target.UITargetAppPath).toBe(f.app)
})

const probeRow = { timestampMs: 123, screenStyle: 2, windowStyle: 1, windowOverride: 0, webViewStyle: 1, webViewOverride: 0,
  status: "ok", page: { matchesDark: false, eventCount: 0, appearance: "system", surface: "#ffffff" } }
function probeCommands(f: ReturnType<typeof fixture>, payload = JSON.stringify(probeRow) + "\n", primary?: Error) {
  f.write("owned-container/Documents/tend-appearance-probe.jsonl", payload)
  return new class extends Commands {
    constructor() { super(); if (primary) this.failures["test-without-building"] = primary }
    override async run(args: string[], options: CommandOptions) {
      if (args.includes("bootstatus")) {
        if (this.failures.bootstatus) throw this.failures.bootstatus
        this.state = "Booted"
      }
      if (args.includes("get_app_container")) {
        this.calls.push("get_app_container")
        if (this.failures.get_app_container) throw this.failures.get_app_container
        expect(this.state).toBe("Booted")
        expect(args).toEqual(["xcrun", "simctl", "get_app_container", DEVICE, BUNDLE, "data"])
        expect(options.timeout).toBe(10)
        return { returncode: 0, stdout: join(f.root, "owned-container") }
      }
      return super.run(args, options)
    }
  }()
}

test("appearance probe is opt-in, source-bound and collected before shutdown on success or failure", async () => {
  const f = fixture()
  expect(appInputs(f.root).qaProbe).toBeUndefined()
  f.enableProbe()
  expect(readJson(join(f.root, "qa-project.json")).targets["tend-native_iOS"].sources).toEqual([
    { path: join(f.root, "qa-probe/AppearanceProbe.mm"), compilerFlags: "-fobjc-arc" },
  ])
  for (const primary of [undefined, new Error("native failed")]) {
    const commands = probeCommands(f, undefined, primary)
    if (primary) expect((await failureOf(f.native(commands))).primary).toBe(primary)
    else expect((await f.native(commands)).status).toBe("passed")
    const probe = attempt(f.manifest).appearanceProbe!
    expect(probe.rows).toBe(1); expect(probe.sha256).toBe(digest(probe.path))
    expect(commands.calls.indexOf("get_app_container")).toBeLessThan(commands.calls.indexOf("shutdown"))
    expect(statSync(probe.path).mode & 0o777).toBe(0o600)
  }
  f.prepareApp(); f.write("qa-probe/AppearanceProbe.mm", "changed")
  const commands = new Commands()
  await expect(runStage("app", f.root, { command: commands.command })).rejects.toThrow("probe input drift")
  expect(commands.calls).toEqual([])
})

test("probe collection or readiness failure preserves the test failure and still shuts down", async () => {
  const f = fixture(); f.enableProbe()
  for (const operation of ["get_app_container", "bootstatus"]) {
    const primary = new Error("pixel assertion failed"), commands = probeCommands(f, undefined, primary)
    commands.failures[operation] = new Error("collection refused")
    const error = await failureOf(f.native(commands))
    expect(error.primary).toBe(primary)
    expect(error.cleanupErrors.map(([label]) => label)).toContain(operation === "bootstatus" ? "appearance device readiness" : "appearance probe collection")
    expect(commands.calls.slice(-2)).toEqual(["shutdown", "list"])
  }
})

test("probe rejects private fields, oversize, malformed values and symlinked Documents", async () => {
  const f = fixture(); f.enableProbe()
  for (const payload of ["", "x".repeat(262145), JSON.stringify({ url: "private-url" }) + "\n", "{}\n".repeat(121), " ".repeat(4097) + "{}\n",
    JSON.stringify({ ...probeRow, timestampMs: true }), JSON.stringify({ ...probeRow, page: { ...probeRow.page, surface: "url(private)" } })]) {
    const commands = probeCommands(f, payload)
    await expect(f.native(commands)).rejects.toThrow()
    expect(commands.calls.slice(-2)).toEqual(["shutdown", "list"])
    expect(attempt(f.manifest).appearanceProbe).toBeUndefined()
  }
  const commands = probeCommands(f)
  renameSync(join(f.root, "owned-container/Documents"), join(f.root, "outside-documents"))
  symlinkSync(join(f.root, "outside-documents"), join(f.root, "owned-container/Documents"))
  const error = await failureOf(f.native(commands))
  expect(error.primary).toBeUndefined()
  expect(error.cleanupErrors.map(([label]) => label)).toEqual(["appearance probe collection"])
  expect(attempt(f.manifest).appearanceProbe).toBeUndefined()
})
