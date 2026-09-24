/** Real provision-lock holders and the retired legacy fence, for the Linux
 *  suites that run the provision shell scripts.
 *
 *  Every shell process these scripts fork costs real time on a loaded
 *  machine, so a suite runs each script for the behaviour it owns and stands
 *  the rest of its topology by hand. `retireByHand` stands exactly what
 *  SEAL_LEGACY_PROVISION_GATE publishes; `expectRetiredFence` is the one
 *  description of that fence, and the real publisher's output is held to it
 *  (provision-gate-seal.test "the real publisher …", and the dual lease in
 *  provision-transition-runner.test) before any hand-stood fence is. */
import { expect } from "bun:test"
import { link, readFile, readdir, rename, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { PROVISION_GATE_SEAL_V1, PROVISION_LOCK_SEAL_V1 } from "../provision-gate-seal"
import { HOLD_TRANSACTION_LOCK } from "../provision-lock-holder"

export const expectedUid = String(process.getuid?.() ?? 0)

/** A script run's exit and output, read as text. */
export const outcome = (result: ReturnType<typeof Bun.spawnSync>) => ({
  exitCode: result.exitCode,
  stdout: result.stdout?.toString(),
  stderr: result.stderr?.toString(),
})

export const waitForPath = async (path: string): Promise<void> => {
  /* The sleep paces observation. The marker, not a one-second window,
     decides progress; Bun's unchanged test timeout guards a missing one. */
  while (!await Bun.file(path).exists()) {
    await Bun.sleep(5)
  }
}

/** One legacy provision root's reserved names for one token. */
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

/** A real holder of the fence's lock, started exactly as the provisioner
 *  starts one; resolves once it has published its lock. */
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

/** The holder's release — its input ends — and its exit. */
export const releaseHolder = (holder: Holder): Promise<number> => {
  holder.stdin.end()
  return holder.exited
}

/** Stands what SEAL_LEGACY_PROVISION_GATE publishes, by its own three
 *  mutations: the empty gate gains the token's anchor link, the lock
 *  tombstone is renamed over the lock, and the gate tombstone over the gate.
 *  A holder that opened the gate keeps its descriptor on the anchor. Returns
 *  the original gate's inode, which the anchor now carries. */
export const retireByHand = async (fence: LegacyFence): Promise<number> => {
  const originalGate = (await stat(fence.gate)).ino
  await link(fence.gate, fence.anchor)
  await writeFile(fence.lockIncoming, PROVISION_LOCK_SEAL_V1, { mode: 0o600 })
  await rename(fence.lockIncoming, fence.lock)
  await writeFile(fence.gateIncoming, PROVISION_GATE_SEAL_V1, { mode: 0o600 })
  await rename(fence.gateIncoming, fence.gate)
  return originalGate
}

/** The exact retired fence over a live holder: the two public tombstones,
 *  the original gate kept as the token's anchor and still the holder's
 *  descriptor 9, and the holder's candidate, every one private and singly
 *  linked. Nothing else stands in the root. */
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
