import { expect, test } from "bun:test"
import { resolve } from "node:path"
import { readdirSync } from "node:fs"
import { waitForTestFlight } from "./testflight"

const workflows = resolve(import.meta.dir, "../../.github/workflows")

test("only the tag-gated workflow can distribute APKs or upload to TestFlight", async () => {
  const delivery = []
  for (const file of readdirSync(workflows).filter((name) => /\.ya?ml$/.test(name))) {
    const text = await Bun.file(resolve(workflows, file)).text()
    if (/gh release create|--upload-app/.test(text)) delivery.push(file)
  }
  expect(delivery).toEqual(["update.yml"])
})

test("TestFlight must finish processing exactly one non-expired build", async () => {
  const valid = { attributes: { processingState: "VALID", expired: false, version: "1080" } }
  let calls = 0
  const states = [[], [{ attributes: { ...valid.attributes, processingState: "PROCESSING" } }], [valid]]
  await waitForTestFlight("1080", async () => states[calls++]!, async () => {})
  expect(calls).toBe(3)
  for (const response of [[valid, valid], ...[{ processingState: "FAILED" }, { processingState: "INVALID" }, { expired: true }, { version: "1079" }].map((patch) => [{ attributes: { ...valid.attributes, ...patch } }])]) {
    await expect(waitForTestFlight("1080", async () => response, async () => {})).rejects.toThrow()
  }
  await expect(waitForTestFlight("1080", async () => [], async () => {})).rejects.toThrow("processing")
})
