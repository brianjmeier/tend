import { randomUUID } from "node:crypto"
import { lstat } from "node:fs/promises"
import { writeOwnerFile } from "../state/owner-file"
import { readStableRegularFile } from "../state/stable-regular-file"

const MAX_DOCUMENT_BYTES = 256 * 1024
const MAX_GRANTS = 2_000
const MAX_LABELS = 128
const MAX_LABEL_LENGTH = 128
const VERSION = 1

export type SessionGrant = {
  id: string
  issuer: string
  sessionId: string
  for: "user"
  resources: string[]
  operations: string[]
  epoch: string
  state: "active" | "revoked"
}

type GrantEpoch = { issuer: string; sessionId: string; epoch: string }
type Document = { version: 1; grants: SessionGrant[]; revokedEpochs: GrantEpoch[] }
type StoreOptions = {
  path: string
  write?: typeof writeOwnerFile
  id?: () => string
}
export type GrantUse = { sessionId: string; issuer: string; operation: string; resource: string }

const refused = (): Error => new Error("The session grant document is invalid or unsafe.")
const validLabel = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= MAX_LABEL_LENGTH && !/[\u0000-\u001f\u007f]/u.test(value)
const validLabels = (value: unknown): value is string[] => Array.isArray(value) && value.length > 0 && value.length <= MAX_LABELS && value.every(validLabel) && new Set(value).size === value.length
const sameLabels = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((label) => right.includes(label))
const exactKeys = (value: Record<string, unknown>, keys: string[]): boolean => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))

const decode = (text: string): Document => {
  let value: unknown
  try { value = JSON.parse(text) } catch { throw refused() }
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      !(exactKeys(value as Record<string, unknown>, ["version", "grants"]) ||
        exactKeys(value as Record<string, unknown>, ["version", "grants", "revokedEpochs"]))) throw refused()
  const document = value as Record<string, unknown>
  const rawEpochs = document.revokedEpochs ?? []
  if (document.version !== VERSION || !Array.isArray(document.grants) || !Array.isArray(rawEpochs) ||
      document.grants.length + rawEpochs.length > MAX_GRANTS) throw refused()
  const ids = new Set<string>()
  const grants = document.grants.map((entry): SessionGrant => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw refused()
    const grant = entry as Record<string, unknown>
    if (!exactKeys(grant, ["id", "issuer", "sessionId", "for", "resources", "operations", "epoch", "state"]) ||
      !validLabel(grant.id) || ids.has(grant.id) || !validLabel(grant.issuer) || !validLabel(grant.sessionId) || grant.for !== "user" ||
      !validLabels(grant.resources) || !validLabels(grant.operations) || !validLabel(grant.epoch) ||
      (grant.state !== "active" && grant.state !== "revoked")) throw refused()
    ids.add(grant.id)
    return { id: grant.id, issuer: grant.issuer, sessionId: grant.sessionId, for: "user", resources: grant.resources, operations: grant.operations, epoch: grant.epoch, state: grant.state }
  })
  const revokedEpochs = rawEpochs.map((value: unknown): GrantEpoch => {
    if (!value || typeof value !== "object" || Array.isArray(value) ||
        !exactKeys(value as Record<string, unknown>, ["issuer", "sessionId", "epoch"])) throw refused()
    const epoch = value as Record<string, unknown>
    if (!validLabel(epoch.issuer) || !validLabel(epoch.sessionId) || !validLabel(epoch.epoch)) throw refused()
    return { issuer: epoch.issuer, sessionId: epoch.sessionId, epoch: epoch.epoch }
  })
  const epochKey = (entry: GrantEpoch): string => JSON.stringify([entry.issuer, entry.sessionId, entry.epoch])
  if (new Set(revokedEpochs.map(epochKey)).size !== revokedEpochs.length ||
      revokedEpochs.some((entry) => grants.some((grant) => epochKey(grant) === epochKey(entry)))) throw refused()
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

/** Durable, daemon-owned grant authority. All mutations and reads share one order. */
export const openSessionGrantStore = async (options: StoreOptions) => {
  let document = await load(options.path)
  let fenced = false
  let tail: Promise<void> = Promise.resolve()
  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const result = tail.then(work)
    tail = result.then(() => undefined, () => undefined)
    return result
  }
  const save = async (next: Document): Promise<void> => {
    const text = JSON.stringify(next)
    if (Buffer.byteLength(text, "utf8") > MAX_DOCUMENT_BYTES) throw new Error("The session grant document is full.")
    try { await (options.write ?? writeOwnerFile)(options.path, text, 0o600) }
    catch (error) { fenced = true; throw error }
    document = next
  }
  const currentGrant = (use: GrantUse): SessionGrant | undefined => {
    for (let index = document.grants.length - 1; index >= 0; index -= 1) {
      const entry = document.grants[index]!
      if (entry.state === "active" && entry.sessionId === use.sessionId && entry.issuer === use.issuer &&
          entry.operations.includes(use.operation) && entry.resources.includes(use.resource)) return entry
    }
    return undefined
  }
  const resolve = (use: GrantUse): Promise<SessionGrant | undefined> => serialize(async () => {
    if (fenced) return undefined
    const grant = currentGrant(use)
    return grant === undefined ? undefined : { ...grant, resources: [...grant.resources], operations: [...grant.operations] }
  })
  return {
    mint: (input: { issuer: string; sessionId: string; for: "user"; resources: string[]; operations: string[]; epoch: string }): Promise<{ id: string }> => serialize(async () => {
      if (fenced) throw refused()
      if (!validLabel(input.issuer) || !validLabel(input.sessionId) || input.for !== "user" || !validLabels(input.resources) || !validLabels(input.operations) || !validLabel(input.epoch)) throw new Error("Invalid session grant.")
      const previous = document.grants.find((grant) => grant.issuer === input.issuer && grant.sessionId === input.sessionId && grant.epoch === input.epoch)
      if (previous !== undefined) {
        if (!sameLabels(previous.resources, input.resources) || !sameLabels(previous.operations, input.operations)) throw new Error("This grant epoch already has a different scope.")
        if (previous.state === "revoked") throw new Error("This grant epoch was already revoked.")
        return { id: previous.id }
      }
      if (document.revokedEpochs.some((entry) => entry.issuer === input.issuer && entry.sessionId === input.sessionId && entry.epoch === input.epoch)) throw new Error("This grant epoch was already revoked.")
      if (document.grants.length + document.revokedEpochs.length >= MAX_GRANTS) throw new Error("The session grant document is full.")
      const id = options.id?.() ?? randomUUID()
      if (!validLabel(id) || document.grants.some((grant) => grant.id === id)) throw new Error("Grant id must be fresh.")
      const grant: SessionGrant = { id, issuer: input.issuer, sessionId: input.sessionId, for: "user", resources: [...input.resources], operations: [...input.operations], epoch: input.epoch, state: "active" }
      await save({ ...document, grants: [...document.grants, grant] })
      return { id }
    }),
    revoke: (input: { issuer: string; id: string }): Promise<void> => serialize(async () => {
      if (fenced) throw refused()
      const index = document.grants.findIndex((grant) => grant.id === input.id && grant.issuer === input.issuer)
      if (index < 0 || document.grants[index]!.state === "revoked") return
      const grants = document.grants.map((grant, i) => i === index ? { ...grant, state: "revoked" as const } : grant)
      await save({ ...document, grants })
    }),
    revokeEpoch: (input: GrantEpoch): Promise<void> => serialize(async () => {
      if (fenced) throw refused()
      if (!validLabel(input.issuer) || !validLabel(input.sessionId) || !validLabel(input.epoch)) throw new Error("Invalid session grant epoch.")
      const grant = document.grants.find((entry) => entry.issuer === input.issuer && entry.sessionId === input.sessionId && entry.epoch === input.epoch)
      if (grant !== undefined) {
        if (grant.state === "revoked") return
        const grants = document.grants.map((entry) => entry === grant ? { ...entry, state: "revoked" as const } : entry)
        await save({ ...document, grants })
        return
      }
      if (document.revokedEpochs.some((entry) => entry.issuer === input.issuer && entry.sessionId === input.sessionId && entry.epoch === input.epoch)) return
      if (document.grants.length + document.revokedEpochs.length >= MAX_GRANTS) throw new Error("The session grant document is full.")
      await save({ ...document, revokedEpochs: [...document.revokedEpochs, input] })
    }),
    /** Internal metadata for an issuer-scoped journal projection. Revoked
     * records remain visible so old calls retain their epoch identity. */
    list: (): Promise<SessionGrant[]> => serialize(async () => {
      if (fenced) throw refused()
      return document.grants.map((grant) => ({ ...grant, resources: [...grant.resources], operations: [...grant.operations] }))
    }),
    resolve,
    authorize: async (use: GrantUse): Promise<boolean> => (await resolve(use)) !== undefined,
  }
}

export type SessionGrantStore = Awaited<ReturnType<typeof openSessionGrantStore>>
