
export const sshHostResolutionMessage =
  "The SSH host could not be resolved."

export const machineUnreachableMessage = (machineId: string): string =>
  `The machine "${machineId}" is unreachable.`

export const machineUnreachableBecause = (machineId: string, cause: string): string =>
  `The machine "${machineId}" is unreachable: ${cause}.`

export { machineDeadlineMessage } from "../../../../packages/protocol/src/machine-deadline"

export const unsupportedMachineMessage = (machineId: string): string =>
  `The machine "${machineId}" does not support Tend's Linux/x64 runtime.`

export { duplicateStationMessage, duplicateSessionMessage } from "../../../../packages/protocol/src/board-snapshot"

export const unpinnedActivationMessage = (
  refusal: "missing" | "different-build" | "invalid",
): string =>
  `This station was activated from its current files — the pinned version was ${
    refusal === "missing"
      ? "missing"
      : refusal === "different-build"
        ? "built by a different Tend"
        : "invalid"
  }.`
