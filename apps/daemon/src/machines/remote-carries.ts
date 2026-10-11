import { createHash } from "node:crypto"
import { join } from "node:path"
import type { DaemonChannelClient } from "../transport/daemon-channel-client"
import type { RemoteSnapshotMachine } from "../../../../packages/protocol/src/snapshot-merge"
import type { StationRequest } from "../../../../packages/tend/src/index"
import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { CARRY_CONFLICT_REQUEST_KIND, REQUEST_MAX_BODY_BYTES, type CarryConflictFile, type CarryConflictInput } from "../../../../packages/tend/src/request-rules"
import { uploadDeadlineMs } from "../../../../packages/protocol/src/request-limits"
import { TransferNotHeld } from "../../../../packages/protocol/src/station-refusals"
import { clampDetail } from "../stations/loop-host"
import { isMachineUnavailable } from "./machine-failures"
import { CARRY_RUN_DEADLINE_MS, type CarryReceipt, type CarryUploadFile } from "./remote-hosting"
import type { RemoteCarry, RemoteMachineHandle, RemoteStationInput } from "./remote-station-types"

type CarryingStation = { readonly kind: "station"; readonly stationId: string }

export type CarryOwner = {
  readonly readFile: (path: string) => Promise<Uint8Array>
  readonly requests: {
    open(
      input: { readonly to: string; readonly kind: typeof CARRY_CONFLICT_REQUEST_KIND; readonly id: string; readonly input: CarryConflictInput },
      caller: CarryingStation,
    ): Promise<unknown>
    list(input: Record<string, never>, caller: CarryingStation): Promise<{ readonly requests: readonly StationRequest[] }>
    forget(input: { readonly id: string }, caller: CarryingStation): Promise<unknown>
  }
}

type ConflictAsk = { readonly asked: boolean; readonly requestFailed: string | null }

type CarryStanding = ConflictAsk & {
  readonly digest: string
  readonly receipt: CarryReceipt | null
  readonly failed: string | null
}

const decodeCarryReceipt = (value: unknown, slot: string, digest: string): CarryReceipt => {
  const isPaths = (paths: unknown): paths is string[] => Array.isArray(paths) && paths.every(path => typeof path === "string")
  const isDigestOrNull = (digestValue: unknown): boolean => digestValue === null || (typeof digestValue === "string" && /^[0-9a-f]{64}$/.test(digestValue))
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["slot", "digest", "written", "deleted", "conflicts", "skipped", "runFailed"]) ||
    value.slot !== slot || value.digest !== digest ||
    !isPaths(value.written) || !isPaths(value.deleted) || !isPaths(value.skipped) ||
    (value.runFailed !== null && typeof value.runFailed !== "string") ||
    !Array.isArray(value.conflicts) ||
    !value.conflicts.every(conflict => isRecord(conflict) && hasExactKeys(conflict, ["path", "carried", "onMachine"]) &&
      typeof conflict.path === "string" && isDigestOrNull(conflict.carried) && isDigestOrNull(conflict.onMachine))
  ) {
    throw new Error("The hosted carry receipt was refused.")
  }
  return value as CarryReceipt
}

const conflictInputOf = (slot: string, conflicts: CarryReceipt["conflicts"]): CarryConflictInput => {
  const files: CarryConflictFile[] = []
  let bytes = Buffer.byteLength(JSON.stringify({ slot, files: [] }))
  for (const { path, carried, onMachine } of conflicts) {
    const file = { path, carried, onMachine }
    bytes += Buffer.byteLength(JSON.stringify(file)) + (files.length === 0 ? 0 : 1)
    if (bytes > REQUEST_MAX_BODY_BYTES) break
    files.push(file)
  }
  return { slot, files }
}

const carryConflictRequestId = (slot: string, input: CarryConflictInput): string =>
  `carry-conflict.${slot}.${createHash("sha256").update(JSON.stringify(input)).digest("hex").slice(0, 32)}`

export const createRemoteCarries = (options: {
  readonly owner: CarryOwner
  readonly stopped: () => boolean
  readonly unreachable: (machineId: string) => void
}) => {
  const carried = new Map<string, ReadonlyMap<string, CarryStanding>>()

  const uploadOfCarry = async (carry: RemoteCarry): Promise<readonly CarryUploadFile[] | undefined> => {
    const files: CarryUploadFile[] = []
    for (const file of carry.files) {
      if (file.link !== null) {
        if (createHash("sha256").update(Buffer.from(file.link)).digest("hex") !== file.sha256) return undefined
        files.push({ path: file.path, contents: "", executable: false, link: file.link })
      } else {
        const bytes = await options.owner.readFile(join(carry.from, file.path))
        if (createHash("sha256").update(bytes).digest("hex") !== file.sha256) return undefined
        files.push({ path: file.path, contents: Buffer.from(bytes).toString("base64"), executable: file.executable, link: null })
      }
    }
    return files
  }

  const transferCarry = async (stationId: string, machineId: string, client: DaemonChannelClient, carry: RemoteCarry, signal: AbortSignal): Promise<CarryReceipt | undefined> => {
    const identity = { machineId, stationId }
    try {
      await client.rpc("host.sync", { ...identity, carry: { slot: carry.slot, digest: carry.digest } }, { signal })
    } catch (error) {
      if (!(error instanceof TransferNotHeld)) throw error
      const files = await uploadOfCarry(carry)
      if (files === undefined) return undefined
      const bytes = files.reduce((total, file) => total + Buffer.byteLength(file.path) + file.contents.length, 0)
      await client.rpc("host.sync", { ...identity, carry: { slot: carry.slot, digest: carry.digest, run: carry.run, files } }, {
        signal, deadlineMs: uploadDeadlineMs(bytes), lane: "bulk",
      })
    }
    return decodeCarryReceipt(
      await client.rpc("host.activate", { ...identity, carry: { slot: carry.slot, digest: carry.digest } }, {
        signal, deadlineMs: 5 * 60_000 + carry.run.length * CARRY_RUN_DEADLINE_MS,
      }),
      carry.slot,
      carry.digest,
    )
  }

  const askAboutConflicts = async (stationId: string, carry: RemoteCarry, receipt: CarryReceipt, asked: boolean): Promise<ConflictAsk> => {
    if (receipt.conflicts.length === 0) return { asked: true, requestFailed: null }
    const input = conflictInputOf(carry.slot, receipt.conflicts)
    const id = carryConflictRequestId(carry.slot, input)
    const caller: CarryingStation = { kind: "station", stationId }
    const step = async (words: string, run: () => Promise<unknown>): Promise<string | null> => {
      try { await run(); return null }
      catch (error) { return `${words}: ${error instanceof Error ? error.message : String(error)}` }
    }
    let earlier: readonly StationRequest[] = []
    const unread = await step(`the requests to ${carry.requestsTo} could not be read`, async () => {
      earlier = (await options.owner.requests.list({}, caller)).requests.filter(request =>
        request.from.kind === "station" && request.from.stationId === stationId &&
        request.kind === CARRY_CONFLICT_REQUEST_KIND && isRecord(request.input) && request.input.slot === carry.slot)
    })
    if (unread !== null) return { asked, requestFailed: unread }
    const ours = earlier.find(request => request.id === id)
    if (ours !== undefined) return { asked: true, requestFailed: ours.outcome.state === "refused" ? `${carry.requestsTo} refused the request: ${ours.outcome.refusal}` : null }
    if (asked) return { asked: true, requestFailed: null }
    if (earlier.some(request => request.outcome.state === "pending")) return { asked: false, requestFailed: null }
    for (const answered of earlier) {
      const unforgotten = await step(`the earlier request to ${carry.requestsTo} could not be forgotten`, () => options.owner.requests.forget({ id: answered.id }, caller))
      if (unforgotten !== null) return { asked: false, requestFailed: unforgotten }
    }
    const refused = await step(`the request to ${carry.requestsTo} was refused`, () => options.owner.requests.open({ to: carry.requestsTo, kind: CARRY_CONFLICT_REQUEST_KIND, id, input }, caller))
    return { asked: refused === null, requestFailed: refused }
  }

  const narrateCarries = (stationId: string, machineLabel: string, snapshots: Pick<RemoteSnapshotMachine, "setCondition">, standing: ReadonlyMap<string, CarryStanding>): void => {
    const conflicts: string[] = []
    const runs: string[] = []
    const failures: string[] = []
    for (const [slot, entry] of standing) {
      if (entry.failed !== null) failures.push(`${slot}: ${entry.failed}`)
      if (entry.receipt === null) continue
      const count = entry.receipt.conflicts.length
      if (count > 0) {
        const paths = entry.receipt.conflicts.map(conflict => conflict.path).join(", ")
        conflicts.push(`${count} file${count === 1 ? "" : "s"} changed on ${machineLabel}: ${paths}${entry.requestFailed === null ? "" : ` (${entry.requestFailed})`}`)
      }
      if (entry.receipt.runFailed !== null) runs.push(entry.receipt.runFailed)
    }
    const detail = (lines: readonly string[], fallback: string): string | null =>
      lines.length === 0 ? null : clampDetail(lines.join("; "), fallback)
    snapshots.setCondition(stationId, "carry-conflict", detail(conflicts, "Carried files changed on the machine."))
    snapshots.setCondition(stationId, "carry-run-failed", detail(runs, "A carry's run: line failed."))
    snapshots.setCondition(stationId, "carry-failed", detail(failures, "A carry could not be applied."))
  }

  const carryOnce = async (
    input: Pick<RemoteStationInput, "stationId" | "carries">,
    machine: Pick<RemoteMachineHandle, "id" | "label">,
    client: DaemonChannelClient,
    snapshots: Pick<RemoteSnapshotMachine, "setCondition">,
    signal: AbortSignal,
  ): Promise<void> => {
    const known = carried.get(input.stationId) ?? new Map<string, CarryStanding>()
    const standing = new Map<string, CarryStanding>()
    for (const carry of input.carries) {
      const previous = known.get(carry.slot)
      if (previous?.digest === carry.digest && previous.failed === null) {
        standing.set(carry.slot, previous.receipt === null
          ? previous
          : { ...previous, ...await askAboutConflicts(input.stationId, carry, previous.receipt, previous.asked) })
        if (options.stopped()) return
        continue
      }
      try {
        const receipt = await transferCarry(input.stationId, machine.id, client, carry, signal)
        if (options.stopped()) return
        if (receipt === undefined) {
          if (previous !== undefined) standing.set(carry.slot, previous)
          continue
        }
        standing.set(carry.slot, { digest: carry.digest, receipt, failed: null, ...await askAboutConflicts(input.stationId, carry, receipt, false) })
      } catch (error) {
        if (options.stopped()) return
        if (isMachineUnavailable(error, machine.id)) {
          options.unreachable(machine.id)
          return
        }
        standing.set(carry.slot, {
          digest: carry.digest,
          receipt: previous?.receipt ?? null,
          failed: error instanceof Error ? error.message : String(error),
          asked: previous?.asked ?? true,
          requestFailed: previous?.requestFailed ?? null,
        })
      }
    }
    carried.set(input.stationId, standing)
    narrateCarries(input.stationId, machine.label, snapshots, standing)
  }

  const carrying = new Map<string, Promise<void>>()
  const carryTrees = (...args: Parameters<typeof carryOnce>): Promise<void> => {
    const stationId = args[0].stationId
    const next = (carrying.get(stationId) ?? Promise.resolve()).then(() => carryOnce(...args))
    carrying.set(stationId, next.catch(() => undefined))
    return next
  }

  return { carryTrees, forget: (stationId: string): void => { carried.delete(stationId) } }
}
