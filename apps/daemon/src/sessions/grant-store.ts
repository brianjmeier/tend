import { createHash } from "node:crypto"
import { lstat, mkdir, readdir, rename, rm } from "node:fs/promises"
import { dirname, join } from "node:path"
import { syncOwnerDirectory, writeOwnerFile } from "../state/owner-file"
import { readStableRegularFile } from "../state/stable-regular-file"
import { reporterOf, type Report } from "../runtime/report"

const MAX_DOCUMENT_BYTES = 256 * 1024
const MAX_GRANTS = 2_000
const MAX_RECORD_BYTES = 128 * 1024
const MAX_LABELS = 128
const MAX_LABEL_LENGTH = 128
const COMPACTION_FLOOR = 1_000
const VERSION = 1
const RECORD_FILE = /^([0-9]{16})-([ger])-([0-9a-f]{64})\.json$/u
const TEMP_FILE = /^[0-9]{16}-[ger]-[0-9a-f]{64}\.json\.[0-9a-f-]{36}\.tmp$/u

export type SessionGrant = {
  id: string
  issuer: string
  sessionId: string
  for: "user" | "session"
  resources: string[]
  operations: string[]
  epoch: string
  state: "active" | "revoked"
  review?: "issuer"
}

type GrantEpoch = { issuer: string; sessionId: string; epoch: string }
type Document = { version: 1; grants: SessionGrant[]; revokedEpochs: GrantEpoch[] }
type StoreOptions = {
  path: string
  write?: typeof writeOwnerFile
  id: () => string
  report?: Report
}
export type GrantRetention = {
  isDeclaredHeld(grant: { issuer: string; sessionId: string }): boolean
  isReferenced(grantId: string): boolean
}
export type GrantChange = { kind: "session"; sessionId: string } | { kind: "store" }
export type GrantUse = { sessionId: string; issuer: string; for?: "user" | "session"; operation: string; resource: string }

const refused = (): Error => new Error("The session grant document is invalid or unsafe.")
const validLabel = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= MAX_LABEL_LENGTH && !/[\u0000-\u001f\u007f]/u.test(value)
const validLabels = (value: unknown): value is string[] => Array.isArray(value) && value.length > 0 && value.length <= MAX_LABELS && value.every(validLabel) && new Set(value).size === value.length
const sameLabels = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((label) => right.includes(label))
const exactKeys = (value: Record<string, unknown>, keys: string[]): boolean => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
const epochKey = (entry: GrantEpoch): string => JSON.stringify([entry.issuer, entry.sessionId, entry.epoch])

const decode = (text: string, legacy = true): Document => {
  let value: unknown
  try { value = JSON.parse(text) } catch { throw refused() }
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      !(exactKeys(value as Record<string, unknown>, ["version", "grants"]) ||
        exactKeys(value as Record<string, unknown>, ["version", "grants", "revokedEpochs"]))) throw refused()
  const document = value as Record<string, unknown>
  const rawEpochs = document.revokedEpochs ?? []
  if (document.version !== VERSION || !Array.isArray(document.grants) || !Array.isArray(rawEpochs) ||
      (legacy && document.grants.length + rawEpochs.length > MAX_GRANTS)) throw refused()
  const ids = new Set<string>()
  const grants = document.grants.map((entry): SessionGrant => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw refused()
    const grant = entry as Record<string, unknown>
    const keys = ["id", "issuer", "sessionId", "for", "resources", "operations", "epoch", "state"]
    if (!(exactKeys(grant, keys) || (exactKeys(grant, [...keys, "review"]) && grant.review === "issuer")) ||
      !validLabel(grant.id) || ids.has(grant.id) || !validLabel(grant.issuer) || !validLabel(grant.sessionId) || (grant.for !== "user" && grant.for !== "session") ||
      !validLabels(grant.resources) || !validLabels(grant.operations) || !validLabel(grant.epoch) ||
      (grant.state !== "active" && grant.state !== "revoked")) throw refused()
    ids.add(grant.id)
    return { id: grant.id, issuer: grant.issuer, sessionId: grant.sessionId, for: grant.for, resources: grant.resources, operations: grant.operations, epoch: grant.epoch, state: grant.state,
      ...(grant.review === "issuer" ? { review: "issuer" as const } : {}) }
  })
  const revokedEpochs = rawEpochs.map((value: unknown): GrantEpoch => {
    if (!value || typeof value !== "object" || Array.isArray(value) ||
        !exactKeys(value as Record<string, unknown>, ["issuer", "sessionId", "epoch"])) throw refused()
    const epoch = value as Record<string, unknown>
    if (!validLabel(epoch.issuer) || !validLabel(epoch.sessionId) || !validLabel(epoch.epoch)) throw refused()
    return { issuer: epoch.issuer, sessionId: epoch.sessionId, epoch: epoch.epoch }
  })
  const grantEpochs = new Set(grants.map(epochKey))
  if (new Set(revokedEpochs.map(epochKey)).size !== revokedEpochs.length ||
      revokedEpochs.some((entry) => grantEpochs.has(epochKey(entry))) ||
      grantEpochs.size !== grants.length) throw refused()
  return { version: VERSION, grants, revokedEpochs }
}

const load = async (path: string): Promise<Document> => {
  try {
    await lstat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: VERSION, grants: [], revokedEpochs: [] }
    throw error
  }
  const bytes = await readStableRegularFile({
    path,
    maximumSize: MAX_DOCUMENT_BYTES,
    accepts: (stat) => stat.nlink === 1 && (stat.mode & 0o777) === 0o600 && (typeof process.getuid !== "function" || stat.uid === process.getuid()),
    refused,
  })
  return decode(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
}

type RecordEntry = { kind: "grant"; grant: SessionGrant } | { kind: "epoch"; epoch: GrantEpoch } | { kind: "revoke"; id: string }
const recordName = (sequence: number, entry: RecordEntry): string => {
  const kind = entry.kind === "grant" ? "g" : entry.kind === "epoch" ? "e" : "r"
  const key = entry.kind === "grant" ? entry.grant.id : entry.kind === "epoch" ? epochKey(entry.epoch) : entry.id
  return `${String(sequence).padStart(16, "0")}-${kind}-${createHash("sha256").update(key).digest("hex")}.json`
}
const privateDirectory = async (path: string): Promise<boolean> => {
  let stat
  try { stat = await lstat(path) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false
    throw error
  }
  if (!stat.isDirectory() || (stat.mode & 0o777) !== 0o700 ||
    (typeof process.getuid === "function" && stat.uid !== process.getuid())) throw refused()
  return true
}
const loadRecords = async (directory: string): Promise<{ records: RecordEntry[]; grantPaths: string[] }> => {
  if (!await privateDirectory(directory)) return { records: [], grantPaths: [] }
  const names = (await readdir(directory)).filter((name) => !TEMP_FILE.test(name)).sort()
  const records: RecordEntry[] = []
  const grantPaths: string[] = []
  for (const [sequence, name] of names.entries()) {
    const match = RECORD_FILE.exec(name)
    if (!match || Number(match[1]) !== sequence) throw refused()
    const path = join(directory, name)
    const bytes = await readStableRegularFile({ path, maximumSize: MAX_RECORD_BYTES,
      accepts: (stat) => stat.nlink === 1 && (stat.mode & 0o777) === 0o600 && (typeof process.getuid !== "function" || stat.uid === process.getuid()), refused })
    let value: unknown
    try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) } catch { throw refused() }
    if (!value || typeof value !== "object" || Array.isArray(value) ||
      !(exactKeys(value as Record<string, unknown>, ["kind", "grant"]) || exactKeys(value as Record<string, unknown>, ["kind", "epoch"]) ||
        exactKeys(value as Record<string, unknown>, ["kind", "id"]))) throw refused()
    const raw = value as Record<string, unknown>
    let entry: RecordEntry
    if (raw.kind === "grant" && Object.hasOwn(raw, "grant")) {
      entry = { kind: "grant", grant: decode(JSON.stringify({ version: VERSION, grants: [raw.grant], revokedEpochs: [] })).grants[0]! }
      grantPaths.push(path)
    } else if (raw.kind === "epoch" && Object.hasOwn(raw, "epoch")) {
      entry = { kind: "epoch", epoch: decode(JSON.stringify({ version: VERSION, grants: [], revokedEpochs: [raw.epoch] })).revokedEpochs[0]! }
    } else if (raw.kind === "revoke" && validLabel(raw.id)) {
      entry = { kind: "revoke", id: raw.id }
    } else throw refused()
    if (recordName(sequence, entry) !== name) throw refused()
    records.push(entry)
  }
  return { records, grantPaths }
}

export const DECLARED_EPOCH = "declared:"
const isDeclaredEpoch = (grant: SessionGrant): boolean => grant.epoch.startsWith(DECLARED_EPOCH)

const recoverCompaction = async (directory: string): Promise<void> => {
  const next = `${directory}.next`
  if (!await privateDirectory(directory) && await privateDirectory(next)) {
    await rename(next, directory)
    await syncOwnerDirectory(dirname(directory))
  }
  await rm(next, { recursive: true, force: true })
  await rm(`${directory}.old`, { recursive: true, force: true })
}

export const openSessionGrantStore = async (options: StoreOptions) => {
  const directory = `${options.path}.records`
  await recoverCompaction(directory)
  const legacy = await load(options.path)
  const stored = await loadRecords(directory)
  const grants = legacy.grants.map((grant) => ({ ...grant }))
  const revokedEpochs = [...legacy.revokedEpochs]
  const revokedIds = new Set<string>()
  for (const entry of stored.records) {
    if (entry.kind === "grant") grants.push(entry.grant)
    else if (entry.kind === "epoch") revokedEpochs.push(entry.epoch)
    else {
      const index = grants.findIndex((grant) => grant.id === entry.id)
      if (index < 0 || index >= legacy.grants.length || grants[index]!.state !== "active" || revokedIds.has(entry.id)) throw refused()
      grants[index] = { ...grants[index]!, state: "revoked" }
      revokedIds.add(entry.id)
    }
  }
  const document = decode(JSON.stringify({
    version: VERSION,
    grants,
    revokedEpochs,
  }), false)
  const identityById = new Map(document.grants.map((grant) => [grant.id, { issuer: grant.issuer, epoch: grant.epoch }]))
  let recordCount = stored.records.length
  let compactedSize = 0
  let fenced = false
  let tail: Promise<void> = Promise.resolve()
  const toolChangeListeners = new Set<(change: GrantChange) => void>()
  const report = reporterOf(options.report)
  const publishToolChange = (change: GrantChange): void => {
    for (const listener of toolChangeListeners) {
      try { listener(change) }
      catch (error) { report("[tend] a session grant subscriber failed:", error) }
    }
  }
  const fence = (): void => {
    if (fenced) return
    fenced = true
    publishToolChange({ kind: "store" })
  }
  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const result = tail.then(work)
    tail = result.then(() => undefined, () => undefined)
    return result
  }
  const save = async (path: string, text: string): Promise<void> => {
    try { await (options.write ?? writeOwnerFile)(path, text, 0o600) }
    catch (error) { fence(); throw error }
  }
  const append = async (entry: RecordEntry): Promise<string> => {
    const text = JSON.stringify(entry)
    if (Buffer.byteLength(text, "utf8") > MAX_RECORD_BYTES) throw new Error("Invalid session grant.")
    try {
      if (!await privateDirectory(directory)) {
        await mkdir(directory, { mode: 0o700 })
        await syncOwnerDirectory(dirname(directory))
      }
    } catch (error) { fence(); throw error }
    const path = join(directory, recordName(recordCount, entry))
    await save(path, text)
    recordCount++
    return path
  }
  const saveGrant = async (index: number, grant: SessionGrant): Promise<void> => {
    if (index < legacy.grants.length) {
      await append({ kind: "revoke", id: grant.id })
    } else {
      await save(stored.grantPaths[index - legacy.grants.length]!, JSON.stringify({ kind: "grant", grant }))
    }
    document.grants[index] = grant
  }
  const currentGrant = (use: GrantUse): SessionGrant | undefined => {
    const matching = document.grants.filter((entry) => entry.state === "active" && entry.sessionId === use.sessionId &&
      entry.issuer === use.issuer && entry.for === (use.for ?? "user") &&
      entry.operations.includes(use.operation) && entry.resources.includes(use.resource)).reverse()
    return matching.find((entry) => entry.review !== undefined) ?? matching[0]
  }
  const resolve = (use: GrantUse): Promise<SessionGrant | undefined> => serialize(async () => {
    if (fenced) return undefined
    const grant = currentGrant(use)
    return grant === undefined ? undefined : { ...grant, resources: [...grant.resources], operations: [...grant.operations] }
  })
  const compactInto = async (retention: GrantRetention): Promise<void> => {
    const legacyGrants = document.grants.slice(0, legacy.grants.length)
    const legacyRevokes: RecordEntry[] = legacyGrants
      .filter((grant, index) => grant.state === "revoked" && legacy.grants[index]!.state === "active")
      .map((grant) => ({ kind: "revoke", id: grant.id }))
    const recorded = document.grants.slice(legacy.grants.length)
    const isKept = (grant: SessionGrant): boolean => retention.isReferenced(grant.id) ||
      (grant.state === "active" && (!isDeclaredEpoch(grant) || retention.isDeclaredHeld(grant)))
    const kept = recorded.filter(isKept)
    const dropped = recorded.filter((grant) => !isKept(grant))
    for (const grant of dropped) identityById.delete(grant.id)
    const tombstones = recorded
      .filter((grant) => !isKept(grant) && grant.state === "revoked" && !isDeclaredEpoch(grant))
      .map((grant): GrantEpoch => ({ issuer: grant.issuer, sessionId: grant.sessionId, epoch: grant.epoch }))
    const epochs = [...document.revokedEpochs.slice(legacy.revokedEpochs.length), ...tombstones]
    const entries: RecordEntry[] = [
      ...kept.map((grant): RecordEntry => ({ kind: "grant", grant })),
      ...epochs.map((epoch): RecordEntry => ({ kind: "epoch", epoch })),
      ...legacyRevokes,
    ]
    const next = `${directory}.next`
    const grantPaths: string[] = []
    try {
      await rm(next, { recursive: true, force: true })
      await mkdir(next, { mode: 0o700 })
      for (const [sequence, entry] of entries.entries()) {
        const path = join(next, recordName(sequence, entry))
        await (options.write ?? writeOwnerFile)(path, JSON.stringify(entry), 0o600)
        if (entry.kind === "grant") grantPaths.push(join(directory, recordName(sequence, entry)))
      }
      await syncOwnerDirectory(next)
    } catch (error) {
      for (const grant of dropped) identityById.set(grant.id, { issuer: grant.issuer, epoch: grant.epoch })
      await rm(next, { recursive: true, force: true }).catch(() => undefined)
      throw error
    }
    try {
      if (await privateDirectory(directory)) await rename(directory, `${directory}.old`)
      await rename(next, directory)
      await syncOwnerDirectory(dirname(directory))
    } catch (error) { fence(); throw error }
    document.grants = [...legacyGrants, ...kept]
    document.revokedEpochs = [...legacy.revokedEpochs, ...epochs]
    stored.grantPaths.splice(0, stored.grantPaths.length, ...grantPaths)
    recordCount = entries.length
    compactedSize = entries.length
    identityById.clear()
    for (const grant of document.grants) identityById.set(grant.id, { issuer: grant.issuer, epoch: grant.epoch })
    await rm(`${directory}.old`, { recursive: true, force: true })
  }
  return {
    isCompactionDue: (): boolean => recordCount >= Math.max(COMPACTION_FLOOR, 2 * compactedSize),
    compact: (retention: GrantRetention): Promise<void> => serialize(async () => {
      if (fenced) throw refused()
      await compactInto(retention)
    }),
    mint: (input: { issuer: string; sessionId: string; for: "user" | "session"; resources: string[]; operations: string[]; epoch: string; review?: "issuer" }): Promise<{ id: string }> => serialize(async () => {
      if (fenced) throw refused()
      if (!validLabel(input.issuer) || !validLabel(input.sessionId) || (input.for !== "user" && input.for !== "session") || !validLabels(input.resources) || !validLabels(input.operations) || !validLabel(input.epoch) ||
        (input.review !== undefined && input.review !== "issuer")) throw new Error("Invalid session grant.")
      const previous = document.grants.find((grant) => grant.issuer === input.issuer && grant.sessionId === input.sessionId && grant.epoch === input.epoch)
      if (previous !== undefined) {
        if (previous.for !== input.for || previous.review !== input.review || !sameLabels(previous.resources, input.resources) || !sameLabels(previous.operations, input.operations)) throw new Error("This grant epoch already has a different scope.")
        if (previous.state === "revoked") throw new Error("This grant epoch was already revoked.")
        return { id: previous.id }
      }
      if (document.revokedEpochs.some((entry) => entry.issuer === input.issuer && entry.sessionId === input.sessionId && entry.epoch === input.epoch)) throw new Error("This grant epoch was already revoked.")
      const id = options.id()
      if (!validLabel(id) || document.grants.some((grant) => grant.id === id)) throw new Error("Grant id must be fresh.")
      const grant: SessionGrant = { id, issuer: input.issuer, sessionId: input.sessionId, for: input.for, resources: [...input.resources], operations: [...input.operations], epoch: input.epoch, state: "active",
        ...(input.review === undefined ? {} : { review: input.review }) }
      const path = await append({ kind: "grant", grant })
      stored.grantPaths.push(path)
      document.grants.push(grant)
      identityById.set(id, { issuer: grant.issuer, epoch: grant.epoch })
      publishToolChange({ kind: "session", sessionId: grant.sessionId })
      return { id }
    }),
    revoke: (input: { issuer: string; id: string }): Promise<void> => serialize(async () => {
      if (fenced) throw refused()
      const index = document.grants.findIndex((grant) => grant.id === input.id && grant.issuer === input.issuer)
      if (index < 0 || document.grants[index]!.state === "revoked") return
      await saveGrant(index, { ...document.grants[index]!, state: "revoked" })
      publishToolChange({ kind: "session", sessionId: document.grants[index]!.sessionId })
    }),
    revokeSession: (input: { issuer: string; sessionId: string }): Promise<void> => serialize(async () => {
      if (fenced) throw refused()
      if (!validLabel(input.issuer) || !validLabel(input.sessionId)) throw new Error("Invalid session grant owner.")
      let changed = false
      for (let index = 0; index < document.grants.length; index += 1) {
        const grant = document.grants[index]!
        if (grant.issuer === input.issuer && grant.sessionId === input.sessionId && grant.state === "active") {
          await saveGrant(index, { ...grant, state: "revoked" })
          changed = true
        }
      }
      if (changed) publishToolChange({ kind: "session", sessionId: input.sessionId })
    }),
    revokeEpoch: (input: GrantEpoch): Promise<void> => serialize(async () => {
      if (fenced) throw refused()
      if (!validLabel(input.issuer) || !validLabel(input.sessionId) || !validLabel(input.epoch)) throw new Error("Invalid session grant epoch.")
      const grant = document.grants.find((entry) => entry.issuer === input.issuer && entry.sessionId === input.sessionId && entry.epoch === input.epoch)
      if (grant !== undefined) {
        if (grant.state === "revoked") return
        await saveGrant(document.grants.indexOf(grant), { ...grant, state: "revoked" })
        publishToolChange({ kind: "session", sessionId: grant.sessionId })
        return
      }
      if (document.revokedEpochs.some((entry) => entry.issuer === input.issuer && entry.sessionId === input.sessionId && entry.epoch === input.epoch)) return
      await append({ kind: "epoch", epoch: input })
      document.revokedEpochs.push({ ...input })
    }),
    list: (): Promise<SessionGrant[]> => serialize(async () => {
      if (fenced) throw refused()
      return document.grants.map((grant) => ({ ...grant, resources: [...grant.resources], operations: [...grant.operations] }))
    }),
    identity: (id: string): { issuer: string; epoch: string } | undefined => {
      if (fenced) throw refused()
      return identityById.get(id)
    },
    resolve,
    authorize: async (use: GrantUse): Promise<boolean> => (await resolve(use)) !== undefined,
    subscribeToolChanges: (listener: (change: GrantChange) => void): (() => void) => {
      toolChangeListeners.add(listener)
      return () => { toolChangeListeners.delete(listener) }
    },
  }
}

export type SessionGrantStore = Awaited<ReturnType<typeof openSessionGrantStore>>
