import { expect, test } from "bun:test"
import { lstat, mkdir, rm, writeFile } from "node:fs/promises"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { downgradeChoiceFor } from "./remote-downgrade-choice"

test("the choice lives beside the machine's state and reads as the named build", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-downgrade-"))
  try {
    const choice = downgradeChoiceFor(stateDirectory, "brian@dev.internal")
    expect(choice.path).toBe(
      join(stateDirectory, "machines", "brian@dev.internal", "downgrade"),
    )
    await expect(choice.read()).resolves.toBeUndefined()

    await mkdir(join(stateDirectory, "machines", "brian@dev.internal"), { recursive: true })
    await writeFile(choice.path, "0.0.1-alpha.17\n")
    await expect(choice.read()).resolves.toBe("0.0.1-alpha.17")

    await writeFile(choice.path, "not a build\n")
    await expect(choice.read()).resolves.toBeUndefined()

    /* Spending the choice removes the file; spending an absent one is
       nothing to do. */
    await writeFile(choice.path, "0.0.1-alpha.17\n")
    await choice.consume()
    await expect(choice.read()).resolves.toBeUndefined()
    await expect(lstat(choice.path)).rejects.toMatchObject({ code: "ENOENT" })
    await choice.consume()
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a machine id that is not a safe path segment is spelled safely", () => {
  const choice = downgradeChoiceFor("/state", "user@host/../etc")
  expect(choice.path).toBe("/state/machines/user@host_.._etc/downgrade")
})
