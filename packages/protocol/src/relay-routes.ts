export const RELAY_HOSTS_PATH = "/hosts"
export const RELAY_PATH_PREFIX = "/h/"
export const RELAY_MACHINE_PATH_PREFIX = "/i/"
export const RELAY_MACHINE_ENROLL_PATH = "/_tend/v1/machine-enroll"
export const RELAY_PIPE_PATH = "/pipe"
export const RELAY_DOORS = ["hosts", "pipe", "machine"] as const
export type RelayDoor = (typeof RELAY_DOORS)[number]
