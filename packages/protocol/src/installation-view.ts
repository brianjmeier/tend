
import {
  createSnapshotMerger,
  type SnapshotMerger,
  type SnapshotSource,
} from "./snapshot-merge"
import { isRecord } from "./wire-vocabulary"

/** The existing daemon forwarding groups. Transports consume these same
 * targets; authorization and cross-machine lifecycle policy stay at the owner. */
export const INSTALLATION_PROCEDURE_TARGETS = {
  machine: ["machines.upload.begin", "machines.upload.append", "machines.upload.complete", "machines.discard", "agents.configure", "memory.configure", "accounts.add", "accounts.remove", "accounts.schedule", "accounts.probe", "accounts.signIn.begin", "accounts.signIn.complete", "accounts.signIn.status", "proxied.signIn.begin", "proxied.signIn.complete", "proxied.signOut"],
  station: ["draw", "sessions.spawn", "stations.configureDefaults", "requests.list", "requests.settle", "stations.programs", "stations.start", "stations.press", "stations.models", "stations.ladder", "sessions.landing", "host.restart", "host.sendHome", "permissions.switch"],
  session: ["sessions.files.list", "sessions.files.read", "sessions.revive", "sessions.draw", "sessions.reveal", "sessions.ask", "sessions.withdrawAsk", "sessions.answerAsk", "sessions.askOpen", "sessions.archive", "sessions.rename", "sessions.show", "sessions.keepAlive", "sessions.pin", "sessions.unpin", "sessions.rest", "sessions.desk", "sessions.send", "sessions.messages", "sessions.prompt", "sessions.draft", "sessions.fork", "sessions.restart", "sessions.abort", "sessions.withdraw", "sessions.recall", "sessions.steer", "sessions.respond", "sessions.configure", "sessions.transcript", "sessions.agentInfo", "sessions.programs", "sessions.transplant"],
  board: ["board.patch", "board.read", "boards.archived", "boards.delete", "board.comments.list", "board.comments.draft", "board.comments.send", "board.comments.reply", "board.comments.resolve", "board.comments.clearResolved", "board.comments.delete", "boards.capture.listen", "boards.capture.answer"],
  presence: ["boards.present", "boards.absent"],
} as const

/** Station targets only the person at a desktop may call: a phone's call is
 *  refused before it is forwarded, since the machine it reaches cannot tell. */
export const INSTALLATION_DESKTOP_ONLY: ReadonlyMap<string, string> = new Map([
  ["permissions.switch", "The switch for a machine's checks is the desktop's alone."],
])

export const INSTALLATION_READS_WHILE_UPDATING: ReadonlySet<string> = new Set([
  "sessions.messages", "sessions.await", "sessions.transcript", "sessions.peers", "sessions.mailAmong", "sessions.agentInfo", "sessions.programs", "sessions.archived", "sessions.openAsks",
  "board.read", "board.comments.list", "boards.archived", "boards.present", "boards.absent",
  "requests.list", "stations.programs", "stations.models", "stations.ladder", "sessions.landing", "stations.source", "stations.history",
  "credentials.list", "accounts.list", "accounts.signIn.status", "agents.policy", "memory.machines", "tools",
])

export const INSTALLATION_AGGREGATE_PROCEDURES = {
  archives: ["sessions.archived"],
  deleteArchived: ["sessions.deleteArchived"],
  hosts: ["credentials.list", "agents.policy", "accounts.list"],
  tools: ["tools"],
} as const

export type InstallationProcedureTarget =
  | { readonly kind: "station" | "session" | "machine"; readonly id: string }
  | { readonly kind: "home" | "invalid" }
  | { readonly kind: "all"; readonly aggregate: keyof typeof INSTALLATION_AGGREGATE_PROCEDURES }

export const installationProcedureTarget = (name: string, input: unknown): InstallationProcedureTarget => {
  const body = isRecord(input) ? input : {}
  const target = (kind: "station" | "session" | "machine", id: unknown): InstallationProcedureTarget =>
    typeof id === "string" && id.length > 0 ? { kind, id } : { kind: "invalid" }
  const includes = (group: readonly string[]): boolean => group.includes(name)
  for (const [aggregate, names] of Object.entries(INSTALLATION_AGGREGATE_PROCEDURES)) {
    if (includes(names)) return { kind: "all", aggregate: aggregate as keyof typeof INSTALLATION_AGGREGATE_PROCEDURES }
  }
  const action = /^actions\.([^.]+)\.[^.]+$/.exec(name)
  if (action !== null) return target("station", action[1])
  if (includes(INSTALLATION_PROCEDURE_TARGETS.machine)) return target("machine", body.machine ?? "local")
  if (includes(INSTALLATION_PROCEDURE_TARGETS.station) || ["host.reload", "host.release", "stations.history", "stations.source"].includes(name)) return target("station", body.stationId)
  if (includes(INSTALLATION_PROCEDURE_TARGETS.session) || ["sessions.move", "sessions.restore", "sessions.delete", "sessions.attach"].includes(name)) return target("session", body.id)
  if (includes(INSTALLATION_PROCEDURE_TARGETS.board) || includes(INSTALLATION_PROCEDURE_TARGETS.presence)) return typeof body.station === "string" ? target("station", body.station) : target("session", body.session)
  if (name === "sessions.await") return target("session", isRecord(body.session) ? body.session.id : undefined)
  return { kind: "home" }
}

export type InstallationOwner =
  | { readonly kind: "machine"; readonly machineId: string }
  | { readonly kind: "ambiguous" }
  | { readonly kind: "unknown" }

export type InstallationArchiveOwner = { readonly machineId: string; readonly identity: string }

/** An unavailable source has supplied no replacement for its last claims.
 * Only a successful complete read or explicit source retirement changes them. */
export const createInstallationArchiveCache = (onClaimsBuilt: () => void) => {
  const sources = new Map<string, { readonly observed: readonly unknown[]; readonly sessions: readonly unknown[] }>()
  let issued = 0
  let published = 0
  let built: ReturnType<typeof collectInstallationArchiveClaims> | null = null
  const beginRefresh = () => ++issued
  const claims = () => {
    if (built === null) {
      onClaimsBuilt()
      built = collectInstallationArchiveClaims([...sources].sort(([left], [right]) => left === "local" ? -1 : right === "local" ? 1 : left.localeCompare(right)).map(([machineId, { sessions }]) => ({ machineId, sessions })))
    }
    return { sessions: [...built.sessions], owners: built.owners }
  }
  const forget = (machineId: string) => { if (sources.delete(machineId)) built = null }
  return {
    beginRefresh,
    refresh: (observed: readonly { readonly machineId: string; readonly sessions?: readonly unknown[] }[], request = beginRefresh()) => {
      if (request < published) return claims()
      published = request
      const active = new Set(observed.map(source => source.machineId))
      for (const id of [...sources.keys()]) if (!active.has(id)) forget(id)
      for (const { machineId, sessions } of observed) {
        if (sessions === undefined || sources.get(machineId)?.observed === sessions) continue
        sources.set(machineId, { observed: sessions, sessions: [...sessions] })
        built = null
      }
      return claims()
    },
    forgetMachine: (machineId: string) => { published = beginRefresh(); forget(machineId); return claims() },
  }
}

/** Pure archive arbitration extracted from the daemon router. */
export const collectInstallationArchiveClaims = (sources: readonly {
  readonly machineId: string
  readonly sessions: readonly unknown[]
}[]): { readonly sessions: unknown[]; readonly owners: ReadonlyMap<string, readonly InstallationArchiveOwner[]> } => {
  const representatives = new Map<string, unknown>()
  const representativeIdentities = new Map<string, string>()
  const unidentified: unknown[] = []
  const owners = new Map<string, Map<string, InstallationArchiveOwner>>()
  for (const { machineId, sessions } of sources) {
    for (const session of sessions) {
      if (!isRecord(session) || typeof session.id !== "string") { unidentified.push(session); continue }
      const station = typeof session.stationId === "string" ? session.stationId : null
      const source = typeof session.sourceName === "string" ? session.sourceName : null
      const representativeIdentity = JSON.stringify([machineId === "local" ? 0 : 1, machineId, station, source,
        typeof session.displayName === "string" ? session.displayName : null,
        typeof session.subtitle === "string" ? session.subtitle : null])
      const standing = representativeIdentities.get(session.id)
      if (standing === undefined || representativeIdentity < standing) { representatives.set(session.id, session); representativeIdentities.set(session.id, representativeIdentity) }
      const claims = owners.get(session.id) ?? new Map<string, InstallationArchiveOwner>()
      const identity = JSON.stringify([machineId, station, source])
      claims.set(identity, { machineId, identity })
      owners.set(session.id, claims)
    }
  }
  return {
    sessions: [...representatives.values(), ...unidentified],
    owners: new Map([...owners].map(([id, claims]) => [id, [...claims.values()].sort((left, right) => left.identity < right.identity ? -1 : left.identity > right.identity ? 1 : 0)])),
  }
}

export const installationSessionOwner = (live: InstallationOwner, archived?: readonly InstallationArchiveOwner[]): InstallationOwner => {
  if (live.kind === "ambiguous" || (live.kind === "machine" && archived !== undefined) || (archived !== undefined && archived.length > 1)) return { kind: "ambiguous" }
  return live.kind === "machine" ? live : archived?.[0] === undefined ? { kind: "unknown" } : { kind: "machine", machineId: archived[0].machineId }
}

export const mergeInstallationHostListings = <Host extends { readonly local: boolean }, Unreachable>(answers: readonly {
  readonly machineId: string
  readonly hosts: readonly Host[]
  readonly unreachable: readonly Unreachable[]
}[]): { readonly hosts: Host[]; readonly unreachable: Unreachable[] } => ({
  hosts: answers.flatMap(answer => answer.hosts.map(host => answer.machineId === "local" ? host : { ...host, local: false })),
  unreachable: answers.flatMap(answer => [...answer.unreachable]),
})

export const mergeInstallationDeleteArchivedAnswers = <Refusal, Unreachable>(answers: readonly {
  readonly deleted: number
  readonly alreadyDeleting: number
  readonly refused: readonly Refusal[]
  readonly unreachable: readonly Unreachable[]
}[]): { readonly deleted: number; readonly alreadyDeleting: number; readonly refused: Refusal[]; readonly unreachable: Unreachable[] } => ({
  deleted: answers.reduce((total, answer) => total + answer.deleted, 0),
  alreadyDeleting: answers.reduce((total, answer) => total + answer.alreadyDeleting, 0),
  refused: answers.flatMap(answer => [...answer.refused]),
  unreachable: answers.flatMap(answer => [...answer.unreachable]),
})

export type InstallationView = SnapshotSource & {
  stationOwner(stationId: string): InstallationOwner
  sessionOwner(sessionId: string): InstallationOwner
}

export type InstallationViewController = SnapshotMerger & InstallationView

const resolveOwner = (
  ambiguous: boolean,
  machineId: string | undefined,
): InstallationOwner => {
  if (ambiguous) return { kind: "ambiguous" }
  return machineId === undefined
    ? { kind: "unknown" }
    : { kind: "machine", machineId }
}

export const createInstallationView = (options: {
  readonly local: SnapshotSource
}): InstallationViewController => {
  const snapshots = createSnapshotMerger(options)
  return Object.assign(snapshots, {
    stationOwner: (stationId: string) =>
      resolveOwner(
        snapshots.stationIsAmbiguous(stationId),
        snapshots.machineForStation(stationId),
      ),
    sessionOwner: (sessionId: string) =>
      resolveOwner(
        snapshots.sessionIsAmbiguous(sessionId),
        snapshots.machineForSession(sessionId),
      ),
  })
}
