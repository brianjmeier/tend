import { expect, test } from "bun:test"
import { resolve } from "node:path"
import { z } from "zod"

const root = resolve(import.meta.dir, "../..")
const source = await Bun.file(root + "/.github/workflows/update.yml").text()
const step = z.looseObject({ if: z.string().optional(), id: z.string().optional(), uses: z.string().optional(), run: z.string().optional(), env: z.record(z.string(), z.string()).optional() })
const job = z.looseObject({ strategy: z.looseObject({ matrix: z.record(z.string(), z.unknown()) }).optional(), needs: z.array(z.string()).optional(), if: z.string().optional(), uses: z.string().optional(), environment: z.string().optional(), steps: z.array(step).optional() })
const workflow = z.looseObject({ on: z.record(z.string(), z.unknown()), permissions: z.record(z.string(), z.string()), concurrency: z.looseObject({ "cancel-in-progress": z.boolean() }), jobs: z.record(z.string(), job) }).parse(Bun.YAML.parse(source))
const { jobs } = workflow
const runs = (name: string) => jobs[name]!.steps!.map((one) => one.run ?? "").join("\n")
const lineage = (name: string): string[] => (jobs[name]!.needs ?? []).flatMap((one) => [one, ...lineage(one)])

test("ordinary builds and a manual version tag use the same upgrade gates, only a new tag can release", () => {
  expect(workflow.on.push).toEqual({ branches: ["main"] })
  expect(workflow.on.workflow_run).toEqual({ workflows: ["Request Tend release"], types: ["completed"] })
  expect(Object.hasOwn(workflow.on, "pull_request")).toBe(true)
  expect(workflow.permissions).toEqual({ contents: "read", actions: "read" })
  expect(workflow.concurrency["cancel-in-progress"]).toBe(false)
  expect(runs("plan")).toContain("protection.ts release")
  expect(runs("plan")).toContain("desktop.ts key")
  expect(source).not.toContain("secrets.TAURI_SIGNING_PRIVATE_KEY")
  expect(source).toContain("secrets.NOTARY_API_PRIVATE_KEY")
  expect(source).toContain("secrets.TESTFLIGHT_API_PRIVATE_KEY")
  expect(runs("plan")).toContain("upgrade.ts plan")
  expect(source).not.toMatch(/continue-on-error|--untested|install:local|git push|secrets: inherit|pull_request_target|--clobber/)
  for (const [, uses] of source.matchAll(/uses: (\S+)/g)) if (!uses!.startsWith("./")) expect(uses).toMatch(/@[a-f0-9]{40}$/)
})

test("all architecture, OS, real remote desktop, linked and phone tests block publication and TestFlight", () => {
  for (const gate of ["package", "linux", "android", "ios", "signed-android", "remote", "sign", "mobile"]) {
    expect(lineage("testflight")).toContain(gate)
    expect(lineage("publish")).toContain(gate)
  }
  expect(lineage("publish")).toContain("testflight")
  for (const target of ["macos-arm64", "linux-x64", "linux-arm64", "debian-12", "debian-13", "ubuntu-22.04", "ubuntu-24.04", "ubuntu-26.04", "fedora-43", "nix"]) expect(source).toContain(target)
  expect(runs("package")).toContain("probe-desktop.sh")
  expect(runs("linux")).toContain("linux-runtime.sh")
  expect(runs("remote")).toContain("remote-upgrade.sh")
  expect(runs("android")).toContain("android-upgrade.sh rehearse")
  expect(runs("android")).not.toContain("system-images;")
  expect(runs("signed-android")).toContain("system-images;android-35;google_apis;x86_64")
  expect(runs("ios")).toContain("ios-upgrade.sh")
  expect(jobs.mobile!.uses).toBe("./.github/workflows/phone-beta.yml")
  expect(runs("testflight")).toContain("--upload-app")
  expect(runs("publish")).toContain("make_latest=true")
  expect(runs("publish")).toContain("gh release download")
  expect(runs("publish")).toContain("$DIGEST")
  expect(runs("testflight")).toContain("testflight.ts")
  expect(runs("publish")).toContain("upgrade.ts plan")
})

test("credentials are scoped to protected jobs, signing and final promotion are separate", () => {
  const protectedJobs = Object.entries(jobs).filter(([name, config]) => name === "mobile" || JSON.stringify(config).includes("secrets."))
  for (const [name, config] of protectedJobs) {
    expect(config.if).toContain("github.ref == 'refs/heads/main'")
    expect(config.if).toContain("needs.plan.outputs.release == 'true'")
    if (name !== "mobile") expect(config.environment).toBeDefined()
    expect(lineage(name)).toContain("ready")
  }
  expect(jobs.sign?.environment).toBe("release")
  expect(jobs.mobile?.if).toContain("github.event_name == 'workflow_run'")
  expect(jobs.ready?.needs?.sort()).toEqual(["android", "ios", "linux", "package"])
  expect(runs("sign")).toContain("notarize.sh")
  expect(runs("sign")).toContain("sign-desktop.sh")
  expect(runs("draft")).toContain("--draft")
  expect(runs("draft")).toContain("cmp ")
  expect(runs("testflight")).toContain("--validate-app")
  expect(runs("testflight")).not.toContain("gh release")
  expect(runs("sign")).not.toContain("gh release")
  expect(Object.keys(jobs.sign!.steps!.find((one) => one.id === "sign")!.env!).sort()).toEqual(["TAURI_SIGNING_PRIVATE_KEY", "TAURI_SIGNING_PRIVATE_KEY_PASSWORD"])
})

test("the Mac Bash exits on failed release conditions", async () => {
  for (const file of ["notarize.sh", "sign-desktop.sh", "desktop-package.sh", "mac-peer.sh"]) {
    const guards = (await Bun.file(resolve(import.meta.dir, file)).text()).split("\n").filter((line) => line.trimStart().startsWith("[["))
    expect(guards.length).toBeGreaterThan(0)
    expect(guards.filter((line) => !line.includes("]] || exit 1"))).toEqual([])
  }
})

test("the current desktop supplies the verification key and installer except for pre-updater Linux", async () => {
  const script = (name: string) => Bun.file(resolve(import.meta.dir, name)).text()
  const pack = await script("desktop-package.sh")
  expect(pack).toContain('desktop.ts key > "$out/old/pubkey"')
  expect(pack).toContain('grep -Fa -q -f "$out/old/pubkey"')
  expect(await script("probe-desktop.sh")).toContain("check-transport.ts")
  expect(pack).toContain('source_dir=$previous')
  expect(pack).toContain('if [[ "$TARGET" == linux-* && "$CURRENT" == 0.1.77 && "$PUBLISHED" == false ]]')
  expect(pack).toContain('(cd "$source_dir" && cargo build')
  expect(await script("remote-upgrade.sh")).toContain('cp "$out/latest.json"')
  expect(await script("notarize.sh")).toContain('bash tooling/release/mac-peer.sh')
})

test("a version tag can only make a request without credentials or checkout", async () => {
  const tag = await Bun.file(root + "/.github/workflows/request-release.yml").text()
  expect(tag).toContain("tags: ['v*']")
  expect(tag).toContain("github.event.created")
  expect(tag).toContain("!github.event.forced")
  expect(tag).toContain("permissions: {}")
  expect(tag).not.toMatch(/uses:|secrets\.|environment:|upload-artifact|checkout/)
})

test("the Linux matrix requires Arch x64 alongside all dual-architecture distributions", () => {
  const matrix = jobs.linux!.strategy!.matrix
  expect(matrix.target).toEqual(["linux-x64", "linux-arm64"])
  expect(matrix.distro).toEqual(["ubuntu-22.04", "ubuntu-24.04", "ubuntu-26.04", "debian-12", "debian-13", "fedora-43", "nix", "arch"])
  expect(matrix.exclude).toEqual([{ distro: "arch", target: "linux-arm64" }])
  expect(runs("linux")).toContain('linux-runtime.sh "${{ matrix.distro }}"')
})

test("unsigned Apple builds stay distinct from OTA signing and TestFlight, including a failed delivery", async () => {
  expect(runs("ios")).toContain("bash tooling/release/ios-unsigned.sh")
  expect(runs("ios")).toContain("aarch64-apple-ios ")
  expect(runs("plan")).toContain("TEND_APPLE_DISTRIBUTION")
  expect(source).toContain("needs.plan.outputs.apple == 'unsigned' && 'android' || 'both'")
  expect(jobs.sign!.steps!.find(one => one.id === "notarize")!.if).toContain("needs.plan.outputs.apple == 'signed'")
  expect(jobs.testflight!.if).toContain("needs.plan.outputs.apple == 'signed'")
  const promote = jobs.publish!.if!
  expect(promote).toContain("!cancelled()")
  expect(promote).toContain("needs.draft.result == 'success'")
  expect(promote).toContain("needs.plan.outputs.apple == 'unsigned' && needs.testflight.result == 'skipped'")
  expect(promote).toContain("needs.plan.outputs.apple == 'signed' && needs.testflight.result == 'success'")
  expect(runs("draft")).toContain("not notarized")
  const signing = await Bun.file(root + "/tooling/release/sign-desktop.sh").text()
  expect(signing).toContain("sign-adhoc")
  expect(signing).toContain("desktop.ts assemble")
})

test("the hosted upgrade checks exercise personal edits and exact release inputs", async () => {
  expect(runs("signed-android")).toContain("bun install --frozen-lockfile")
  expect(jobs["signed-android"]!.steps!.some(one => one.uses?.startsWith("actions/setup-java@"))).toBeTrue()
  const script = (name: string) => Bun.file(root + "/tooling/release/" + name).text()
  const driver = await script("desktop-upgrade.py")
  expect(driver).toContain("edited = edit_toolkit(")
  expect(driver).toContain("require_edited_toolkit(edited,")
  expect(await script("desktop-package.sh")).toContain("https://github.com/$DISTRIBUTION/releases/latest/download/latest.json")
  expect(await script("remote-upgrade.sh")).toContain("personal_upgrade.py")
})

test("before accepting a candidate, launch it and prove it can itself install the next patch", async () => {
  const packageSteps = runs("package")
  expect(packageSteps.indexOf("probe-desktop.sh")).toBeGreaterThan(0)
  expect(packageSteps.indexOf("probe-forward.sh")).toBeGreaterThan(packageSteps.indexOf("probe-desktop.sh"))
  const forward = await Bun.file(root + "/tooling/release/probe-forward.sh").text()
  expect(forward).toContain('git clone --quiet --local')
  expect(forward).toContain('desktop-upgrade.py "$fixture/new"')
  expect(forward).toContain('linked-upgrade.ts "$fixture/new"')
  expect(forward).not.toMatch(/install:local|git push|TAURI_SIGNING|--untested/)
})

test("release jobs select their Apple mode explicitly and compare build IDs before using release keys", async () => {
  expect(runs("plan")).toContain('${TEND_APPLE_DISTRIBUTION:?}')
  const prepare = runs("sign")
  expect(prepare).toContain("Tend/share/tend/build.json")
  expect(prepare.indexOf("Tend/share/tend/build.json")).toBeLessThan(prepare.indexOf("notarize.sh"))
  expect(prepare.indexOf("Tend/share/tend/build.json")).toBeLessThan(prepare.indexOf("sign-desktop.sh"))
  const launch = await Bun.file(root + "/tooling/release/desktop-package.sh").text()
  expect(launch).toContain("git status --porcelain")
  expect(launch.indexOf("git status --porcelain")).toBeLessThan(launch.indexOf("desktop.ts linux"))
})

test("each Apple family gets a separate runner and both must pass before any release", () => {
  const apple = jobs.ios!
  expect(apple.strategy?.matrix).toEqual({ family: ["iPhone", "iPad"] })
  expect(apple.strategy?.["fail-fast"]).toBe(false)
  expect(jobs.ready!.needs).toContain("ios")
  const upgrade = apple.steps!.find(step => step.run?.includes("ios-upgrade.sh"))!
  expect(upgrade.env?.TEND_IOS_FAMILY).toBe("${{ matrix.family }}")
  expect(upgrade.if).toBeUndefined()
  expect(apple.steps!.filter(step => step.run?.includes("ios-unsigned.sh")).map(step => step.if)).toEqual(["matrix.family == 'iPhone'"])
  expect(apple.steps!.find(step => step.uses?.includes("actions/upload-artifact"))?.if).toContain("matrix.family == 'iPhone'")
})
