import { expect, test } from "bun:test"
import { resolve } from "node:path"
import { z } from "zod"

const step = z.looseObject({ id: z.string().optional(), uses: z.string().optional(), run: z.string().optional(), env: z.record(z.string(), z.string()).optional(), with: z.record(z.string(), z.unknown()).optional() })
const job = z.looseObject({ steps: z.array(step), outputs: z.record(z.string(), z.string()).optional() })
const read = async (name: string) => z.looseObject({ on: z.looseObject({ workflow_call: z.looseObject({ outputs: z.record(z.string(), z.object({ value: z.string() })).optional() }).optional() }), jobs: z.record(z.string(), z.unknown()) })
  .parse(Bun.YAML.parse(await Bun.file(resolve(import.meta.dir, "../../.github/workflows/" + name + ".yml")).text()))
const update = await read("update")
const phones = await read("phone-beta")

test("only the signing jobs' final uploads supply artifact IDs to the release", () => {
  for (const [platform, output] of [["android", "apk"], ["ios", "ipa"]] as const) {
    const producer = "phone-" + platform
    const signed = job.parse(phones.jobs[producer])
    expect(signed.steps.at(-1)).toMatchObject({ id: "signed", uses: expect.stringMatching(/^actions\/upload-artifact@/) })
    expect(signed.outputs?.artifact).toBe("${{ steps.signed.outputs.artifact-id }}")
    expect(phones.on.workflow_call?.outputs?.[output]?.value).toBe("${{ jobs." + producer + ".outputs.artifact }}")
  }
  const desktop = job.parse(update.jobs.sign)
  expect(desktop.steps.at(-1)).toMatchObject({ id: "signed", with: { name: "signed-desktop" } })
  expect(desktop.outputs?.artifact).toBe("${{ steps.signed.outputs.artifact-id }}")
})

const desktop = "${{ needs.sign.outputs.artifact }}"
const apk = "${{ needs.mobile.outputs.apk }}"
const ipa = "${{ needs.mobile.outputs.ipa }}"
for (const [name, expected] of [["remote", [desktop]], ["signed-android", [apk]], ["draft", [desktop, apk]], ["testflight", [ipa]]] as const) {
  test(name + " checks signing outputs before downloading the exact artifacts", () => {
    const { steps } = job.parse(update.jobs[name])
    const downloads = steps.filter(s => s.uses?.startsWith("actions/download-artifact@") && !["desktop-${{ matrix.target }}", "bootstrap-android"].includes(String(s.with?.name)))
    expect(downloads.map(s => s.with?.["artifact-ids"])).toEqual([...expected])
    for (const download of downloads) {
      expect(download.with?.name).toBeUndefined()
      expect(download.with?.["merge-multiple"]).toBe(true)
      const guard = steps.slice(0, steps.indexOf(download)).find(s => s.id === "require-artifacts")!
      expect(Object.values(guard.env!)).toContain(String(download.with?.["artifact-ids"]))
      const inputs = Object.fromEntries(Object.keys(guard.env!).map(key => [key, "1234"]))
      const check = (env: Record<string, string>) => Bun.spawnSync(["/bin/bash", "-eo", "pipefail", "-c", guard.run!], { env }).exitCode
      expect(check(inputs)).toBe(0)
      for (const key of Object.keys(inputs)) {
        for (const invalid of ["", "0", "123,456", "anything"]) expect(check({ ...inputs, [key]: invalid })).not.toBe(0)
      }
    }
  })
}
