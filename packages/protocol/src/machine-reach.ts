import { expectExactKeys, expectList, expectRecord, type Refuse } from "./decode"

export type MachineOutOfReach = {
  readonly since: string
  readonly cause: string
  readonly alerting: boolean
}

export type WireMachineOutOfReach = MachineOutOfReach & {
  readonly machineId: string
  readonly label: string
}

const KEYS = ["machineId", "label", "since", "cause", "alerting"] as const

const text = (value: unknown, where: string, refuse: Refuse): string => {
  if (typeof value !== "string" || value === "") refuse(`${where} must be a non-empty string`)
  return value
}

const decodeOne = (value: unknown, where: string, refuse: Refuse): WireMachineOutOfReach => {
  const record = expectRecord(value, where, refuse)
  expectExactKeys(record, KEYS, where, refuse)
  const since = text(record.since, `${where}.since`, refuse)
  if (!Number.isFinite(Date.parse(since))) refuse(`${where}.since must be a time`)
  if (typeof record.alerting !== "boolean") refuse(`${where}.alerting must be a boolean`)
  return {
    machineId: text(record.machineId, `${where}.machineId`, refuse),
    label: text(record.label, `${where}.label`, refuse),
    since,
    cause: text(record.cause, `${where}.cause`, refuse),
    alerting: record.alerting,
  }
}

export const decodeMachinesOutOfReach = (value: unknown, where: string, refuse: Refuse): WireMachineOutOfReach[] =>
  expectList(value, where, refuse, decodeOne)

export const sameOutOfReach = (left: MachineOutOfReach | null, right: MachineOutOfReach | null): boolean =>
  left === right || (left !== null && right !== null && left.since === right.since && left.cause === right.cause && left.alerting === right.alerting)
