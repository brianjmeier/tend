import { expect, test } from "bun:test"
import { resolve } from "node:path"
import { z } from "zod"

const root = resolve(import.meta.dir, "../..")
const source = await Bun.file(root + "/.github/workflows/update.yml").text()
const step = z.looseObject({ id: z.string().optional(), uses: z.string().optional(), run: z.string().optional(), env: z.record(z.string(), z.string()).optional() })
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
