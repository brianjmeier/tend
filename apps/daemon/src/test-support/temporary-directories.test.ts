import { expect, test } from "bun:test"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { temporaryDirectories } from "./temporary-directories"

const temporary = temporaryDirectories()

test("a directory from the helper is gone once its file ends, after a passing test and after a failing one", async () => {
  const workspace = temporary.createSync("tend-temporary-directories-proof-")
  const record = join(workspace, "created.txt")
  const suite = join(workspace, "fixture.test.ts")
  writeFileSync(suite, [
    `import { expect, test } from "bun:test"`,
    `import { appendFileSync, existsSync } from "node:fs"`,
    `import { temporaryDirectories } from ${JSON.stringify(join(import.meta.dir, "temporary-directories"))}`,
    `const temporary = temporaryDirectories()`,
    `test("passes", async () => {`,
    `  const directory = await temporary.create("tend-proof-passing-")`,
    `  appendFileSync(${JSON.stringify(record)}, directory + "\\n")`,
    `  expect(existsSync(directory)).toBe(true)`,
    `})`,
    `test("fails", () => {`,
    `  const directory = temporary.createSync("tend-proof-failing-")`,
    `  appendFileSync(${JSON.stringify(record)}, directory + "\\n")`,
    `  expect(directory).toBe("a different directory")`,
    `})`,
  ].join("\n"))

  const run = Bun.spawnSync([process.execPath, "test", suite], { cwd: workspace, stdout: "pipe", stderr: "pipe" })

  expect(run.exitCode).toBe(1)
  expect(run.stderr.toString()).toContain("1 pass")
  const created = readFileSync(record, "utf8").trim().split("\n")
  expect(created).toHaveLength(2)
  expect(created.filter(directory => existsSync(directory))).toEqual([])
}, 30_000)
