
export const sshHostResolutionMessage =
  "The SSH host could not be resolved."

export const machineUnreachableMessage = (machineId: string): string =>
  `The machine "${machineId}" is unreachable.`

export const machineDeadlineMessage = (machineId: string, procedure: string, ms: number): string =>
  `${machineId} didn't answer ${procedure} within ${ms / 1000} s; it may have been done — retry with the same requestId`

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
