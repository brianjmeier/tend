/** Relay route vocabulary shared by its server and enrolling daemons. */
export const RELAY_HOSTS_PATH = "/hosts"
export const RELAY_PATH_PREFIX = "/h/"
export const RELAY_MACHINE_PATH_PREFIX = "/i/"
/** Authenticated installation-root control plane; never a phone/daemon route. */
export const RELAY_MACHINE_ENROLL_PATH = "/_tend/v1/machine-enroll"
export const RELAY_PIPE_PATH = "/pipe"
/** The doors a relay may name in its hello, in the order it lists them:
 *  `hosts` (a home's or machine's socket), `pipe` (a phone's sealed pipe to
 *  one endpoint) and `machine` (enrollment and authentication of remote
 *  machines, where a fence authority is configured). A daemon reads a
 *  pasted relay's doors against this vocabulary and nothing else. */
export const RELAY_DOORS = ["hosts", "pipe", "machine"] as const
export type RelayDoor = (typeof RELAY_DOORS)[number]
