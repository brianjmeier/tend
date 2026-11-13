export type DaemonReserve = { readonly memoryBytes: number; readonly cpuWeight: number }

export type Reservation = {
  readonly property: string
  readonly value: (daemon: DaemonReserve) => number
}

const DECLARED: readonly Reservation[] = [
  { property: "MemoryMin", value: (daemon) => daemon.memoryBytes },
  { property: "CPUWeight", value: (daemon) => daemon.cpuWeight },
]

export const dropInNameOf = (property: string): string => `50-${property}.conf`

export const daemonReservations = (declared: readonly Reservation[] = DECLARED): readonly Reservation[] =>
  [...declared].sort((left, right) => dropInNameOf(left.property).localeCompare(dropInNameOf(right.property)))

export const SET_PROPERTY_HEADER =
  '# This is a drop-in unit file extension, created via "systemctl set-property"\n# or an equivalent operation. Do not edit.\n'

export const reservationAssignments = (daemon: DaemonReserve, declared?: readonly Reservation[]): readonly string[] =>
  daemonReservations(declared).map((reservation) => `${reservation.property}=${String(Math.floor(reservation.value(daemon)))}`)

export const setPropertyArgv = (service: string, daemon: DaemonReserve, declared?: readonly Reservation[]): readonly string[] =>
  ["systemctl", "--user", "set-property", "--runtime", service, ...reservationAssignments(daemon, declared)]

export const isOwnReservationDropIn = (name: string, text: string, declared?: readonly Reservation[]): boolean =>
  daemonReservations(declared).some((reservation) =>
    name === dropInNameOf(reservation.property) &&
    text.startsWith(SET_PROPERTY_HEADER) &&
    new RegExp(`^\\[Service\\]\\n${reservation.property}=[0-9]+\\n$`).test(text.slice(SET_PROPERTY_HEADER.length)))

export type Systemctl = (argv: readonly string[]) => Promise<{ readonly code: number; readonly stdout: string; readonly stderr: string }>

const ran = async (run: Systemctl, argv: readonly string[]): Promise<string> => {
  const answer = await run(argv)
  if (answer.code !== 0) throw new Error(`${argv.slice(0, 3).join(" ")} exited ${String(answer.code)}: ${answer.stderr.trim()}`)
  return answer.stdout
}

const needsReload = async (run: Systemctl, service: string): Promise<string> =>
  (await ran(run, ["systemctl", "--user", "show", "--property=NeedDaemonReload", "--value", service])).trim()

export const reserveDaemonService = async (
  run: Systemctl,
  service: string,
  daemon: DaemonReserve,
  declared?: readonly Reservation[],
): Promise<void> => {
  const before = await needsReload(run, service)
  await ran(run, setPropertyArgv(service, daemon, declared))
  if (before === "no" && await needsReload(run, service) === "yes") await ran(run, ["systemctl", "--user", "daemon-reload"])
}
