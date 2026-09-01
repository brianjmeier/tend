/**
 * Phone reachability is independent from a daemon's reading/hosting role.
 * Missing selection is the compatibility contract: the Mac stays home and
 * remote daemons stay dark. An explicit remote selection moves only that
 * capability; it never changes either daemon's machine identity.
 */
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
