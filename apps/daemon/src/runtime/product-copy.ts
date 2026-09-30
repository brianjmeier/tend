/** Byte-exact product copy shared by every producer and comparison site. */

export const sshHostResolutionMessage =
  "The SSH host could not be resolved."

export const machineUnreachableMessage = (machineId: string): string =>
  `The machine "${machineId}" is unreachable.`

export const unsupportedMachineMessage = (machineId: string): string =>
  `The machine "${machineId}" does not support Tend's Linux/x64 runtime.`

export const duplicateStationMessage = (stationId: string): string =>
  `The station "${stationId}" has duplicate declarations.`

export const duplicateSessionMessage = (sessionId: string): string =>
  `More than one machine claims the session "${sessionId}".`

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
