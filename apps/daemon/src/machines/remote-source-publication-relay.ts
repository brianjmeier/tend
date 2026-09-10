/** Managed-channel source publication. Authority metadata is not a context registry. */
import { lstat } from "node:fs/promises"
import { join } from "node:path"
import { randomBytes, timingSafeEqual } from "node:crypto"
import { Effect, Schedule } from "effect"
import { decodeTendToolInput, type ContextLoadReceipt } from "../../../../packages/tend/src/index"
import type { MutationLease } from "../sessions/tend-handle"
import { ContextLoadPendingError, ContextLoadRefusedError } from "../contexts/context-load"
import { captureContextSource } from "../contexts/context-source-snapshot"
import { openContextSourcePublications, SourcePublicationPendingError } from "../contexts/context-source-publications"
import type { DaemonRuntime } from "../runtime/daemon-runtime"
import { foreignPromise } from "../runtime/foreign-work"
import type { DaemonChannelClient } from "../transport/daemon-channel-client"
import type { CapturedContextSource } from "../contexts/context-source-snapshot"
import { openContextSourceFilesystem } from "../contexts/context-source-filesystem"
import { readStableRegularFile } from "../state/stable-regular-file"
import { writeOwnerFile } from "../state/owner-file"
import { decodePublicationGrant, decodePublicationProvision, decodePublicationRequest, decodePublicationSettlement, publicationDigest, publicationHash, publicationLimits, validatePublicationCapture,
  type PublicationProvision, type PublicationRequest } from "./remote-source-publication-protocol"
import { reporterOf } from "../runtime/report"

const authorityOwners = new Set<string>()
const authorityBytes = 1024 * 1024, authorityGrants = 256
const refused = (): never => { throw new Error("The source publication authority was refused.") }
type AuthorityRecord = { readonly version: 1; readonly ownerId: string; readonly credential: string;
  readonly issued: readonly PublicationProvision[]; readonly received: readonly PublicationProvision[] }
const decodeAuthority = (value: unknown): AuthorityRecord => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return refused()
  const record = value as Record<string, unknown>
  if (Object.keys(record).length !== 5 || record.version !== 1 || !Array.isArray(record.issued) || !Array.isArray(record.received) ||
      record.issued.length > authorityGrants || record.received.length > authorityGrants) return refused()
  const ownerId = publicationDigest(record.ownerId), credential = publicationDigest(record.credential)
  const issued = record.issued.map(decodePublicationProvision), received = record.received.map(decodePublicationProvision)
  if (issued.some(value => value.grant.ownerId !== ownerId || value.credential !== credential) ||
      new Set(issued.map(value => value.grant.grantId)).size !== issued.length ||
      new Set(received.map(value => `${value.grant.contextId}:${value.grant.generation}`)).size !== received.length) return refused()
  return Object.freeze({ version: 1, ownerId, credential, issued: Object.freeze(issued), received: Object.freeze(received) })
}

/** Pulls only over already managed channels; the canonical journal owns every publication. */
export const createSourcePublicationRelay = (options: {
  runtime: DaemonRuntime
  authority: Awaited<ReturnType<typeof openSourcePublicationAuthority>>
  machines: { machineIds(): string[]; clientForMachine(machineId: string): DaemonChannelClient | undefined }
  loads: { loadPublication(peerMachineId: string, request: unknown, capture?: CapturedContextSource): Promise<ContextLoadReceipt> }
  pollIntervalMs?: number
  /** Where a failed poll pass is spoken; the daemon's stderr. */
  report?: (message: string, error: unknown) => void
}) => {
  const abort = new AbortController(), scope = options.runtime.scope("services").child(() => abort.abort())
  const interval = options.pollIntervalMs ?? 1000
  const report = reporterOf(options.report)
  if (!Number.isSafeInteger(interval) || interval < 0) throw new Error("The publication relay interval is invalid.")
  let active: Promise<void> | undefined, started = false, failure: unknown
  scope.own(async () => { await active?.catch(() => {}) })
  const pollOnce = (): Promise<void> => {
    if (!scope.accepting) return Promise.reject(new ContextLoadPendingError("Publication relay is shutting down."))
    if (active) return active
    const run = (async () => {
      const owner = options.authority.owner(), errors: unknown[] = []
      for (const peerMachineId of options.machines.machineIds()) {
        if (!scope.accepting) break
        const client = options.machines.clientForMachine(peerMachineId)
        if (!client) continue
        const rpc = (method: string, input: Record<string, unknown>, maximumResponseBytes = 128 * 1024) => client.rpc(`source-publications.${method}`, input,
          { signal: abort.signal, publicationCredential: owner.credential, maximumResponseBytes })
        try {
          const list = await rpc("list", {})
          if (!Array.isArray(list) || list.length > publicationLimits.records) return refused()
          const seen = new Set<string>()
          for (const item of list) {
            if (!scope.accepting) break
            if (!item || typeof item !== "object" || Array.isArray(item) ||
                Object.keys(item).sort().join(",") !== "inputDigest,key,requestId,sourceDigest,status") return refused()
            const key = publicationDigest(item.key)
            publicationDigest(item.inputDigest); publicationDigest(item.sourceDigest)
            if (seen.has(key) || (item.status !== "pending" && item.status !== "settled")) return refused()
            seen.add(key)
            if (item.status === "settled") continue
            const raw = await rpc("read", { key }, publicationLimits.requestBytes)
            if (!raw || typeof raw !== "object" || Array.isArray(raw)) return refused()
            const payload = raw as Record<string, unknown>, request = options.authority.verify(peerMachineId, payload.request)
            if (request.key !== key || request.inputDigest !== item.inputDigest || request.sourceDigest !== item.sourceDigest || request.input.requestId !== item.requestId) return refused()
            if (payload.settlement !== undefined) { decodePublicationSettlement(payload.settlement, request); continue }
            if (Object.keys(payload).sort().join(",") !== "capture,request") return refused()
            const capture = validatePublicationCapture(request, payload.capture)
            if (!scope.accepting) break
            let outcome: import("./remote-source-publication-protocol").PublicationOutcome
            try { outcome = { status: "completed", receipt: await options.loads.loadPublication(peerMachineId, request, capture) } }
            catch (error) {
              if (!(error instanceof ContextLoadRefusedError)) throw error
              outcome = { status: "rejected", code: error.code, message: error.message.slice(0, 4096) }
            }
            const settlement = decodePublicationSettlement({ version: 1, key, inputDigest: request.inputDigest, outcome }, request)
            if (!scope.accepting) break
            const answer = decodePublicationSettlement(await rpc("settle", { key, settlement }), request)
            if (publicationHash(answer) !== publicationHash(settlement)) return refused()
          }
        } catch (error) { errors.push(error) }
      }
      if (errors.length === 1) throw errors[0]
      if (errors.length) throw new AggregateError(errors, "Source publication relay has pending peers.")
    })()
    active = run
    void run.then(() => { active = undefined; failure = undefined }, error => { active = undefined; failure = error })
    return run
  }
  return {
    pollOnce,
    start: () => {
      if (started || interval === 0) return
      if (!scope.accepting) throw new ContextLoadPendingError("Publication relay is shutting down.")
      started = true
      /* Each pass is a foreign wait the fiber joins; a failed pass is spoken
         and latched for `failure()`, never carried silently to the next. A
         pass the relay's own shutdown aborted is the acknowledgement of that
         abort, not news: it is latched but not spoken. */
      scope.runFork(Effect.repeat(
        foreignPromise(() => pollOnce(), "settled").pipe(
          Effect.catchAll(error => Effect.sync(() => {
            failure = error
            if (scope.accepting) report("[tend] a source publication relay pass failed:", error)
          })),
        ),
        Schedule.spaced(interval),
      ))
    },
    stop: () => scope.close(),
    failure: () => failure,
  }
}

/** One bounded private authority file, retained across both daemon restarts. */
export const openSourcePublicationAuthority = async (options: { runtime: DaemonRuntime; stateDirectory: string; machineId: string }) => {
  const path = join(options.stateDirectory, "source-publication-authority.json"), filesystem = openContextSourceFilesystem()
  let stopped = false, fenced = false, rootKey: string | undefined, active: Promise<unknown> | undefined, closing: Promise<void> | undefined
  let record!: AuthorityRecord
  const started = Promise.withResolvers<void>(); void started.promise.catch(() => {})
  const close = (): Promise<void> => {
    stopped = true
    return closing ??= (async () => {
      await started.promise.catch(() => {}); await active?.catch(() => {})
      filesystem.close(); if (rootKey) authorityOwners.delete(rootKey)
    })()
  }
  options.runtime.own(close)
  const assertOpen = () => { if (stopped || fenced) throw new Error("Publication authority is closed or needs restart reconciliation.") }
  const identity = async () => {
    const stat = await lstat(options.stateDirectory, { bigint: true })
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== BigInt(process.getuid!()) || (stat.mode & 0o777n) !== 0o700n) return refused()
    return `${stat.dev}:${stat.ino}`
  }
  const guard = async () => {
    try { if (await identity() !== rootKey) return refused() }
    catch (error) { fenced = true; throw error }
  }
  const persist = async (next: AuthorityRecord) => {
    const normalized = decodeAuthority(next), text = JSON.stringify(normalized)
    if (Buffer.byteLength(text) > authorityBytes) throw new Error("Publication authority capacity exhausted.")
    try { await guard(); await writeOwnerFile(path, text, 0o600); await guard() }
    catch (error) { fenced = true; throw error }
    record = normalized
  }
  const serialize = <T>(run: () => Promise<T>): Promise<T> => {
    try { assertOpen() } catch (error) { return Promise.reject(error) }
    if (active) return Promise.reject(new Error("Publication authority is busy; retry."))
    const result = (async () => { await guard(); assertOpen(); return run() })()
    active = result
    void result.then(() => { active = undefined }, () => { active = undefined })
    return result
  }
  try {
    assertOpen(); const key = await identity()
    if (authorityOwners.has(key)) throw new Error("Publication authority already has a live owner.")
    filesystem.openRoot(options.stateDirectory); rootKey = key; authorityOwners.add(key)
    const exists = await lstat(path).then(() => true).catch(error => { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error })
    if (exists) {
      const bytes = await readStableRegularFile({ path, maximumSize: authorityBytes,
        accepts: stat => stat.uid === process.getuid!() && (stat.mode & 0o777) === 0o600 && stat.nlink === 1, refused: () => new Error("The source publication authority file is invalid.") })
      record = decodeAuthority(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)))
      await guard()
    } else await persist({ version: 1, ownerId: randomBytes(32).toString("hex"), credential: randomBytes(32).toString("hex"), issued: [], received: [] })
    if (options.machineId === "local" ? record.received.length !== 0 : record.issued.length !== 0 || record.received.some(value => value.grant.peerMachineId !== options.machineId)) return refused()
    assertOpen(); started.resolve()
  } catch (error) { started.reject(error); await close(); throw error }
  return {
    issue: (peerMachineId: string, contextId: string, generation: string): Promise<PublicationProvision> => serialize(async () => {
      if (options.machineId !== "local" || peerMachineId === "local") return refused()
      const binding = { ownerId: record.ownerId, peerMachineId, contextId, generation }
      const grant = decodePublicationGrant({ ...binding, grantId: publicationHash(binding), sourceRoot: "/",
        destinationScope: { kind: "contexts-root-children" }, operations: ["create", "replace"] })
      const prior = record.issued.find(value => value.grant.grantId === grant.grantId)
      if (prior) return prior
      if (record.issued.length === authorityGrants) throw new Error("Publication authority capacity exhausted.")
      const provision = decodePublicationProvision({ grant, credential: record.credential })
      await persist({ ...record, issued: [...record.issued, provision] })
      return provision
    }),
    accept: (raw: unknown, expected: { machineId: string; contextId: string; fingerprint: string }): Promise<void> => serialize(async () => {
      const provision = decodePublicationProvision(raw), { grant } = provision
      if (options.machineId === "local" || expected.machineId !== options.machineId || grant.peerMachineId !== options.machineId ||
          grant.contextId !== expected.contextId || grant.generation !== expected.fingerprint) return refused()
      const prior = record.received.find(value => value.grant.contextId === grant.contextId && value.grant.generation === grant.generation)
      if (prior) { if (publicationHash(prior) !== publicationHash(provision)) return refused(); return }
      if (record.received.some(value => value.grant.contextId === grant.contextId && value.grant.ownerId !== grant.ownerId)) return refused()
      if (record.received.length === authorityGrants) throw new Error("Publication authority capacity exhausted.")
      await persist({ ...record, received: [...record.received, provision] })
    }),
    received: (contextId: string, generation: string): PublicationProvision => {
      assertOpen()
      return record.received.find(value => value.grant.contextId === contextId && value.grant.generation === generation) ?? refused()
    },
    verify: (peerMachineId: string, raw: unknown): PublicationRequest => {
      assertOpen(); const request = decodePublicationRequest(raw)
      if (options.machineId !== "local" || request.grant.peerMachineId !== peerMachineId) return refused()
      const provision = record.issued.find(value => value.grant.grantId === request.grant.grantId)
      if (!provision || publicationHash(provision.grant) !== publicationHash(request.grant)) return refused()
      return request
    },
    authorizeOwner: async (credential: unknown): Promise<{ ownerId: string; peerMachineId: string }> => {
      assertOpen(); await guard(); assertOpen()
      const supplied = Buffer.from(publicationDigest(credential), "hex")
      const provision = record.received.find(value => timingSafeEqual(Buffer.from(value.credential, "hex"), supplied))
      if (!provision) return refused()
      return { ownerId: provision.grant.ownerId, peerMachineId: provision.grant.peerMachineId }
    },
    owner: () => { assertOpen(); if (options.machineId !== "local") return refused(); return Object.freeze({ ownerId: record.ownerId, credential: record.credential }) },
    close,
  }
}

export const openSourcePublicationOrigin = async (options: { runtime: DaemonRuntime; stateDirectory: string; machineId: string; authority: Awaited<ReturnType<typeof openSourcePublicationAuthority>> }) => {
  if (options.machineId === "local") return refused()
  const filesystem = openContextSourceFilesystem()
  const credentials = new WeakMap<object, { grant: PublicationProvision["grant"]; lease: Pick<MutationLease, "assertLive"> }>()
  let stopped = false
  options.runtime.own(() => { stopped = true; filesystem.close() })
  const custody = await openContextSourcePublications({ runtime: options.runtime, directory: join(options.stateDirectory, "source-publications"),
    authorizeOrigin: async credential => {
      const origin = credential && typeof credential === "object" ? credentials.get(credential) : undefined
      return origin ?? refused()
    },
    authorizeOwner: options.authority.authorizeOwner,
    capture: async (_grant, input) => {
      const directory = filesystem.openRoot(input.source.directory)
      try {
        const identity = filesystem.identity(directory), captured = captureContextSource(filesystem, directory, input.source.expectedManifest)
        const standing = filesystem.openRoot(input.source.directory)
        try { if (publicationHash(filesystem.identity(standing)) !== publicationHash(identity)) return refused() }
        finally { standing.close() }
        return captured
      } finally { directory.close() }
    },
  })
  return {
    load: async (contextId: string, generation: string, raw: unknown, lease: Pick<MutationLease, "assertLive">): Promise<ContextLoadReceipt> => {
      if (stopped) throw new ContextLoadPendingError("Source publication is shutting down; retry the same request ID.")
      lease.assertLive()
      const provision = options.authority.received(contextId, generation)
      const input = decodeTendToolInput("contexts.load", raw)
      const credential = {}; credentials.set(credential, { grant: provision.grant, lease })
      try {
        const request = await custody.admit(credential, input)
        const answer = await custody.read(provision.credential, request.key)
        if (!answer.settlement) throw new ContextLoadPendingError(`Context load ${request.input.requestId} is pending on its configuration owner. Retry the same request ID.`)
        const result = answer.settlement.outcome
        if (result.status === "rejected") throw new Error(`Context load ${request.input.requestId} was refused: ${result.message}`)
        return result.receipt
      } catch (error) {
        if (error instanceof SourcePublicationPendingError) throw new ContextLoadPendingError(error.message)
        throw error
      } finally { credentials.delete(credential) }
    },
    dispatch: async (method: "list" | "read" | "settle", credential: unknown, raw: unknown): Promise<unknown> => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return refused()
      const input = raw as Record<string, unknown>, keys = method === "list" ? [] : method === "read" ? ["key"] : ["key", "settlement"]
      if (Object.keys(input).length !== keys.length || keys.some(key => !Object.hasOwn(input, key))) return refused()
      if (method === "list") return custody.list(credential)
      const key = publicationDigest(input.key)
      return method === "read" ? custody.read(credential, key) : custody.settle(credential, key, input.settlement)
    },
  }
}
