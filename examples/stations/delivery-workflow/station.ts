import type { KitTimers } from "tend/kit"
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import { basename, dirname, join } from "node:path"
import { defineStation, modelValueOf, type AgentModel, type MachineDeclaration, type Tend, type ActionProps, type StationProps } from "tend"
import { deliveryControl, deliveryFiles, deliveryState, type DeliveryFiles } from "./state"
import { sourceFingerprint } from "./source"
import type { ChildClaim, DeliveryDraw, SetupPolicy } from "./types"

export type DeliveryOptions = {
  clock: KitTimers
  id: string
  machine: MachineDeclaration
  /** Private and unique to this station, outside the loaded source tree. */
  stateDirectory: string
  /** Explicit destination policy. Arrival records pending setup; setup applies it on request. */
  setup?: SetupPolicy
  childModel?: AgentModel
  creation?: {
    templateDirectory: string
    sourceDirectory: string
    stationsRoot: string
    destinationName: string
    stationId: string
  }
}
const exists = async (path: string) => {
  try { await stat(path); return true }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error }
}
const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error)

/** The request a station opens to the one a session moved to: the session's resources, handed over with it, since the destination is now its lifecycle owner (ADR 2026-10-01, one owner per clone). */
export const HANDED_RESOURCES = "delivery-resources"
type HandedResources = { sessionId: string; files: Record<string, string> }
const isHandedResources = (value: unknown): value is HandedResources => {
  if (typeof value !== "object" || value === null) return false
  const record = value as Record<string, unknown>
  if (typeof record.sessionId !== "string" || record.sessionId === "" || basename(record.sessionId) !== record.sessionId) return false
  if (typeof record.files !== "object" || record.files === null) return false
  return Object.entries(record.files).every(([name, text]) => name !== "" && basename(name) === name && typeof text === "string")
}

/** Copy and own this source. Tend knows nothing about its delivery policy. */
export const deliveryStation = (options: DeliveryOptions, files: DeliveryFiles = deliveryFiles) => {
  const store = deliveryState(join(options.stateDirectory, "delivery.json"), files)
  const control = deliveryControl(join(options.stateDirectory, "control.json"), options.clock, files)
  const resources = join(options.stateDirectory, "resources")
  /** Destination setup policy takes precedence over the plain child model. */
  const childModel = options.setup?.model ?? options.childModel
  /** The canonical created source under the stations root, when this copy creates one. */
  const destinationDirectory = options.creation ? join(options.creation.stationsRoot, options.creation.destinationName) : null
  const acceptIdentity = async (tend: Tend, claim: ChildClaim, id: string, permit: number, save: () => Promise<void>) => {
    claim.sessionId = id
    const failures: unknown[] = []
    try { await save() } catch (error) { failures.push(error) }
    try { await control.ensure(permit) } catch (error) { failures.push(error) }
    if (failures.length === 0) return
    let abort = "Abort requested"
    try { await tend.sessions.abort(id) }
    catch (error) { failures.push(error); abort = "Abort refused" }
    throw new AggregateError(failures, `${abort} for accepted session ${id}: ${failures.map(messageOf).join("; ")}`)
  }
  /** After a move, the session's resources go to the station it now stands in; this copy keeps none of them once the destination has them. */
  const handOver = async (tend: Tend, sessionId: string, to: string): Promise<void> => {
    const directory = join(resources, sessionId)
    if (!await exists(directory)) return
    const names = await readdir(directory)
    const files = Object.fromEntries(await Promise.all(names.map(async (name) => [name, await readFile(join(directory, name), "utf8")] as const)))
    await tend.requests.open({ to, kind: HANDED_RESOURCES, input: { sessionId, files } })
  }
  /** One pass: resources handed to this station are written into its own, and the handovers this station asked are spent — its copy removed once the destination took them. */
  const settleHandovers = async (tend: Tend, ctx: StationProps): Promise<void> => {
    for (const request of ctx.requests.filter((candidate) => candidate.kind === HANDED_RESOURCES && candidate.outcome.state === "pending")) {
      if (!isHandedResources(request.input)) {
        await tend.requests.settle({ id: request.id, refusal: "A resource handover names one session and its files by name." })
      } else {
        const handed = request.input
        await store.exclusive(async () => {
          await mkdir(join(resources, handed.sessionId), { recursive: true })
          for (const [name, text] of Object.entries(handed.files)) await writeFile(join(resources, handed.sessionId, name), text)
        })
        await tend.requests.settle({ id: request.id, result: { sessionId: handed.sessionId } })
      }
    }
    for (const asked of ctx.asked.filter((candidate) => candidate.kind === HANDED_RESOURCES && candidate.outcome.state !== "pending")) {
      if (asked.outcome.state === "settled" && isHandedResources(asked.input)) {
        const handed = asked.input
        await store.exclusive(async () => { await rm(join(resources, handed.sessionId), { recursive: true, force: true }) })
      }
      await tend.requests.forget({ id: asked.id })
    }
  }
  const inspect = async (ctx: StationProps): Promise<DeliveryDraw> => {
    const state = await store.observe()
    const admission = await control.read()
    const source = destinationDirectory === null ? null : { directory: destinationDirectory, retained: await exists(destinationDirectory) }
    return { ...(options.setup ? { arrivals: state.arrivals ?? [], setups: state.setups ?? [] } : {}), stationId: ctx.id, sessions: ctx.sessions, children: state.children, admission, activationReceipt: state.ready ?? null, source }
  }
  return defineStation<DeliveryDraw>({
    id: options.id, title: options.id, machine: options.machine,
    loop: { every: "2s", run: async (tend, ctx) => { await settleHandovers(tend, ctx); await tend.draw(await inspect(ctx)) } },
    ...(options.setup ? { arrival: {
      async run(_tend: Tend, session: {id:string}) {
        await store.exclusive(async (state, save) => {
          state.arrivals ??= []
          if (!state.arrivals.some(arrival => arrival.sessionId === session.id)) {
            state.arrivals.push({sessionId:session.id})
            await save()
          }
        })
      },
    } } : {}),
    sessionLifecycle: {
      async remove(_tend, event) {
        await store.exclusive(async () => {
          await rm(join(resources, event.session.id), { recursive: true, force: true })
        })
      },
    },
    actions: {
      inspect: { description: "Inspect observed sessions, readiness and authored child claims.", input: {}, run: (_tend, _input, ctx) => inspect(ctx) },
      ...(options.setup ? { setup: {
        description: "Apply destination model and return its instructions for this existing session; retry with the same request ID.",
        input: { id: "string" as const, requestId: "string" as const },
        async run(tend: Tend, input: {id:string;requestId:string}, ctx: ActionProps) {
          if (ctx.caller.kind === "agent" && ctx.caller.sessionId !== input.id) throw new Error("A worker may set up only its own session.")
          const permit = await control.admit()
          return store.exclusive(async (state, save) => {
            await tend.sessions.transcript({id:input.id})
            await control.ensure(permit)
            state.setups ??= []
            let request = state.setups.find(request => request.requestId === input.requestId)
            if (request && request.sessionId !== input.id) throw new Error("This setup request belongs to another session.")
            if (request?.status === "configured") return request
            if (!request) {
              request = { requestId:input.requestId, sessionId:input.id, policy:structuredClone(options.setup!), status:"requested", acceptance:"unknown" }
              state.setups.push(request)
            }
            request.status = "requested"
            request.acceptance = "unknown"
            delete request.error
            await save()
            try {
              await tend.sessions.transcript({id:input.id})
              await control.dispatch(permit, () => tend.sessions.configure({id:input.id,setting:"model",value:modelValueOf(request!.policy.model)}))
            } catch (error) {
              request.status = "failed"
              request.error = messageOf(error)
              await save()
              throw error
            }
            request.status = "configured"
            request.acceptance = "accepted"
            try { await save() }
            catch (error) { throw new Error(`Configuration accepted for session ${input.id}, but its setup receipt could not be saved: ${messageOf(error)}`) }
            await control.ensure(permit)
            return request
          })
        },
      } } : {}),
      pause: {
        title: "Pause", description: "Close this station's admission and request abort for its observed conversations.", access: "user", input: {},
        async run(tend, _input, ctx) {
          const admission = await control.pause()
          const abortSession = async (id: string) => {
            let abort: { accepted: true } | { accepted: false; error: string }
            try { await control.dispatchPause(admission.generation, () => tend.sessions.abort(id)); abort = { accepted: true } }
            catch (error) { abort = { accepted: false, error: messageOf(error) } }
            try {
              const observed = await tend.sessions.transcript({ id })
              return { id, abort, observed: { status: observed.status, held: observed.held, epoch: observed.epoch, revision: observed.revision } }
            } catch (error) {
              return { id, abort, observationError: messageOf(error) }
            }
          }
          const targets = new Map<string, ReturnType<typeof abortSession>>()
          const target = (id: string) => { if (!targets.has(id)) targets.set(id, abortSession(id)) }
          for (const session of ctx.sessions) if (session.conversation) target(session.id)
          let claimObservationError: string | undefined
          try {
            const claimed = await store.observe()
            for (const claim of claimed.children) if (claim.sessionId) target(claim.sessionId)
          } catch (error) { claimObservationError = messageOf(error) }
          const sessions = await Promise.all(targets.values())
          return { admission: await control.read(), requestedGeneration: admission.generation, scope: "observed-station-and-child-claims", sessions,
            ...(claimObservationError === undefined ? {} : { claimObservationError }) }
        },
      },
      resume: {
        title: "Resume admission", description: "Allow fresh actions; this does not restart or prompt any conversation.", access: "user", input: {},
        run: async () => ({ admission: await control.resume() }),
      },
      spawn: {
        description: "Start one distinct child for a stable chunk key and brief, or recover its existing identity.",
        input: { key: "string", brief: "string" },
        async run(tend, input: { key: string; brief: string }, ctx) {
          const permit = await control.admit()
          return store.exclusive(async (state, save) => {
            await control.ensure(permit)
            const originSessionId = ctx.caller.kind === "agent" ? ctx.caller.sessionId : null
            let claim = state.children.find(child => child.key === input.key)
            if (claim && (claim.brief !== input.brief || claim.originSessionId !== originSessionId)) throw new Error("This chunk key already belongs to a different brief or caller.")
            if (claim?.sessionId && claim.status === "spawned") return { id: claim.sessionId }
            if (claim && !claim.sessionId) {
              const matches = ctx.sessions.filter(session => session.displayName === claim!.displayName)
              if (matches.length !== 1) throw new Error("The accepted spawn is incomplete. Inspect and reconcile it before creating another worker.")
              await acceptIdentity(tend, claim, matches[0]!.id, permit, save)
            } else if (!claim) {
              claim = { ...input, originSessionId, displayName: `Chunk ${input.key} (${crypto.randomUUID()})`, status: "pending" }
              state.children.push(claim)
              await save()
              const displayName = claim.displayName
              let dispatched = false
              let spawned: { id: string }
              try {
                spawned = await control.dispatch(permit, () => {
                  dispatched = true
                  return tend.sessions.spawn({ displayName,
                    conversation: { prompt: options.setup ? `${options.setup.instructions}\n\n${input.brief}` : input.brief, ...(childModel ? { model: childModel } : {}) },
                    ...(originSessionId ? { parent: originSessionId } : {}) })
                })
              } catch (error) {
                if (!dispatched) {
                  state.children.splice(state.children.indexOf(claim), 1)
                  await save()
                }
                throw error
              }
              await acceptIdentity(tend, claim, spawned.id, permit, save)
            }
            await control.ensure(permit)
            const id = claim.sessionId
            if (!id) throw new Error("The child has no accepted identity. Inspect before retrying.")
            await mkdir(join(resources, id), { recursive: true })
            await writeFile(join(resources, id, "brief.txt"), claim.brief)
            claim.status = "spawned"
            await save()
            return { id }
          })
        },
      },
      report: {
        description: "Record the authenticated child's result for inspection; reporting does not accept completion.",
        input: { key: "string", result: "string" },
        async run(_tend, input: { key: string; result: string }, ctx) {
          return store.exclusive(async (state, save) => {
            const claim = state.children.find(child => child.key === input.key)
            if (ctx.caller.kind !== "agent" || !claim?.sessionId || claim.sessionId !== ctx.caller.sessionId) {
              throw new Error("Only this chunk's accepted worker may report its result.")
            }
            claim.result = input.result
            await save()
            return { key: claim.key, result: claim.result }
          })
        },
      },
      move: {
        description: "Continue this same worker in an already-active destination named by id, or in the destination this station created.",
        input: { id: { type: "string" as const, optional: true, description: "An active destination station id; absent uses this station's creation receipt, when it has one." } },
        async run(tend, input: { id?: string }, ctx) {
          if (ctx.caller.kind !== "agent") throw new Error("This action moves the authenticated worker; invoke it from that worker.")
          const permit = await control.admit()
          /* Every copy offers move: a named destination needs no creation policy or authored
             record, because the move verb judges it against the daemon's live hosting facts and
             refuses before changing location or custody. Only the id-less form needs a receipt. */
          const stationId = input.id ?? (options.creation ? (await store.read()).ready?.stationId : undefined)
          if (!stationId) throw new Error(options.creation
            ? "Create and activate the destination before moving, or name an active destination station id."
            : "This station creates no destination; name an active destination station id.")
          const id = ctx.caller.sessionId
          await control.dispatch(permit, () => tend.sessions.move(id, stationId))
          await handOver(tend, id, stationId)
          return { id, stationId }
        },
      },
      ...(options.creation ? {
        create: {
          description: "Write the configured destination and wait for its accepted activation.",
          input: { requestId: "string" as const },
          async run(tend: Tend, input: { requestId: string }) {
            const permit = await control.admit()
            return store.exclusive(async (state, save) => {
              await control.ensure(permit)
              const target = options.creation!
              let recorded = state.sourceFingerprints?.find(source => source.requestId === input.requestId)
              if (!recorded) {
                if (!await exists(target.sourceDirectory)) {
                  await mkdir(dirname(target.sourceDirectory), { recursive: true })
                  const stage = `${target.sourceDirectory}.${crypto.randomUUID()}.tmp`
                  try {
                    await cp(target.templateDirectory, stage, { recursive: true, errorOnExist: true, force: false })
                    await rename(stage, target.sourceDirectory)
                  } finally { await rm(stage, { recursive: true, force: true }) }
                }
                recorded = { requestId: input.requestId, fingerprint: await sourceFingerprint(target.sourceDirectory) }
                ;(state.sourceFingerprints ??= []).push(recorded)
                await save()
              }
              const receipt = await control.dispatch(permit, () => tend.stations.load({ requestId: input.requestId,
                source: { machine: "local", directory: target.sourceDirectory },
                destinationName: target.destinationName, operation: { kind: "create" } }))
              if (receipt.stationId !== target.stationId) throw new Error("The activated station has a different declared identity.")
              state.ready = receipt
              state.ownedSourceFingerprint = recorded.fingerprint
              await save()
              await control.ensure(permit)
              return receipt
            })
          },
        },
        retain: {
          title: "Keep destination", description: "Keep this ordinary station for later reuse.", access: "user" as const, input: {},
          run: (_tend: Tend, _input: never, ctx: ActionProps) => inspect(ctx),
        },
        remove: {
          title: "Remove destination source", description: "Remove this example's created source; existing sessions remain visible under the missing station.", access: "user" as const, input: {},
          async run() {
            return store.exclusive(async (state) => {
              if (!state.ready) throw new Error("No created station is owned by this example.")
              const directory = destinationDirectory!
              if (await exists(directory)) {
                if (!state.ownedSourceFingerprint || await sourceFingerprint(directory) !== state.ownedSourceFingerprint) {
                  throw new Error("The created source was edited or replaced. Inspect it before removing it.")
                }
                await rm(directory, { recursive: true })
              }
              return { stationId: state.ready.stationId, sourceRemoved: true }
            })
          },
        },
      } : {}),
    },
  })
}
