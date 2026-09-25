import { createHash } from "node:crypto"
import { chmod, mkdtemp, rm, symlink, unlink, writeFile, mkdir } from "node:fs/promises"
import { join } from "node:path"
import { expect, test } from "bun:test"

import { phoneProbeArtifactProofCommand } from "./managed-phone-activation-ssh-commands"

const run = async (argv: readonly string[]) => {
  const child = Bun.spawn([...argv], { stdout: "pipe", stderr: "pipe" })
  const [exitCode, stdout] = await Promise.all([child.exited, new Response(child.stdout).text()])
  return { exitCode, stdout }
}

test("only the descriptor-pinned private phone-only artifact in the exact active generation proves", async () => {
  const root = await mkdtemp("/tmp/tend-phone-artifact-proof-")
  const active = join(root, "active")
  const path = join(active, "phone-probe.mjs")
  const bytes = new TextEncoder().encode("export const phoneOnly = true\n")
  const digest = createHash("sha256").update(bytes).digest("hex")
  try {
    await chmod(root, 0o700)
    await mkdir(active, { mode: 0o700 })
    await writeFile(path, bytes, { mode: 0o600 })
    const command = () => phoneProbeArtifactProofCommand({ runtimePath: process.execPath,
      activeDirectory: active, ownerUid: String(process.getuid!()), digest, bytes: bytes.byteLength })
    expect(await run(command())).toEqual({ exitCode: 0, stdout: "tend-phone-probe-artifact-v1\n" })
    await writeFile(path, "different bytes\n", { mode: 0o600 })
    expect((await run(command())).exitCode).not.toBe(0)
    await unlink(path)
    await symlink(join(root, "foreign.mjs"), path)
    expect((await run(command())).exitCode).not.toBe(0)
  } finally { await rm(root, { recursive: true, force: true }) }
})
