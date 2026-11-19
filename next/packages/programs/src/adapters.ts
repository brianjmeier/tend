import type { World } from "../../world/src/index"
import { claudeCode } from "./claude-code/index"
import * as claudeCodeHook from "./claude-code/hook"
import { codex } from "./codex/index"
import * as codexHook from "./codex/hook"
import { KINDS, type ProgramEntry } from "./entries"
import type { AdapterKind, HookDoor, Program } from "./index"
import { opencode } from "./opencode/index"
import * as opencodeHook from "./opencode/hook"
import { pi } from "./pi/index"
import * as piHook from "./pi/hook"

export type Made = { readonly world: World; readonly homes: string }

export type Adapter<K extends AdapterKind> = {
  make(made: Made, entry: Extract<ProgramEntry, { readonly kind: K }>): Program
  readonly door: HookDoor
}

export type Adapters = { readonly [K in AdapterKind]: Adapter<K> }

export const ADAPTERS: Adapters = {
  "claude-code": {
    make: ({ world }, entry) => claudeCode(world, { name: entry.name, executable: entry.executable }),
    door: { call: claudeCodeHook.hookCall, answer: claudeCodeHook.hookAnswer, blocked: claudeCodeHook.hookBlocked },
  },
  pi: {
    make: ({ world, homes }, entry) => pi(world, { name: entry.name, executable: entry.executable, homes, passes: entry.passes }),
    door: { call: piHook.hookCall, answer: piHook.hookAnswer, blocked: piHook.hookBlocked },
  },
  codex: {
    make: ({ world, homes }, entry) => codex(world, { name: entry.name, executable: entry.executable, homes, passes: entry.passes }),
    door: { call: codexHook.hookCall, answer: codexHook.hookAnswer, blocked: codexHook.hookBlocked },
  },
  opencode: {
    make: ({ world }, entry) => opencode(world, { name: entry.name, executable: entry.executable, passes: entry.passes }),
    door: { call: opencodeHook.hookCall, answer: opencodeHook.hookAnswer, blocked: opencodeHook.hookBlocked },
  },
}

export const programOf = (adapters: Adapters, made: Made, entry: ProgramEntry): Program =>
  (adapters[entry.kind] as Adapter<ProgramEntry["kind"]>).make(made, entry)

export const doorOf = (adapters: Adapters, kind: string): HookDoor | null => {
  const known = KINDS.find((one) => one === kind) ?? null
  return known === null ? null : adapters[known].door
}
