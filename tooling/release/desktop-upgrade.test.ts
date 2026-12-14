import { expect, test } from "bun:test"
import { resolve } from "node:path"

const root = resolve(import.meta.dir, "../..")
const harness = resolve(import.meta.dir, "desktop-upgrade.py")

test("desktop upgrade refuses matching builds, downgrades and a missing real install before starting a window", () => {
  for (const [from, to, why] of [["0.2.0", "0.2.0", "must advance"], ["0.2.1", "0.2.0", "must advance"], ["0.1.77", "0.1.78", "missing"]] as const) {
    const result = Bun.spawnSync(["python3", harness, "/absent/old", "/absent/candidate", from, to, "/absent/driver"], { cwd: root, stdout: "pipe", stderr: "pipe" })
    expect(result.exitCode).not.toBe(0)
    expect(result.stderr.toString()).toContain(why)
  }
})
