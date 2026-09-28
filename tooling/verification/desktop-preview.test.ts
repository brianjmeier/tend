import { afterEach, expect, test } from "bun:test"
import { chmod, lstat, mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { artifactPaths, buildCommands, buildEnvironment, cleanupPreview, createPlan, finishBuild, prepareStart, seedPreview, startPreview, verifyPreviewRuntime } from "./desktop-preview"

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })
const captureReader = (expected: string) => {
  const reads: ReturnType<typeof createPlan>[] = []
  const readIdentifier = (plan: ReturnType<typeof createPlan>) => { reads.push(plan); return expected }
  return { reads, readIdentifier }
}
const fixture = async () => {
  const parent = await mkdtemp(join(await realpath("/tmp"), "tdp-"))
  roots.push(parent)
  const root = join(parent, "preview")
  await mkdir(root, { mode: 0o700 })
  const home = join(parent, "fake-home")
  const plan = createPlan(root, home, "1234abcd")
  await seedPreview(plan)
  for (const path of artifactPaths) {
    const target = join(plan.bundle, path)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, path === "Contents/Info.plist"
      ? `<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${plan.identifier}</string></dict></plist>`
      : "fixture executable", { mode: 0o700 })
  }
  const { readIdentifier } = captureReader(plan.identifier)
  await finishBuild(plan, readIdentifier)
  return { parent, root, home, plan, readIdentifier }
}

test("preview requires the reviewed Bun 1.4.2 runtime and its matching Linux cache before building", async () => {
  const cache = await mkdtemp(join(await realpath("/tmp"), "tdp-runtime-"))
  roots.push(cache)
  const runtime = { platform: "darwin" as const, version: "1.4.2", hasTerminal: true, cache }
  await writeFile(join(cache, "bun-linux-x64-baseline-v1.3.5"), "old cached runtime")
  await expect(verifyPreviewRuntime({ ...runtime, version: "1.3.5" })).rejects.toThrow("Bun 1.4.2")
  await expect(verifyPreviewRuntime(runtime)).rejects.toThrow("bun-linux-x64-baseline-v1.4.2")
  await writeFile(join(cache, "bun-linux-x64-baseline-v1.4.2"), "matching cached runtime")
  await expect(verifyPreviewRuntime(runtime)).resolves.toBeUndefined()
  await expect(verifyPreviewRuntime({ ...runtime, version: "1.4.3" })).rejects.toThrow("Bun 1.4.2")
  await expect(verifyPreviewRuntime({ ...runtime, platform: "linux" })).rejects.toThrow("macOS")
  await expect(verifyPreviewRuntime({ ...runtime, hasTerminal: false })).rejects.toThrow("PTY")
})

test("preview refuses a symlink in place of its matching Linux runtime", async () => {
  const cache = await mkdtemp(join(await realpath("/tmp"), "tdp-runtime-"))
  roots.push(cache)
  const runtime = join(cache, "bun-linux-x64-baseline-v1.4.2")
  const elsewhere = join(cache, "elsewhere")
  await writeFile(elsewhere, "runtime")
  await symlink(elsewhere, runtime)
  await expect(verifyPreviewRuntime({ platform: "darwin", version: "1.4.2", hasTerminal: true, cache })).rejects.toThrow("owned regular file")
})

test("debug build and launch keep all configured ownership separate without changing HOME", async () => {
  const { root, home, plan, readIdentifier } = await fixture()
  const commands = buildCommands(plan, "/repo", "/opt/homebrew/bin/bun")
  expect(commands.at(-1)?.argv).toEqual(["/opt/homebrew/bin/bun", "run", "tauri", "build", "--debug", "--bundles", "app", "--config", join(root, "tauri.preview.json"), "--", "--locked", "--offline"])
  const source = { ...process.env, HOME: "/inherited/home", XDG_STATE_HOME: "/inherited/state" }
  const launch = await prepareStart(root, home, readIdentifier, source)
  expect(plan.identifier).toBe("dev.tend.qa.1234abcd")
  expect(plan.appData).toBe(join(home, "Library/Application Support", plan.identifier))
  expect(launch.argv).toEqual([join(plan.bundle, "Contents/MacOS/tend-native")])
  expect(launch.environment.HOME).toBe(source.HOME)
  expect(launch.environment.XDG_STATE_HOME).toBe(plan.stateHome)
  expect(plan.stateHome).toBe(join(root, "state"))
  expect((await lstat(plan.stateHome)).mode & 0o777).toBe(0o700)
  const uid = process.getuid?.()
  if (uid === undefined) throw new Error("Preview tests require a Unix owner ID.")
  expect((await lstat(plan.stateHome)).uid).toBe(uid)
  expect(launch.environment.TEND_ALLOW_SECOND_INSTANCE).toBe("1")
  expect(launch.environment.TEND_RELAY_URL).toBe("ws://127.0.0.1:1")
  expect(JSON.parse(await readFile(join(plan.appData, "settings.json"), "utf8"))).toEqual({ appearance: "system", contextsDirectory: plan.contexts })
})

for (const fault of ["missing", "symlink", "permissive", "escaped-manifest"] as const) {
  test(`launch refuses ${fault} private state home`, async () => {
    const { root, home, plan, readIdentifier } = await fixture()
    if (fault === "missing") await rm(plan.stateHome, { recursive: true })
    if (fault === "symlink") {
      await rm(plan.stateHome, { recursive: true })
      const elsewhere = join(dirname(root), "elsewhere")
      await mkdir(elsewhere, { mode: 0o700 })
      await symlink(elsewhere, plan.stateHome)
    }
    if (fault === "permissive") await chmod(plan.stateHome, 0o755)
    if (fault === "escaped-manifest") {
      const path = join(root, "preview.json")
      const manifest = JSON.parse(await readFile(path, "utf8"))
      manifest.stateHome = join(home, ".local/state")
      await writeFile(path, JSON.stringify(manifest))
    }
    await expect(prepareStart(root, home, readIdentifier)).rejects.toThrow()
  })
}

test("cleanup refuses a replaced state-home symlink without touching its target", async () => {
  const { root, home, plan } = await fixture()
  const elsewhere = join(dirname(root), "elsewhere")
  await mkdir(elsewhere, { mode: 0o700 })
  await writeFile(join(elsewhere, "proof"), "outside state")
  await rm(plan.stateHome, { recursive: true })
  await symlink(elsewhere, plan.stateHome)
  await expect(cleanupPreview(root, home)).rejects.toThrow("owned regular directory")
  expect(await readFile(join(elsewhere, "proof"), "utf8")).toBe("outside state")
  expect(await Bun.file(join(plan.appData, "settings.json")).exists()).toBe(true)
})

for (const fault of ["missing-seed", "invalid-seed", "escaped-contexts", "wrong-profile", "wrong-identifier", "changed-binary", "wrong-owner", "symlink-seed"] as const) {
  test(`launch refuses ${fault} before producing an executable command`, async () => {
    const { root, home, plan, readIdentifier } = await fixture()
    const settings = join(plan.appData, "settings.json")
    if (fault === "missing-seed") await rm(settings)
    if (fault === "invalid-seed") await writeFile(settings, "invalid")
    if (fault === "escaped-contexts") await writeFile(settings, JSON.stringify({ appearance: "light", contextsDirectory: join(home, ".config/tend/contexts") }))
    if (fault === "wrong-profile" || fault === "wrong-identifier") {
      const path = join(root, "preview.json")
      const manifest = JSON.parse(await readFile(path, "utf8"))
      if (fault === "wrong-profile") manifest.profile = "release"
      else manifest.identifier = "dev.michiadas.tend"
      await writeFile(path, JSON.stringify(manifest))
    }
    if (fault === "changed-binary") await writeFile(join(plan.bundle, "Contents/MacOS/tend-native"), "release replacement")
    if (fault === "wrong-owner") await writeFile(join(plan.appData, ".preview-owner.json"), "{}")
    if (fault === "symlink-seed") {
      await rm(settings)
      const elsewhere = join(root, "other-settings.json")
      await writeFile(elsewhere, JSON.stringify({ appearance: "system", contextsDirectory: plan.contexts }))
      await symlink(elsewhere, settings)
    }
    await expect(prepareStart(root, home, readIdentifier)).rejects.toThrow()
  })
}

test("finishBuild refuses a wrong identifier reader after consulting it for the built bundle", async () => {
  const { plan } = await fixture()
  const { reads, readIdentifier } = captureReader("dev.tend.qa.deadbeef")
  await expect(finishBuild(plan, readIdentifier)).rejects.toThrow("built bundle identifier")
  expect(reads.map(candidate => candidate.bundle)).toEqual([plan.bundle])
})

test("prepareStart refuses a wrong identifier reader after consulting it for the built bundle", async () => {
  const { root, home, plan } = await fixture()
  const { reads, readIdentifier } = captureReader("dev.tend.qa.deadbeef")
  await expect(prepareStart(root, home, readIdentifier)).rejects.toThrow("bundle identifier changed")
  expect(reads.map(candidate => candidate.bundle)).toEqual([plan.bundle])
})

test.skipIf(process.platform !== "darwin")("the default plutil reader accepts the built bundle and refuses a rewritten identifier", async () => {
  const { root, home, plan } = await fixture()
  await expect(finishBuild(plan)).resolves.toBeUndefined()
  await expect(prepareStart(root, home)).resolves.toBeDefined()
  const plist = join(plan.bundle, "Contents/Info.plist")
  await writeFile(plist, `<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>dev.tend.qa.deadbeef</string></dict></plist>`)
  await expect(finishBuild(plan)).rejects.toThrow("built bundle identifier")
  await expect(prepareStart(root, home)).rejects.toThrow("bundle identifier changed")
})

test("cleanup refuses a live process, preserves evidence, and deletes owned app data and state", async () => {
  const { root, home, plan } = await fixture()
  await writeFile(join(root, "process.json"), JSON.stringify({ pid: process.pid }))
  await expect(cleanupPreview(root, home)).rejects.toThrow("running")
  expect(await Bun.file(join(plan.appData, "settings.json")).exists()).toBe(true)
  await rm(join(root, "process.json"))
  await writeFile(join(root, "proof.log"), "verification evidence")
  await writeFile(join(plan.stateHome, "state-proof.json"), "private state")
  await cleanupPreview(root, home)
  expect(await Bun.file(join(plan.appData, "settings.json")).exists()).toBe(false)
  await expect(lstat(plan.stateHome)).rejects.toMatchObject({ code: "ENOENT" })
  expect(await Bun.file(join(root, "preview.json")).exists()).toBe(true)
  expect(await Bun.file(join(root, "proof.log")).text()).toBe("verification evidence")
  expect(JSON.parse(await readFile(join(root, "cleanup.json"), "utf8"))).toMatchObject({ appDataRemoved: plan.appData, stateHomeRemoved: plan.stateHome })
})

test("legacy preview manifests cannot start but retain cleanup compatibility", async () => {
  const { root, home, plan, readIdentifier } = await fixture()
  const path = join(root, "preview.json")
  const manifest = JSON.parse(await readFile(path, "utf8"))
  manifest.version = 1
  delete manifest.stateHome
  await writeFile(path, JSON.stringify(manifest))
  await rm(plan.stateHome, { recursive: true })
  await expect(prepareStart(root, home, readIdentifier)).rejects.toThrow("predates private XDG_STATE_HOME")
  await cleanupPreview(root, home)
  expect(await Bun.file(join(plan.appData, "settings.json")).exists()).toBe(false)
  expect(JSON.parse(await readFile(join(root, "cleanup.json"), "utf8"))).toMatchObject({ appDataRemoved: plan.appData, stateHomeRemoved: null })
})

test("an unexpected existing app-data directory is never adopted", async () => {
  const { root, home, plan } = await fixture()
  await rm(plan.stateHome, { recursive: true })
  await expect(seedPreview(createPlan(root, home, plan.nonce))).rejects.toThrow()
  expect(await Bun.file(join(plan.appData, "settings.json")).exists()).toBe(true)
})


test("build profile cannot inherit flags that disable the debug-only LaunchAgent guard", () => {
  const environment = buildEnvironment("/repo", "/opt/homebrew/bin/bun", {
    ...process.env, RUSTFLAGS: "-C debug-assertions=off", CARGO_ENCODED_RUSTFLAGS: "unsafe", CARGO_PROFILE_DEV_DEBUG_ASSERTIONS: "false",
    BUN_INSTALL_CACHE_DIR: "/private/verified-bun-cache",
  })
  expect(environment.CARGO_PROFILE_DEV_DEBUG_ASSERTIONS).toBe("true")
  expect(environment.CARGO_NET_OFFLINE).toBe("true")
  expect(environment.RUSTFLAGS).toBeUndefined()
  expect(environment.CARGO_ENCODED_RUSTFLAGS).toBeUndefined()
  expect(environment.HOME).toBe(process.env.HOME)
  expect(environment.BUN_INSTALL_CACHE_DIR).toBe("/private/verified-bun-cache")
})

for (const owner of ["build-process.json", "tend.sock.lock"] as const) {
  test(`cleanup refuses a live ${owner} owner even without a recorded app process`, async () => {
    const { root, home, plan } = await fixture()
    await writeFile(join(owner === "tend.sock.lock" ? plan.appData : root, owner), JSON.stringify({ pid: process.pid }))
    await expect(cleanupPreview(root, home)).rejects.toThrow("running")
    expect(await Bun.file(join(plan.appData, "settings.json")).exists()).toBe(true)
  })
}

test("cleanup refuses mismatched ownership without deleting its settings", async () => {
  const { root, home, plan } = await fixture()
  await writeFile(join(plan.appData, ".preview-owner.json"), JSON.stringify({ root: "/another-preview", identifier: plan.identifier }))
  await expect(cleanupPreview(root, home)).rejects.toThrow("ownership")
  expect(await Bun.file(join(plan.appData, "settings.json")).exists()).toBe(true)
})


const deferred = <T>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(answer => { resolve = answer })
  return { promise, resolve }
}
const previewChild = () => {
  const exit = deferred<number>()
  const killed = deferred<void>()
  return {
    exit, killed,
    child: {
      pid: 99999999,
      exited: exit.promise,
      stdout: new ReadableStream<Uint8Array>({ start: controller => controller.close() }),
      stderr: new ReadableStream<Uint8Array>({ start: controller => controller.close() }),
      kill: () => { killed.resolve() },
    },
  }
}

test("competing starts and cleanup cannot enter while the first start is recording ownership", async () => {
  const { root, home, plan, readIdentifier } = await fixture()
  const spawned = deferred<void>()
  const record = deferred<void>()
  const running = previewChild()
  let spawns = 0
  const first = startPreview(root, home, {
    readIdentifier,
    spawn: (_argv, environment) => { expect(environment.XDG_STATE_HOME).toBe(plan.stateHome); spawns += 1; spawned.resolve(); return running.child },
    record: async () => { await record.promise },
  })
  await spawned.promise
  await expect(startPreview(root, home, { readIdentifier, spawn: () => { spawns += 1; const other = previewChild(); other.exit.resolve(0); return other.child } })).rejects.toThrow("already in progress")
  await expect(cleanupPreview(root, home)).rejects.toThrow("already in progress")
  expect(spawns).toBe(1)
  expect(await Bun.file(join(plan.appData, "settings.json")).exists()).toBe(true)
  record.resolve()
  running.exit.resolve(0)
  expect(await first).toBe(0)
  await cleanupPreview(root, home)
})

for (const failAt of [1, 2]) {
  test(`ownership write failure ${failAt} terminates and joins its newly spawned child before releasing admission`, async () => {
    const { root, home, readIdentifier } = await fixture()
    const running = previewChild()
    const failure = new Error("ownership record refused")
    let records = 0
    let settled = false
    const start = startPreview(root, home, {
      readIdentifier,
      spawn: () => running.child,
      record: async () => { if (++records === failAt) throw failure },
    })
    const observed = start.then(() => { settled = true }, error => { settled = true; return error })
    expect(await Promise.race([running.killed.promise.then(() => "killed"), observed.then(() => "settled")])).toBe("killed")
    expect(settled).toBe(false)
    await expect(cleanupPreview(root, home)).rejects.toThrow("already in progress")
    running.exit.resolve(1)
    expect(await observed).toBe(failure)
    await cleanupPreview(root, home)
  })
}
