import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"
import { z } from "zod"

const path = resolve(import.meta.dir, "../../.github/workflows/update.yml")
const source = await Bun.file(path).text()
const signing = await Bun.file(resolve(import.meta.dir, "notarize.sh")).text()
const workflow = z.object({
  on: z.record(z.string(), z.unknown()),
  permissions: z.record(z.string(), z.string()),
  concurrency: z.object({ "cancel-in-progress": z.boolean() }),
  jobs: z.object({
    verify: z.object({ if: z.string(), uses: z.string() }),
    package: z.object({ needs: z.string(), steps: z.array(z.looseObject({})) }),
    sign: z.object({ needs: z.string(), environment: z.string(), steps: z.array(z.looseObject({})) }),
  }),
}).parse(Bun.YAML.parse(source))
const steps = [...workflow.jobs.package.steps, ...workflow.jobs.sign.steps]
const step = (id: string) => steps.find((one) => one.id === id)
const environmentFor = (id: string) => Object.keys(z.record(z.string(), z.string()).parse(step(id)?.env)).sort()

describe("an update is built only from the main commit that passed CI", () => {
  test("a failing Bash conditional stops a release even on the older shell supplied by macOS", () => {
    const guards = (source + "\n" + signing).split("\n").filter((line) => line.trimStart().startsWith("[["))
    expect(guards.length).toBeGreaterThan(0)
    expect(guards.filter((line) => !line.includes("]] || exit 1"))).toEqual([])
  })

  test("only an explicit request on main reaches the protected environment", () => {
    expect(Object.keys(workflow.on)).toEqual(["workflow_dispatch"])
    expect(workflow.permissions).toEqual({ contents: "read" })
    expect(workflow.jobs.verify.if).toContain("github.ref == 'refs/heads/main'")
    expect(workflow.jobs.verify.uses).toBe("./.github/workflows/ci.yml")
    expect(workflow.jobs.package.needs).toBe("verify")
    expect(workflow.jobs.sign.needs).toBe("package")
    expect(workflow.jobs.sign.environment).toBe("release")
    expect(JSON.stringify(workflow.jobs.package.steps)).not.toContain("secrets.")
    expect(source).toContain("actions/upload-artifact@")
    expect(source).toContain("actions/download-artifact@")
    expect(workflow.concurrency["cancel-in-progress"]).toBe(false)
    expect(source).not.toMatch(/continue-on-error|--untested|install:local|git push|secrets: inherit/)
  })

  test("build, Developer ID, archive signature and draft use separate credentials in that order", () => {
    const actions = ["build", "notarize", "sign", "draft"]
    const order = actions.map((id) => steps.findIndex((one) => one.id === id))
    expect(order.every((index, n) => index >= 0 && (n === 0 || index > order[n - 1]!))).toBe(true)
    expect(JSON.stringify(step("build"))).not.toContain("secrets.")
    expect(environmentFor("sign")).toEqual(["TAURI_SIGNING_PRIVATE_KEY", "TAURI_SIGNING_PRIVATE_KEY_PASSWORD"])
    expect(environmentFor("draft")).toEqual(["GH_TOKEN"])
    expect(step("build")?.run).toContain('build "$DISTRIBUTION" "$GITHUB_SHA" "$VERSION"')
    expect(step("sign")?.run).toContain('sign "$DISTRIBUTION" "$GITHUB_SHA" "$VERSION"')
    expect(step("draft")?.run).toContain("--draft")
    expect(step("draft")?.run).toContain(".signedBy == $identity")
    expect(source).not.toMatch(/--clobber|--latest|--publish|release edit/)
  })
})
