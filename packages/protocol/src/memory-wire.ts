import type { MachineMemory, MemoryAskAnswer, MemoryListing } from "../../tend/src/index"
import { isRecord } from "./wire-vocabulary"

const refused = (): never => { throw new Error("The memory listing was refused.") }
const text = (value: unknown): string => typeof value === "string" ? value : refused()
const record = (value: unknown): Record<string, unknown> => isRecord(value) ? value : refused()
const list = (value: unknown): readonly unknown[] => Array.isArray(value) ? value : refused()
const percent = (value: unknown): number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100 ? value : refused()
const count = (value: unknown): number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : refused()

export const decodeMachineMemory = (value: unknown): MachineMemory => {
  const memory = record(value)
  const floor = memory.floor === "set" || memory.floor === "derived" ? memory.floor : refused()
  return {
    totalBytes: count(memory.totalBytes),
    availableBytes: count(memory.availableBytes),
    floorBytes: count(memory.floorBytes),
    floor,
    waiting: count(memory.waiting),
    reservedBytes: memory.reservedBytes === undefined || memory.reservedBytes === null ? null : count(memory.reservedBytes),
    cpuPressurePercent: memory.cpuPressurePercent === undefined || memory.cpuPressurePercent === null ? null : percent(memory.cpuPressurePercent),
    cpuLimitPercent: memory.cpuLimitPercent === undefined || memory.cpuLimitPercent === null ? null : percent(memory.cpuLimitPercent),
  }
}

export const decodeMemoryListing = (value: unknown): MemoryListing => {
  const listing = record(value)
  return {
    hosts: list(listing.hosts).map((entry) => {
      const host = record(entry)
      if (typeof host.local !== "boolean") refused()
      return { machine: text(host.machine), local: host.local as boolean, memory: decodeMachineMemory(host.memory) }
    }),
    unreachable: list(listing.unreachable).map((entry) => {
      const unreachable = record(entry)
      return { machineId: text(unreachable.machineId), detail: text(unreachable.detail) }
    }),
  }
}

export const decodeMemoryAskAnswer = (value: unknown): MemoryAskAnswer => {
  const answer = record(value)
  if (answer.state === "admitted") return { state: "admitted" }
  if (answer.state === "waiting") return { state: "waiting", ahead: count(answer.ahead), for: answer.for === "cpu" ? "cpu" : "memory" }
  return refused()
}
