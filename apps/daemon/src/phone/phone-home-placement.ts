export type PhoneHomePlacement =
  | "local-and-relay"
  | "relay-only"
  | "off"

export const phoneHomePlacement = (options: {
  readonly machineId: string
  readonly selectedRemoteMachineId?: string
}): PhoneHomePlacement => {
  if (options.selectedRemoteMachineId === undefined) {
    return options.machineId === "local" ? "local-and-relay" : "off"
  }
  return options.machineId === options.selectedRemoteMachineId
    ? "relay-only"
    : "off"
}
