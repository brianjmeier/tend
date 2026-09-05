/** Durable authority for one pre-enrolled machine route in an installation. */

import { HOME_ID_PATTERN } from "../../packages/protocol/src/frames"
import {
  createMemoryOwnershipFenceStore,
  type OwnershipFenceAuthentication,
} from "./ownership-fence"

export type MachineFence = {
  readonly installationId: string
  readonly machineRouteId: string
  readonly generation: number
  readonly secretDigest: string
}

export type MachineFenceAuthentication =
  OwnershipFenceAuthentication<MachineFence>

export type MachineFenceAuthority = {
  authenticateExisting(
    candidate: MachineFence,
  ): Promise<MachineFenceAuthentication>
  rotate(
    current: MachineFence,
    successor: MachineFence,
  ): Promise<MachineFenceAuthentication>
}

export type MachineFenceRegistry = MachineFenceAuthority & {
  /** Authenticated enrollment is the only operation allowed to create a
   *  tuple. Relay socket authentication never calls this method. */
  enroll(candidate: MachineFence): Promise<MachineFenceAuthentication>
}

export const machineFenceKey = (fence: Pick<
  MachineFence,
  "installationId" | "machineRouteId"
>): string =>
  `machine:${fence.installationId}:${fence.machineRouteId}`

export const isValidMachineFence = (
  value: unknown,
): value is MachineFence => {
  if (typeof value !== "object" || value === null) return false
  const candidate = value as Partial<MachineFence>
  return (
    typeof candidate.installationId === "string" &&
    HOME_ID_PATTERN.test(candidate.installationId) &&
    typeof candidate.machineRouteId === "string" &&
    HOME_ID_PATTERN.test(candidate.machineRouteId) &&
    typeof candidate.generation === "number" &&
    Number.isSafeInteger(candidate.generation) &&
    candidate.generation >= 0 &&
    typeof candidate.secretDigest === "string" &&
    /^[0-9a-f]{64}$/.test(candidate.secretDigest)
  )
}

export const createMemoryMachineFenceRegistry = (): MachineFenceRegistry => {
  const registry = createMemoryOwnershipFenceStore<MachineFence>({
    keyOf: machineFenceKey,
    isValid: isValidMachineFence,
  })
  return {
    enroll: registry.enroll,
    authenticateExisting: registry.authenticateExisting,
    rotate: registry.rotate,
  }
}
