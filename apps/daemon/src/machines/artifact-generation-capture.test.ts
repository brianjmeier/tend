import { expect, test } from "bun:test"
import {
  chmod,
  mkdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises"
import { join } from "node:path"

import { captureRemoteArtifactGeneration } from "./artifact-generation-capture"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const manifest = (runtime: string, daemon: string): string =>
  `runtime ${runtime}\ndaemon ${daemon}\n`

test("a private active manifest is captured as its one canonical generation", async () => {
  const root = await temporary.create("tend-artifact-generation-")
  const active = join(root, "active")
  const path = join(active, "manifest")
  await mkdir(active, { mode: 0o700 })
  await writeFile(path, manifest("a".repeat(64), "b".repeat(64)), {
    mode: 0o600,
  })

  try {
    const captured = await captureRemoteArtifactGeneration(path)
    expect(String(captured)).toBe(
      "f350d42541caada8bddfe459eb61a206f8c3a412992492d22be5c028598023dc",
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("active manifest capture fails closed on malformed or unsafe custody", async () => {
  const root = await temporary.create("tend-artifact-generation-")
  const valid = join(root, "valid")
  const path = join(root, "manifest")
  await writeFile(valid, manifest("a".repeat(64), "b".repeat(64)), {
    mode: 0o600,
  })

  try {
    await expect(
      captureRemoteArtifactGeneration(join(root, "missing")),
    ).rejects.toThrow("The remote Tend artifact manifest is invalid.")

    for (const source of ["", "null\n", "runtime " + "a".repeat(64) + "\n"]) {
      await writeFile(path, source, { mode: 0o600 })
      await expect(captureRemoteArtifactGeneration(path)).rejects.toThrow(
        "The remote Tend artifact manifest is invalid.",
      )
    }

    await writeFile(path, await Bun.file(valid).bytes(), { mode: 0o600 })
    await chmod(path, 0o644)
    await expect(captureRemoteArtifactGeneration(path)).rejects.toThrow(
      "The remote Tend artifact manifest is invalid.",
    )
    await chmod(path, 0o600)
    await rm(path)
    await symlink(valid, path)
    await expect(captureRemoteArtifactGeneration(path)).rejects.toThrow(
      "The remote Tend artifact manifest is invalid.",
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
