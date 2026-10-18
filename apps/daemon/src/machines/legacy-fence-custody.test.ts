import { describe, expect, test } from "bun:test"
import { releaseLegacyHolder } from "./legacy-fence-custody"
import type { SshCommandResult } from "./machine-ssh"
import type { ProvisionLockIdentity } from "./provision-lock-command"
import { legacyFenceObservationCommand, retiredLegacyFenceCleanupCommand } from "./provision-gate-seal"

const fence: ProvisionLockIdentity = {
  root: "/home/tend/.local/state/tend",
  lockPath: "/home/tend/.local/state/tend/provision.lock",
  gatePath: "/home/tend/.local/state/tend/provision.gate",
  uid: "1000",
  token: "0123456789abcdef0123456789abcdef",
}

const answered = (stdout: string, exitCode = 0): SshCommandResult => ({ exitCode, stdout, stderr: "" })

const release = async (observation: () => Promise<SshCommandResult>) => {
  const taken: string[] = []
  const execute = async (argv: readonly string[]): Promise<SshCommandResult> => {
    const words = JSON.stringify(argv)
    if (words === JSON.stringify(legacyFenceObservationCommand(fence))) return observation()
    if (words === JSON.stringify(retiredLegacyFenceCleanupCommand(fence))) {
      taken.push("cleanup")
      return answered("", 1)
    }
    return answered("", 1)
  }
  const outcome = await releaseLegacyHolder({
    fence,
    execute,
    releaseUnsealed: async () => { taken.push("ordinary release") },
    stopHolder: async () => { taken.push("stop holder") },
    sleep: async () => {},
    cleanupPolls: 0,
    cleanupIntervalMs: 0,
    refused: detail => detail,
  }).then(() => undefined, (error: unknown) => error)
  return { taken, outcome }
}

describe("releasing the legacy holder of a cutover lease", () => {
  test.each(["missing-v1", "legacy-v1", "prepared-v1"])("a gate the seal never reached (%s) takes the ordinary release", async (standing) => {
    const { taken, outcome } = await release(async () => answered(`${standing}\n`))
    expect(taken).toEqual(["ordinary release"])
    expect(outcome).toBeUndefined()
  })

  test.each([
    ["an unreadable observation", async () => answered("", 1)],
    ["an ambiguous observation", async () => answered("something-else\n")],
    ["a failed observation", async (): Promise<SshCommandResult> => { throw new Error("ssh dropped") }],
  ])("%s keeps the sealed release, and the gate remains fenced when its cleanup is refused", async (_, observation) => {
    const { taken, outcome } = await release(observation)
    expect(taken).toEqual(["stop holder", "cleanup"])
    expect(String(outcome)).toContain("remains fenced")
  })
})
