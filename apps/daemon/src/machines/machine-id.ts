/** One wire-safe identity grammar for remote SSH-backed daemons. */
const REMOTE_MACHINE_ID =
  /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}@[A-Za-z0-9][A-Za-z0-9.:%_-]{0,254}$/

export const isRemoteMachineId = (value: unknown): value is string =>
  typeof value === "string" && REMOTE_MACHINE_ID.test(value)

/** A daemon is either the one local reader or one canonical remote host. */
export const isDaemonMachineId = (value: unknown): value is string =>
  value === "local" || isRemoteMachineId(value)
