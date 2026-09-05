import { expect, test } from "bun:test"

import { createMemoryMachineFenceRegistry } from "./machine-fence"

const INSTALLATION = "abcdefghijklmnopqrstuvwxyz"
const MACHINE_A = "bcdefghijklmnopqrstuvwxyza"
const MACHINE_B = "cdefghijklmnopqrstuvwxyzab"

const fence = (
  machineRouteId: string,
  secretDigest: string,
) => ({
  installationId: INSTALLATION,
  machineRouteId,
  generation: 0,
  secretDigest,
})

test("a pre-enrolled machine credential authenticates only its exact tuple", async () => {
  const registry = createMemoryMachineFenceRegistry()
  const machineA = fence(MACHINE_A, "a".repeat(64))
  const machineB = fence(MACHINE_B, "b".repeat(64))
  await expect(registry.enroll(machineA)).resolves.toEqual({
    kind: "accepted",
    fence: machineA,
  })
  await expect(registry.enroll(machineB)).resolves.toEqual({
    kind: "accepted",
    fence: machineB,
  })

  await expect(
    registry.authenticateExisting(fence(MACHINE_B, machineA.secretDigest)),
  ).resolves.toEqual({ kind: "refused" })
  await expect(registry.authenticateExisting(machineA)).resolves.toEqual({
    kind: "accepted",
    fence: machineA,
  })
  await expect(
    registry.authenticateExisting(
      fence("defghijklmnopqrstuvwxyzabc", "d".repeat(64)),
    ),
  ).resolves.toEqual({ kind: "refused" })
})
