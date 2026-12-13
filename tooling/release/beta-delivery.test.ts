import { expect, test } from "bun:test"
import { resolve } from "node:path"
import { z } from "zod"

const path = resolve(import.meta.dir, "../../.github/workflows/deliver-beta.yml")
const text = await Bun.file(path).text()
const job = z.object({
  if: z.string(),
  environment: z.string(),
  steps: z.array(z.object({ run: z.string().optional(), env: z.record(z.string(), z.string()).optional() })),
})
const workflow = z.object({
  on: z.record(z.string(), z.unknown()),
  permissions: z.record(z.string(), z.string()),
  jobs: z.object({ android: job, ios: job }),
}).parse(Bun.YAML.parse(text))

test("beta delivery is a separate manual approval for an existing successful build from main", () => {
  expect(Object.keys(workflow.on)).toEqual(["workflow_dispatch"])
  expect(workflow.permissions).toEqual({ contents: "read", actions: "read" })
  for (const [platform, config] of Object.entries(workflow.jobs)) {
    expect(config.if).toContain("github.ref == 'refs/heads/main'")
    expect(config.if).toContain(`inputs.platform == '${platform}'`)
    expect(config.environment).toBe(`deliver-${platform}`)
    const checked = config.steps.findIndex((step) => step.run === "bash tooling/release/fetch-beta.sh")
    const credentials = config.steps.findIndex((step) => JSON.stringify(step.env)?.includes("secrets."))
    expect(checked).toBeGreaterThan(-1)
    expect(credentials).toBeGreaterThan(checked)
  }
})

test("Android stays off latest and iOS goes through Apple with no App Store submission", () => {
  expect(text).toContain("--draft --prerelease")
  expect(text).not.toMatch(/latest.json|--latest|--clobber|release edit|pull_request_target/)
  expect(text).toContain("xcrun altool --upload-app")
})
