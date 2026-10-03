import { expect } from "bun:test"
import { link, readFile, readdir, rename, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { PROVISION_GATE_SEAL_V1, PROVISION_LOCK_SEAL_V1 } from "../provision-gate-seal"
import { HOLD_TRANSACTION_LOCK } from "../provision-lock-holder"

export const expectedUid = String(process.getuid?.() ?? 0)

export const outcome = (result: ReturnType<typeof Bun.spawnSync>) => ({
  exitCode: result.exitCode,
  stdout: result.stdout?.toString(),
  stderr: result.stderr?.toString(),
})

export const waitForPath = async (path: string): Promise<void> => {
  while (!await Bun.file(path).exists()) {
    await Bun.sleep(5)
  }
}

export type LegacyFence = Readonly<{
  root: string
  gate: string
  lock: string
  token: string
  uid: string
  anchor: string
  candidate: string
  closing: string
  gateIncoming: string
  lockIncoming: string
}>

export const legacyFence = (root: string, token: string): LegacyFence => ({
  root,
  gate: join(root, "provision.gate"),
  lock: join(root, "provision.lock"),
  token,
  uid: expectedUid,
  anchor: join(root, `provision.gate.unsealed-${token}`),
  candidate: join(root, `provision.owner-${token}`),
  closing: join(root, `provision.closing-${token}`),
  gateIncoming: join(root, `provision.gate.sealed-v1.incoming-${token}`),
  lockIncoming: join(root, `provision.lock.sealed-v1.incoming-${token}`),
})

export type Holder = Bun.Subprocess<"pipe", "ignore", "pipe">

export const startHolder = async (
  fence: Pick<LegacyFence, "root" | "lock" | "gate" | "token" | "uid">,
): Promise<Holder> => {
  const holder = Bun.spawn(
    ["sh", "-c", HOLD_TRANSACTION_LOCK, "tend-lock-holder", fence.root, fence.lock, fence.uid, fence.token, fence.gate],
    { stdin: "pipe", stdout: "ignore", stderr: "pipe" },
  )
  await waitForPath(fence.lock)
  return holder
}

export const releaseHolder = (holder: Holder): Promise<number> => {
  holder.stdin.end()
  return holder.exited
}

export const retireByHand = async (fence: LegacyFence): Promise<number> => {
  const originalGate = (await stat(fence.gate)).ino
  await link(fence.gate, fence.anchor)
  await writeFile(fence.lockIncoming, PROVISION_LOCK_SEAL_V1, { mode: 0o600 })
  await rename(fence.lockIncoming, fence.lock)
  await writeFile(fence.gateIncoming, PROVISION_GATE_SEAL_V1, { mode: 0o600 })
  await rename(fence.gateIncoming, fence.gate)
  return originalGate
}

export const expectRetiredFence = async (
  fence: LegacyFence,
  holder: { readonly pid: number },
  originalGate: number,
): Promise<void> => {
  expect((await readdir(fence.root)).sort()).toEqual(
    [fence.gate, fence.anchor, fence.lock, fence.candidate].map((path) => path.slice(fence.root.length + 1)).sort(),
  )
  const read = async (path: string) => {
    const standing = await stat(path)
    return { body: await readFile(path, "utf8"), mode: standing.mode & 0o777, links: standing.nlink, ino: standing.ino }
  }
  const [gate, lock, anchor, candidate] = await Promise.all([fence.gate, fence.lock, fence.anchor, fence.candidate].map(read))
  expect({ body: gate!.body, mode: gate!.mode, links: gate!.links }).toEqual({ body: PROVISION_GATE_SEAL_V1, mode: 0o600, links: 1 })
  expect({ body: lock!.body, mode: lock!.mode, links: lock!.links }).toEqual({ body: PROVISION_LOCK_SEAL_V1, mode: 0o600, links: 1 })
  expect(anchor).toEqual({ body: "", mode: 0o600, links: 1, ino: originalGate })
  expect({ body: candidate!.body, mode: candidate!.mode, links: candidate!.links }).toEqual({
    body: `${fence.token} ${holder.pid} ${fence.uid}\n`,
    mode: 0o600,
    links: 1,
  })
  expect((await stat(`/proc/${holder.pid}/fd/9`)).ino).toBe(originalGate)
}
