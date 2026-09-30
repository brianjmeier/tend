/** One stopped-state, one-time rekey from historical Pi program ids to pi.
 * The planner is pure. File custody and service proof belong to the CLI. */

import { createHash } from "node:crypto"

import { decodeStateDocument, type SessionRecord, type StateDocument } from "../../apps/daemon/src/state/state-document"

const OLD = new Set(["devbox-pi", "shell-pi"])
const NAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/

export type PiMigrationCount = {
  readonly place: "live" | "archived"
  readonly stationId: string
  readonly from: "devbox-pi" | "shell-pi"
  readonly count: number
}

export type PiMigrationIntent = {
  /** Exact post-stop inventory, by custody and old program identity. */
  readonly expected: readonly PiMigrationCount[]
  /** The sessions deliberately interrupted by this cutover, observed alive
   * before stop; all other existing revival intent is reported separately. */
  readonly interrupted: readonly { readonly stationId: string; readonly id: string; readonly epoch: number }[]
  /** Exact records whose named transcript is already missing: leave them
   * whole, with their refusal reason in the private receipt. */
  readonly skipMissing?: readonly PiMigrationSkip[]
  /** Exact bytes of each station's new authored Pi launch sources. */
  readonly targetFiles: Readonly<Record<string, Readonly<Record<string, string>>>>
}

export type PiMigrationSkip = {
  readonly place: "live" | "archived"
  readonly stationId: string
  readonly id: string
  readonly from: "devbox-pi" | "shell-pi"
  readonly epoch: number
  readonly reason: "transcript-missing"
}

export type RecordedPiMigrationSkip = PiMigrationSkip & {
  readonly hadRestedByDaemon: boolean
  readonly clearedRestedByDaemon: boolean
}

export type DeferredPiRevive = {
  readonly stationId: string
  readonly id: string
  readonly epoch: number
  readonly interruptedThisCutover: boolean
}

export type PiMigrationEntry = {
  readonly place: "live" | "archived"
  readonly stationId: string
  readonly id: string
  readonly from: "devbox-pi" | "shell-pi"
  readonly epoch: number
  readonly transcript: string
}

export type PiMigrationPlan = {
  readonly document: StateDocument
  readonly count: number
  readonly inventory: readonly PiMigrationCount[]
  /** Former daemon revival intents are retained in the receipt, then can be
   * admitted only after the authored Pi stations have activated. */
  readonly deferredRevives: readonly DeferredPiRevive[]
  readonly skipped: readonly RecordedPiMigrationSkip[]
  readonly entries: readonly PiMigrationEntry[]
  readonly manifests: Readonly<Record<string, Readonly<Record<string, string>>>>
}

const key = (entry: PiMigrationCount): string => `${entry.place}/${entry.stationId}/${entry.from}`
const countSort = (left: PiMigrationCount, right: PiMigrationCount): number => key(left).localeCompare(key(right))
const digest = (text: string): string => createHash("sha256").update(text).digest("hex")

export const piSourceManifests = (sources: PiMigrationIntent["targetFiles"]): PiMigrationPlan["manifests"] => {
  const manifests: Record<string, Record<string, string>> = {}
  for (const [stationId, files] of Object.entries(sources)) {
    if (!NAME.test(stationId) || files === null || typeof files !== "object" || Array.isArray(files)) throw new Error("The target Pi source plan is invalid.")
    const entries = Object.entries(files)
    if (entries.length > 16 || entries.some(([name, text]) => !NAME.test(name) || typeof text !== "string") ||
      entries.reduce((size, [, text]) => size + Buffer.byteLength(text), 0) > 256 * 1024) throw new Error("The target Pi source plan is invalid.")
    manifests[stationId] = Object.fromEntries(entries.map(([name, text]) => [name, digest(text)]))
  }
  return manifests
}

export const planPiProgramMigration = (before: StateDocument, intent: PiMigrationIntent): PiMigrationPlan => {
  if (!Number.isSafeInteger(before.revision) || before.revision < 0 || before.revision >= Number.MAX_SAFE_INTEGER) throw new Error("The state revision cannot be migrated.")
  const allIds = [
    ...before.stations.flatMap((station) => station.sessions.map((session) => session.id)),
    ...before.archived.map((entry) => entry.session.id),
  ]
  if (new Set(allIds).size !== allIds.length) throw new Error("The state document repeats a session identity.")
  const inventory = new Map<string, PiMigrationCount>()
  const seen = new Set<string>()
  const marked = new Map(intent.interrupted.map((entry) => [`${entry.stationId}/${entry.id}`, entry]))
  if (marked.size !== intent.interrupted.length) throw new Error("The interrupted-session list repeats an identity.")
  const skipKey = (entry: PiMigrationSkip): string => `${entry.place}/${entry.stationId}/${entry.id}`
  const skipEntries = intent.skipMissing ?? []
  const missing = new Map(skipEntries.map((entry) => [skipKey(entry), entry]))
  if (missing.size !== skipEntries.length) throw new Error("The missing-transcript review repeats a session.")
  const skipped: RecordedPiMigrationSkip[] = []
  const entries: PiMigrationEntry[] = []
  const deferredRevives: DeferredPiRevive[] = []
  const targetStations = new Set<string>()
  const manifests = piSourceManifests(intent.targetFiles)
  const revision = before.revision + 1
  let count = 0

  const migrate = (stationId: string, place: PiMigrationCount["place"], session: SessionRecord): SessionRecord => {
    const run = session.run
    if (run?.kind !== "conversation" || !OLD.has(run.program)) return session
    if (seen.has(session.id)) throw new Error(`The old Pi session "${session.id}" appears twice.`)
    seen.add(session.id)
    const from = run.program as PiMigrationCount["from"]
    const group = { place, stationId, from, count: 0 }
    const at = key(group)
    inventory.set(at, { ...group, count: (inventory.get(at)?.count ?? 0) + 1 })
    targetStations.add(stationId)
    if (session.alive) throw new Error(`The old Pi session "${session.id}" is still alive.`)
    const absent = missing.get(`${place}/${stationId}/${session.id}`)
    if (absent !== undefined) {
      if (absent.from !== from || absent.epoch !== run.summary.epoch || absent.reason !== "transcript-missing" ||
        marked.has(`${stationId}/${session.id}`)) throw new Error(`The missing-transcript review for "${session.id}" changed.`)
      missing.delete(`${place}/${stationId}/${session.id}`)
      const markedForRevive = run.restedByDaemon === true
      skipped.push({ ...absent, hadRestedByDaemon: markedForRevive, clearedRestedByDaemon: place === "live" && markedForRevive })
      if (place !== "live" || !markedForRevive) return session
      const { restedByDaemon: _stale, ...rest } = run
      return { ...session, run: rest } as SessionRecord // The decoder below checks the one-marker edit.
    }
    const deliberate = marked.get(`${stationId}/${session.id}`)
    if (deliberate !== undefined) {
      if (place !== "live" || run.summary.epoch !== deliberate.epoch || run.restedByDaemon !== true || run.interruptedTurn?.kind !== "shutdown") {
        throw new Error(`The interrupted-session proof for "${session.id}" no longer matches.`)
      }
      marked.delete(`${stationId}/${session.id}`)
    }
    if (place === "live" && run.restedByDaemon === true) {
      deferredRevives.push({ stationId, id: session.id, epoch: run.summary.epoch, interruptedThisCutover: deliberate !== undefined })
    }
    const { restedByDaemon: _rested, programIcon: _icon, files: _oldFiles, ...rest } = run
    const transcript = run.stateDir ?? run.sessionFile
    if (transcript === undefined) throw new Error(`The old Pi session "${session.id}" has no transcript locator.`)
    entries.push({ place, stationId, id: session.id, from, epoch: run.summary.epoch, transcript })
    count += 1
    return {
      ...session,
      run: {
        ...rest,
        program: "pi",
        programLabel: "Pi",
        ...(Object.keys(manifests[stationId] ?? {}).length === 0 ? {} : { files: manifests[stationId] }),
        ...(place === "archived" && _rested === true ? { restedByDaemon: true as const } : {}),
      },
    } as SessionRecord // The strict decoder below rechecks the exceptional program-id rewrite.
  }

  const stations = before.stations.map((station) => {
    const sessions = station.sessions.map((session) => migrate(station.id, "live", session))
    return sessions.some((session, index) => session !== station.sessions[index])
      ? { ...station, updatedRevision: revision, sessions }
      : station
  })
  const archived = before.archived.map((entry) => {
    const session = migrate(entry.stationId, "archived", entry.session)
    return session === entry.session ? entry : { ...entry, session }
  })
  if (marked.size !== 0) throw new Error("An interrupted-session proof names no migrated live record.")
  if (missing.size !== 0) throw new Error("A missing-transcript review names no old Pi record.")
  const actual = [...inventory.values()].sort(countSort)
  const expected = [...intent.expected].sort(countSort)
  if (expected.some((entry) => !Number.isSafeInteger(entry.count) || entry.count <= 0 || !OLD.has(entry.from)) ||
    JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error("The old Pi program inventory differs from the reviewed migration intent.")
  if (count === 0 || [...targetStations].some((stationId) => !Object.hasOwn(manifests, stationId)) ||
    Object.keys(manifests).some((stationId) => !targetStations.has(stationId))) throw new Error("The target Pi source inventory differs from the old records.")
  if ([...targetStations].some((stationId) => before.stations.find((station) => station.id === stationId)?.agent !== "pi")) {
    throw new Error("The authored Pi source has not been activated for every migrated station.")
  }
  const document = decodeStateDocument({ ...before, revision, stations, archived })
  return { document, count, inventory: actual, deferredRevives, skipped, entries, manifests }
}
