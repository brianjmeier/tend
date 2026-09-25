/** Pure plan for replacing one pinned Pi model-discovery source in stopped
 * state. The raw launch fallback policy is a separate, explicit gate. */

import { createHash } from "node:crypto"

import { decodeStateDocument, type SessionRecord, type StateDocument } from "../../apps/daemon/src/state/state-document"

const SOURCE = "litellm-models.js"
const FAIL_CLOSED = "/dev/null/tend-pi-context-required"
export const PINNED_CACHE_ONLY_SOURCE_SHA256 = "a8f84feebd4dc450f2b5977336c41283d15b903e5ad91167e3c7f5d751b43b1d"
export const PINNED_CACHE_ONLY_SOURCE_BYTES = 7_757
export const PINNED_OLD_SOURCE_SHA256 = "357b7663636a69cf12281f01c5330d31ead212712abebee3793acae7866eae25"
const CONTEXTS = new Set(["workers", "prs", "retrospective"])
const OLD_IDS = new Set(["devbox-pi", "shell-pi"])
const sha = (source: string): string => createHash("sha256").update(source).digest("hex")

export type PiCacheCount = { readonly place: "live" | "archived"; readonly contextId: string; readonly oldHash: string; readonly count: number }
export type PiCacheRawScript = { readonly sha256: string; readonly count: number }
export type PiCacheSkippedOldId = { readonly contextId: string; readonly id: string; readonly program: "devbox-pi" | "shell-pi"; readonly epoch: number }
export type PiCacheFileMigrationIntent = {
  readonly targetSource: string
  readonly expected: readonly PiCacheCount[]
  /** Exact historical /bin/sh script body identities, from the reviewed
   * stopped-state inventory. Launches remain unchanged until the fallback
   * autoload proof decides whether that is safe. */
  readonly rawScripts: readonly PiCacheRawScript[]
  readonly skippedOldIds: readonly PiCacheSkippedOldId[]
}

export type PiCacheEntry = { readonly place: "live" | "archived"; readonly contextId: string; readonly id: string; readonly epoch: number; readonly oldHash: string; readonly newHash: string; readonly rawScriptSha256?: string; readonly oldLaunchSha256?: string; readonly newLaunchSha256?: string; readonly oldLaunch?: SessionRecord["launch"]; readonly newLaunch?: SessionRecord["launch"] }
export type PiCacheFilePlan = { readonly document: StateDocument; readonly count: number; readonly targetHash: string; readonly entries: readonly PiCacheEntry[]; readonly inventory: readonly PiCacheCount[]; readonly rawInventory: readonly PiCacheRawScript[] }

const key = (entry: PiCacheCount): string => `${entry.place}/${entry.contextId}/${entry.oldHash}`
const sorted = <T>(entries: readonly T[], name: (entry: T) => string): T[] => [...entries].sort((left, right) => name(left).localeCompare(name(right)))

export const planPiCacheFileMigrationAtHash = (
  before: StateDocument,
  intent: PiCacheFileMigrationIntent,
  expectedTargetHash: string,
  expectedBytes: number,
  expectedOldHash: string,
): PiCacheFilePlan => {
  if (typeof intent.targetSource !== "string" || intent.targetSource.length === 0 || Buffer.byteLength(intent.targetSource) > 256 * 1024) {
    throw new Error("The cache-only Pi source is invalid or over its bound.")
  }
  const targetHash = sha(intent.targetSource)
  if (targetHash !== expectedTargetHash || Buffer.byteLength(intent.targetSource) !== expectedBytes) throw new Error("The cache-only Pi source differs from its reviewed bytes.")
  if (!Number.isSafeInteger(before.revision) || before.revision >= Number.MAX_SAFE_INTEGER) throw new Error("The state revision cannot be advanced.")
  const all = [...before.contexts.flatMap((context) => context.sessions), ...before.archived.map((entry) => entry.session)]
  if (new Set(all.map((session) => session.id)).size !== all.length) throw new Error("The state repeats a session identity.")
  const reviewedSkips = new Map(intent.skippedOldIds.map((entry) => [entry.id, entry]))
  if (reviewedSkips.size !== intent.skippedOldIds.length) throw new Error("The skipped old-ID review repeats a session.")
  const inventory = new Map<string, PiCacheCount>()
  const rawInventory = new Map<string, number>()
  const entries: PiCacheEntry[] = []
  let count = 0

  const migrate = (place: PiCacheCount["place"], contextId: string, session: SessionRecord): SessionRecord => {
    const run = session.run
    if (run?.kind !== "conversation") return session
    const oldId = OLD_IDS.has(run.program)
    const sourceHash = run.files?.[SOURCE]
    if (oldId) {
      const reviewed = reviewedSkips.get(session.id)
      if (reviewed === undefined || reviewed.contextId !== contextId || reviewed.program !== run.program || reviewed.epoch !== run.summary.epoch || sourceHash !== undefined) {
        throw new Error(`The old Pi record ${session.id} differs from the five reviewed skips.`)
      }
      if (session.alive || run.summary.status !== "exited" ||
        JSON.stringify([session.launch, run.files ?? {}]).includes(SOURCE) ||
        intent.expected.some((entry) => JSON.stringify(session.launch).includes(entry.oldHash))) {
        throw new Error(`The skipped old Pi record ${session.id} can still reach the old source.`)
      }
      reviewedSkips.delete(session.id)
      return session
    }
    if (run.program !== "pi") {
      if (sourceHash !== undefined) throw new Error(`An unreviewed program carries ${SOURCE}.`)
      return session
    }
    if (!CONTEXTS.has(contextId)) {
      if (sourceHash !== undefined) throw new Error(`Day or another unreviewed context carries ${SOURCE}.`)
      return session
    }
    if (sourceHash === undefined) throw new Error(`The Pi record ${session.id} has no pinned model-discovery source.`)
    if (session.alive || run.summary.status !== "exited") throw new Error(`The Pi record ${session.id} is not stopped.`)
    if (before.contexts.find((context) => context.id === contextId)?.agent !== "pi") throw new Error(`The ${contextId} authored Pi context is unavailable.`)
    if (sourceHash === targetHash) {
      if (JSON.stringify([session.launch, run.files]).includes(expectedOldHash)) {
        throw new Error(`The new Pi record ${session.id} still names the old source.`)
      }
      return session // A new session already spawned after source activation.
    }
    if (!/^[0-9a-f]{64}$/.test(sourceHash)) throw new Error("The old Pi source digest is invalid.")
    if (sourceHash !== expectedOldHash) throw new Error("The old Pi source differs from its reviewed digest.")
    const group: PiCacheCount = { place, contextId, oldHash: sourceHash, count: 0 }
    const at = key(group)
    inventory.set(at, { ...group, count: (inventory.get(at)?.count ?? 0) + 1 })
    let rawScriptSha256: string | undefined
    let oldLaunchSha256: string | undefined
    let nextLaunch = session.launch
    if (!("kind" in session.launch)) {
      const launch = session.launch
      if (launch.executable !== "/bin/sh" || launch.args?.[0] !== "-c" || typeof launch.args[1] !== "string" ||
        !["tend-shell-pi", "tend-devbox-pi"].includes(launch.args[2] ?? "")) throw new Error(`The raw launch for ${session.id} has an unreviewed shape.`)
      const serialized = JSON.stringify([launch.args, launch.env ?? {}])
      if (serialized.includes(SOURCE) || serialized.includes(sourceHash)) throw new Error(`The raw launch for ${session.id} names the old source directly.`)
      rawScriptSha256 = sha(launch.args[1])
      rawInventory.set(rawScriptSha256, (rawInventory.get(rawScriptSha256) ?? 0) + 1)
      oldLaunchSha256 = sha(JSON.stringify(launch))
      nextLaunch = { ...launch, executable: FAIL_CLOSED, args: [] }
    }
    entries.push({ place, contextId, id: session.id, epoch: run.summary.epoch, oldHash: sourceHash, newHash: targetHash,
      ...(rawScriptSha256 === undefined ? {} : { rawScriptSha256, oldLaunchSha256, newLaunchSha256: sha(JSON.stringify(nextLaunch)), oldLaunch: session.launch, newLaunch: nextLaunch }) })
    count += 1
    return { ...session, launch: nextLaunch, run: { ...run, files: { ...run.files, [SOURCE]: targetHash } } } as SessionRecord
  }

  const revision = before.revision + 1
  const contexts = before.contexts.map((context) => {
    const sessions = context.sessions.map((session) => migrate("live", context.id, session))
    return sessions.some((session, index) => session !== context.sessions[index])
      ? { ...context, updatedRevision: revision, sessions }
      : context
  })
  const archived = before.archived.map((entry) => {
    const session = migrate("archived", entry.contextId, entry.session)
    return session === entry.session ? entry : { ...entry, session }
  })
  if (reviewedSkips.size !== 0) throw new Error("One reviewed old-ID skip was not found.")
  const actual = sorted([...inventory.values()], key), expected = sorted(intent.expected, key)
  if (count === 0 || JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error("The old Pi source inventory changed.")
  const rawActual = sorted([...rawInventory].map(([sha256, count]) => ({ sha256, count })), (entry) => entry.sha256)
  const rawExpected = sorted(intent.rawScripts, (entry) => entry.sha256)
  if (JSON.stringify(rawActual) !== JSON.stringify(rawExpected)) throw new Error("The reviewed raw launch script inventory changed.")
  const document = decodeStateDocument({ ...before, revision, contexts, archived })
  return { document, count, targetHash, entries, inventory: actual, rawInventory: rawActual }
}

/** Production callers cannot choose an unreviewed extension source. */
export const planPiCacheFileMigration = (before: StateDocument, intent: PiCacheFileMigrationIntent): PiCacheFilePlan =>
  planPiCacheFileMigrationAtHash(before, intent, PINNED_CACHE_ONLY_SOURCE_SHA256, PINNED_CACHE_ONLY_SOURCE_BYTES, PINNED_OLD_SOURCE_SHA256)
