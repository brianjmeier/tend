import { at, external, fields, list, nullable, struct, text, whole, words, type At } from "./decode"
import { linkState, type LinkState } from "./state"

export type MachineLink = { readonly machine: string; readonly link: LinkState; readonly seen: At | null }

export const machineLink = struct<MachineLink>({ machine: text, link: linkState, seen: nullable(at) })

export type StorageSizes = { readonly kind: "measured"; readonly heldBytes: number; readonly diskBytes: number } | { readonly kind: "unmeasured"; readonly why: string }

const storageSizes = external<StorageSizes>({ measured: fields({ heldBytes: whole, diskBytes: whole }), unmeasured: fields({ why: text }) })

export type StorageLine =
  | { readonly kind: "read"; readonly machine: string; readonly live: number; readonly archived: number; readonly worktrees: number; readonly sizes: StorageSizes }
  | { readonly kind: "unread"; readonly machine: string; readonly why: string }

export const storageLine = external<StorageLine>({
  read: fields({ machine: text, live: whole, archived: whole, worktrees: whole, sizes: storageSizes }),
  unread: fields({ machine: text, why: text }),
})

export type KeptReport = { readonly number: number; readonly title: string; readonly build: string; readonly fold: string | null; readonly count: number }

export type MachineReports =
  | { readonly kind: "read"; readonly machine: string; readonly reports: readonly KeptReport[] }
  | { readonly kind: "unread"; readonly machine: string; readonly why: string }

export const machineReports = external<MachineReports>({
  read: fields({ machine: text, reports: list(struct<KeptReport>({ number: whole, title: text, build: text, fold: nullable(text), count: whole })) }),
  unread: fields({ machine: text, why: text }),
})

export type MemoryFloor = { readonly machine: string; readonly floorBytes: number | null }

export const memoryFloor = struct<MemoryFloor>({ machine: text, floorBytes: nullable(whole) })

export type MachineVerb = "reconnect" | "restart" | "reload" | "sync"

export type MachinePress = { readonly machine: string; readonly verb: MachineVerb }

export const machinePress = struct<MachinePress>({ machine: text, verb: words<MachineVerb>(["reconnect", "restart", "reload", "sync"]) })
