import { lstat } from "node:fs/promises"
import { join } from "node:path"
import { randomBytes, timingSafeEqual } from "node:crypto"
import { Effect, Either, Queue } from "effect"
import { decodeTendToolInput, type CarriedLoadReceipt, type StationChangeAuthor, type StationLoadInput, type StationLoadReceipt } from "../../../../packages/tend/src/index"
import type { MutationLease } from "../sessions/tend-handle"
import { StationLoadPendingError, StationLoadRefusedError } from "../stations/station-load"
import { stationChangeAuthorOf, stampStationChange } from "../stations/station-change-log"
import { captureCarriedSource, captureStationSource, type CapturedCarriedSource } from "../stations/station-source-snapshot"
import { openStationSourcePublications, SourcePublicationPendingError } from "../stations/station-source-publications"
import type { DaemonRuntime } from "../runtime/daemon-runtime"
import { foreignPromise } from "../runtime/foreign-work"
import type { DaemonChannelClient } from "../transport/daemon-channel-client"
import type { CapturedStationSource } from "../stations/station-source-snapshot"
import { openStationSourceFilesystem } from "../stations/station-source-filesystem"
import { readStableRegularFile } from "../state/stable-regular-file"
import { writeOwnerFile } from "../state/owner-file"
import { decodePublicationOwnerRegistrationAck, decodePublicationSettlement, isCarriedPublication, publicationAuthorityProofReply, publicationDigest, publicationHash, publicationLimits, validatePublicationCapture,
  type PublicationProvision } from "./remote-source-publication-protocol"
import { decodePublicationAuthorityProofReply } from "./remote-source-publication-protocol"
import { reporterOf, type Report } from "../runtime/report"
import { messageOf } from "../../../../packages/protocol/src/errors"
import { backoffFrom, cappedExponential, loopFailureBackoff } from "../runtime/backoff-schedules"
import { openSourcePublicationAuthority, refused } from "./remote-source-publication-authority"
export { openSourcePublicationAuthority } from "./remote-source-publication-authority"

const withinSettlementBytes = (outcome: import("./remote-source-publication-protocol").PublicationOutcome): import("./remote-source-publication-protocol").PublicationOutcome => {
  if (outcome.status !== "completed" || outcome.receipt.change === undefined || Buffer.byteLength(JSON.stringify(outcome)) <= publicationLimits.settlementBytes - 1024) return outcome
  const { change: _change, ...receipt } = outcome.receipt
  return { status: "completed", receipt }
}

const REFERENCE_RECHECK_PASSES = 20

export const createSourcePublicationRelay = (options: {
  runtime: DaemonRuntime
  authority: Awaited<ReturnType<typeof openSourcePublicationAuthority>>
  machines: { machineIds(): string[]; clientForMachine(machineId: string): DaemonChannelClient | undefined; linkGeneration(machineId: string): number | undefined
    connectForMachine?(machineId: string): Promise<DaemonChannelClient | undefined>
    publicationAuthorityReferenceDigest?(machineId: string): string
    withPublicationAuthorityGate?<T>(machineId: string, run: (references: readonly { stationId: string; generation: string }[]) => Promise<T>): Promise<T> }
  loads: { loadPublication(peerMachineId: string, request: unknown, capture?: CapturedStationSource | CapturedCarriedSource): Promise<StationLoadReceipt | CarriedLoadReceipt>;
    withPublicationAuthorityGate?<T>(run: (grantIds: readonly string[]) => Promise<T>): Promise<T>
    publicationAuthorityReferenceDigest?(): string }
  pollIntervalMs?: number
  idleIntervalMs?: number
  wait?: (milliseconds: number, signal: AbortSignal) => Promise<void>
  report?: (message: string, error: unknown) => void
}) => {
  const abort = new AbortController(), scope = options.runtime.scope("services").child(() => abort.abort())
  const interval = options.pollIntervalMs ?? 1000, idleInterval = options.idleIntervalMs ?? 15_000
  const report = reporterOf(options.report)
  if (!Number.isSafeInteger(interval) || interval < 0 || !Number.isSafeInteger(idleInterval) || idleInterval < interval) throw new Error("The publication relay interval is invalid.")
  let active: Promise<void> | undefined, started = false, failure: unknown, busy = false
  const backoff = loopFailureBackoff(interval), quiet = backoffFrom(cappedExponential(interval * 2, 2, idleInterval))
  const pauseCuts = options.runtime.runSync(Queue.sliding<true>(1))
  let spokenFailure: string | undefined, failedPasses = 0, inPause = false
  const reconciliationTriggers = new Map<string, string>()
  const links = new Map<string, { client: DaemonChannelClient; key: string }>()
  const referenceChecks = new Map<string, { key: string; settled: boolean; passes: number }>()
  const listings = new Map<string, string>()
  const forget = (peerMachineId: string) => {
    reconciliationTriggers.delete(peerMachineId); links.delete(peerMachineId); referenceChecks.delete(peerMachineId); listings.delete(peerMachineId)
  }
  scope.own(async () => { await active?.catch(() => {}) })
  const pollOnce = (): Promise<void> => {
    if (!scope.accepting) return Promise.reject(new StationLoadPendingError("Publication relay is shutting down."))
    if (active) return active
    busy = false
    const run = (async () => {
      const owner = options.authority.owner(), errors: unknown[] = [], named = new Set(options.machines.machineIds())
      for (const peerMachineId of new Set([...named, ...options.authority.peerMachineIds()])) {
        if (!scope.accepting) break
        try {
          const client = options.machines.clientForMachine(peerMachineId) ?? (named.has(peerMachineId) ? await options.machines.connectForMachine?.(peerMachineId) : undefined)
          if (!client) continue
          const rpc = (method: string, input: Record<string, unknown>, maximumResponseBytes = 128 * 1024) => client.rpc(`source-publications.${method}`, input,
            { signal: abort.signal, publicationCredential: owner.credential, maximumResponseBytes })
          const linkKey = publicationHash({ link: options.machines.linkGeneration(peerMachineId) ?? null, ownerId: owner.ownerId, credential: owner.credential })
          const link = links.get(peerMachineId)
          if (link?.client !== client || link.key !== linkKey) {
            forget(peerMachineId)
            if (client.registerPublicationOwner === undefined) return refused(`the channel to ${peerMachineId} cannot register a publication owner`)
            const registered = decodePublicationOwnerRegistrationAck(await client.registerPublicationOwner({ version: 1, ownerId: owner.ownerId, machineId: peerMachineId, credential: owner.credential }, { signal: abort.signal }))
            if (registered.ownerId !== owner.ownerId || registered.machineId !== peerMachineId) return refused(`${peerMachineId} acknowledged another owner or machine`)
            links.set(peerMachineId, { client, key: linkKey })
            busy = true
          }
          const check = referenceChecks.get(peerMachineId)
          if (check) check.passes += 1
          const reconcile = async () => {
            if (!options.machines.withPublicationAuthorityGate || !options.loads.withPublicationAuthorityGate) return refused("the authority gate is not wired on both sides")
            if (!options.authority.peerMachineIds().includes(peerMachineId) && options.authority.pending()?.machineId !== peerMachineId) return
            if (!options.machines.publicationAuthorityReferenceDigest || !options.loads.publicationAuthorityReferenceDigest) return refused("the reference digests are not wired on both sides")
            const machineReferences = options.machines.publicationAuthorityReferenceDigest(peerMachineId)
            const loadReferences = options.loads.publicationAuthorityReferenceDigest()
            const localKey = publicationHash({ authority: options.authority.reconciliationTrigger(peerMachineId), machineReferences, loadReferences, listing: listings.get(peerMachineId) ?? null })
            const checked = referenceChecks.get(peerMachineId)
            if (options.authority.pending() === undefined && checked?.settled && checked.key === localKey && checked.passes < REFERENCE_RECHECK_PASSES) return
            const remoteReferences = await rpc("references", {})
            if (!remoteReferences || typeof remoteReferences !== "object" || Array.isArray(remoteReferences) ||
                Object.keys(remoteReferences).sort().join(",") !== "digest,version" || (remoteReferences as { version?: unknown }).version !== 1) return refused(`the references reply from ${peerMachineId} has an unexpected shape`)
            const remoteReferenceDigest = publicationDigest((remoteReferences as { digest?: unknown }).digest)
            const readOnlyTrigger = publicationHash({ authority: options.authority.reconciliationTrigger(peerMachineId),
              machineReferences, loadReferences, remoteReferences: remoteReferenceDigest })
            if (options.authority.pending() === undefined && reconciliationTriggers.get(peerMachineId) === readOnlyTrigger) {
              referenceChecks.set(peerMachineId, { key: localKey, settled: true, passes: 0 })
              return
            }
            await options.loads.withPublicationAuthorityGate(loadGrantIds => options.machines.withPublicationAuthorityGate!(peerMachineId, async references => {
              const protectedGrantIds = [...new Set([...options.authority.issuedGrantIdsFor(peerMachineId, loadGrantIds), ...options.authority.issuedGrantIds(peerMachineId, references)])]
              const pending = options.authority.pending()
              if (pending && pending.machineId !== peerMachineId) throw new Error(`Publication recovery is pending for ${pending.machineId}.`)
              const request = pending ? (({ machineId: _machineId, ...prepared }) => prepared)(pending) : await options.authority.prepare(peerMachineId, protectedGrantIds)
              const proof = decodePublicationAuthorityProofReply(await rpc("reconcile-authority", request, 128 * 1024), request)
              await options.authority.commit(proof)
              reconciliationTriggers.set(peerMachineId, publicationHash({ authority: options.authority.reconciliationTrigger(peerMachineId),
                machineReferences, loadReferences, remoteReferences: remoteReferenceDigest }))
            }))
            referenceChecks.set(peerMachineId, { key: localKey, settled: false, passes: 0 })
            busy = true
          }
          await reconcile()
          const list = await rpc("list", {})
          if (!Array.isArray(list) || list.length > publicationLimits.records) return refused(`the publication list from ${peerMachineId} is not a bounded array`)
          listings.set(peerMachineId, publicationHash(list))
          const seen = new Set<string>()
          for (const item of list) {
            if (!scope.accepting) break
            if (!item || typeof item !== "object" || Array.isArray(item) ||
                Object.keys(item).sort().join(",") !== "inputDigest,key,requestId,sourceDigest,status") return refused(`a publication listing from ${peerMachineId} has an unexpected shape`)
            const key = publicationDigest(item.key)
            publicationDigest(item.inputDigest); publicationDigest(item.sourceDigest)
            if (seen.has(key) || (item.status !== "pending" && item.status !== "settled")) return refused(`a publication listing from ${peerMachineId} repeats a key or names an unknown status`)
            seen.add(key)
            if (item.status === "settled") continue
            const raw = await rpc("read", { key }, publicationLimits.requestBytes)
            if (!raw || typeof raw !== "object" || Array.isArray(raw)) return refused(`the publication read from ${peerMachineId} is not an object`)
            const payload = raw as Record<string, unknown>, request = options.authority.verify(peerMachineId, payload.request)
            if (request.key !== key || request.inputDigest !== item.inputDigest || request.sourceDigest !== item.sourceDigest || request.input.requestId !== item.requestId) return refused(`the publication read from ${peerMachineId} disagrees with its listing`)
            if (payload.settlement !== undefined) { decodePublicationSettlement(payload.settlement, request); continue }
            if (Object.keys(payload).sort().join(",") !== "capture,request") return refused(`the publication read from ${peerMachineId} has an unexpected shape`)
            const capture = validatePublicationCapture(request, payload.capture)
            if (!scope.accepting) break
            let outcome: import("./remote-source-publication-protocol").PublicationOutcome
            try { outcome = { status: "completed", receipt: await options.loads.loadPublication(peerMachineId, request, capture) } }
            catch (error) {
              if (error instanceof StationLoadPendingError) { errors.push(error); continue }
              if (!(error instanceof StationLoadRefusedError)) throw error
              outcome = { status: "rejected", code: error.code, message: error.message.slice(0, 4096) }
            }
            const settlement = decodePublicationSettlement({ version: 1, key, inputDigest: request.inputDigest, outcome: withinSettlementBytes(outcome) }, request)
            if (!scope.accepting) break
            const answer = decodePublicationSettlement(await rpc("settle", { key, settlement }), request)
            if (publicationHash(answer) !== publicationHash(settlement)) return refused(`${peerMachineId} settled a different outcome than the one sent`)
            busy = true
          }
          if (list.some(item => item && typeof item === "object" && (item as { status?: unknown }).status === "pending")) {
            reconciliationTriggers.delete(peerMachineId); referenceChecks.delete(peerMachineId)
            busy = true
          }
          await reconcile()
        } catch (error) {
          forget(peerMachineId)
          errors.push(error)
        }
      }
      if (errors.length === 1) throw errors[0]
      if (errors.length) throw new AggregateError(errors, "Source publication relay has pending peers.")
    })()
    active = run
    void run.then(() => { active = undefined; failure = undefined }, error => { active = undefined; failure = error })
    return run
  }
  const pause = (delayMs: number) => options.wait === undefined
    ? Effect.sleep(delayMs)
    : foreignPromise(signal => options.wait!(delayMs, signal).catch(error => { if (!signal.aborted) throw error }), "settled")
  const speakFailureWhenItsReasonChanges = (error: unknown) => {
    const message = messageOf(error)
    if (message === spokenFailure) return
    spokenFailure = message
    report("[tend] a source publication relay pass failed:", error)
  }
  const recovered = () => {
    if (failedPasses === 0) return
    report(`[tend] the source publication relay recovered after ${failedPasses} failed pass(es).`, undefined)
    failedPasses = 0; spokenFailure = undefined
  }
  return {
    pollOnce,
    start: () => {
      if (started || interval === 0) return
      if (!scope.accepting) throw new StationLoadPendingError("Publication relay is shutting down.")
      started = true
      scope.runFork(Effect.gen(function*() {
        while (scope.accepting) {
          const passed = yield* Effect.either(foreignPromise(() => pollOnce(), "settled"))
          if (!scope.accepting) return
          let delayMs = interval
          if (Either.isLeft(passed)) {
            failure = passed.left
            failedPasses += 1
            speakFailureWhenItsReasonChanges(passed.left)
            quiet.reset()
            delayMs = backoff.next()
          } else {
            backoff.reset()
            recovered()
            if (busy) quiet.reset()
            else delayMs = quiet.next()
          }
          inPause = true
          yield* Effect.raceFirst(pause(delayMs), Queue.take(pauseCuts)).pipe(
            Effect.ensuring(Effect.sync(() => { inPause = false })),
          )
        }
      }).pipe(Effect.ensuring(Queue.shutdown(pauseCuts))))
    },
    rearm: () => {
      if (!scope.accepting) return
      backoff.reset(); quiet.reset()
      if (inPause) Queue.unsafeOffer(pauseCuts, true)
    },
    stop: () => scope.close(),
    failure: () => failure,
  }
}


export type PublishedGenerationResolver = (stationId: string) => Promise<string | undefined>
type PublicationDispatchMethod = "list" | "read" | "settle" | "references" | "reconcile-authority"
type PublicationCustodyMethod = Exclude<PublicationDispatchMethod, "references" | "reconcile-authority">
const custodyInputKeys: Record<PublicationCustodyMethod, readonly string[]> = { list: [], read: ["key"], settle: ["key", "settlement"] }

export const openSourcePublicationOrigin = async (options: { runtime: DaemonRuntime; stateDirectory: string; machineId: string; authority: Awaited<ReturnType<typeof openSourcePublicationAuthority>>
  report?: Report }) => {
  if (options.machineId === "local") return refused("the configuration owner is no publication origin")
  const filesystem = openStationSourceFilesystem()
  const report = reporterOf(options.report)
  const credentials = new WeakMap<object, { grant: PublicationProvision["grant"]; lease: Pick<MutationLease, "assertLive"> }>()
  let authorityGate: undefined | (<T>(run: (references: readonly { stationId: string; generation: string }[]) => Promise<T>) => Promise<T>)
  let publishedGeneration: PublishedGenerationResolver | undefined
  let spokenDispatchFailure: string | undefined
  let stopped = false
  options.runtime.own(() => { stopped = true; filesystem.close() })
  const custody = await openStationSourcePublications({ runtime: options.runtime, directory: join(options.stateDirectory, "source-publications"),
    authorizeOrigin: async credential => {
      const origin = credential && typeof credential === "object" ? credentials.get(credential) : undefined
      return origin ?? refused("the origin credential is not one this daemon issued")
    },
    authorizeOwner: options.authority.authorizeOwner,
    capture: async (_grant, input) => {
      const directory = filesystem.openRoot(input.source.directory)
      try {
        const identity = filesystem.identity(directory)
        const captured = isCarriedPublication(input) ? captureCarriedSource(filesystem, directory, input.source.expectedManifest) : captureStationSource(filesystem, directory, input.source.expectedManifest)
        const standing = filesystem.openRoot(input.source.directory)
        try { if (publicationHash(filesystem.identity(standing)) !== publicationHash(identity)) return refused("the source directory changed identity during capture") }
        finally { standing.close() }
        return captured
      } finally { directory.close() }
    },
  })
  const admittedGeneration = async (stationId: string): Promise<string> => {
    if (publishedGeneration === undefined) return refused(`no published generation resolver is wired for ${stationId}`)
    const generation = await publishedGeneration(stationId)
    if (generation === undefined) return refused(`no published generation for ${stationId}`)
    return generation
  }
  const load = async (stationId: string, raw: unknown, lease: Pick<MutationLease, "assertLive">, actor?: StationChangeAuthor): Promise<StationLoadReceipt | CarriedLoadReceipt> => {
    if (stopped) throw new StationLoadPendingError("Source publication is shutting down; retry the same request ID.")
    lease.assertLive()
    const generation = await admittedGeneration(stationId)
    const provision = options.authority.received(stationId, generation)
    const decoded = decodeTendToolInput("stations.load", raw) as StationLoadInput
    const input = decoded.change === undefined ? decoded : { ...decoded, change: stampStationChange(decoded.change, stationChangeAuthorOf(stationId, actor)) }
    const credential = {}; credentials.set(credential, { grant: provision.grant, lease })
    try {
      const request = await custody.admit(credential, input)
      const answer = await custody.read(provision.credential, request.key)
      if (!answer.settlement) throw new StationLoadPendingError(`Station load ${request.input.requestId} is pending on its configuration owner. Retry the same request ID.`)
      const result = answer.settlement.outcome
      if (result.status === "rejected") throw new Error(`Station load ${request.input.requestId} was refused: ${result.message}`)
      return result.receipt
    } catch (error) {
      if (error instanceof SourcePublicationPendingError) throw new StationLoadPendingError(error.message)
      throw error
    } finally { credentials.delete(credential) }
  }
  const dispatch = async (method: PublicationDispatchMethod, credential: unknown, raw: unknown): Promise<unknown> => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return refused(`the ${method} input is not an object`)
    if (method === "references" || method === "reconcile-authority") {
      if (!authorityGate || (method === "reconcile-authority" && Object.keys(raw as object).length === 0)) return refused("the authority gate is not wired, or the reconciliation is empty")
      if (method === "references" && Object.keys(raw as object).length !== 0) return refused("a references call carries input")
      return custody.withPublicationAuthorityGate(credential, (authenticated, custodyReferences) => authorityGate!(async hostingReferences => {
        const hostingGrantIds = options.authority.receivedGrantIdsForReferences(authenticated, credential, hostingReferences)
        const custodyGrantIds = options.authority.receivedGrantIdsFor(authenticated, credential, custodyReferences)
        const grantIds = [...new Set([...custodyGrantIds, ...hostingGrantIds])]
        if (method === "references") return { version: 1, digest: publicationHash(grantIds.sort()) }
        const proof = await options.authority.prove(raw, grantIds, authenticated, credential)
        return publicationAuthorityProofReply(proof)
      }))
    }
    const input = raw as Record<string, unknown>, keys = custodyInputKeys[method]
    if (Object.keys(input).length !== keys.length || keys.some(key => !Object.hasOwn(input, key))) return refused(`the ${method} input has an unexpected shape`)
    if (method === "list") return custody.list(credential)
    const key = publicationDigest(input.key)
    return method === "read" ? custody.read(credential, key) : custody.settle(credential, key, input.settlement)
  }
  const speakDispatchFailureWhenItsReasonChanges = (method: string, error: unknown) => {
    const message = messageOf(error)
    if (message === spokenDispatchFailure) return
    spokenDispatchFailure = message
    report(`[tend] a source-publications.${method} request from the configuration owner failed:`, error)
  }
  return {
    load: (stationId: string, raw: unknown, lease: Pick<MutationLease, "assertLive">, actor?: StationChangeAuthor): Promise<StationLoadReceipt | CarriedLoadReceipt> =>
      load(stationId, raw, lease, actor).catch((error: unknown) => {
        if (!(error instanceof StationLoadPendingError)) report(`[tend] a station load from the hosted station "${stationId}" was refused:`, error)
        throw error
      }),
    wireAuthorityGate: (gate: typeof authorityGate) => {
      if (authorityGate || !gate) throw new Error("Publication authority reconciliation was already wired or is unavailable.")
      authorityGate = gate
    },
    wirePublishedGeneration: (resolve: PublishedGenerationResolver) => {
      if (publishedGeneration) throw new Error("The published generation resolver was already wired.")
      publishedGeneration = resolve
    },
    dispatch: (method: PublicationDispatchMethod, credential: unknown, raw: unknown): Promise<unknown> =>
      dispatch(method, credential, raw).then(answer => { spokenDispatchFailure = undefined; return answer },
        (error: unknown) => { speakDispatchFailureWhenItsReasonChanges(method, error); throw error }),
  }
}
