import type { ProgramFound, ProgramName } from "../../protocol/src/index"
import type { Files, World } from "../../world/src/index"
import { claudeCode } from "./claude-code/index"
import { TAKES as CLAUDE_CODE_TAKES } from "./claude-code/launch"
import { WHO as CLAUDE_CODE } from "./claude-code/models"
import { WHO as CODEX } from "./codex/models"
import { WHO as OPENCODE } from "./opencode/models"
import { WHO as PI } from "./pi/models"
import { TAKES as CODEX_TAKES } from "./codex/launch"
import { TAKES as OPENCODE_TAKES } from "./opencode/launch"
import { TAKES as PI_TAKES } from "./pi/launch"
import * as claudeCodeHook from "./claude-code/hook"
import { codex } from "./codex/index"
import * as codexHook from "./codex/hook"
import { KINDS, shownNameOf, type ProgramEntry } from "./entries"
import type { AdapterKind, HookDoor, Program, Takes } from "./index"
import { opencode } from "./opencode/index"
import * as opencodeHook from "./opencode/hook"
import { pi } from "./pi/index"
import * as piHook from "./pi/hook"

export type Made = { readonly world: World; readonly homes: string }

export type Adapter = {
  make(made: Made, entry: ProgramEntry): Program
  readonly door: HookDoor
  readonly command: string
  readonly called: string
  readonly takes: Takes
}

export type Adapters = Readonly<Record<AdapterKind, Adapter>>

export const ADAPTERS: Adapters = {
  "claude-code": {
    make: ({ world, homes }, entry) => claudeCode(world, { name: entry.name, executable: entry.executable, homes }),
    door: { call: claudeCodeHook.hookCall, answer: claudeCodeHook.hookAnswer, blocked: claudeCodeHook.hookBlocked },
    command: "claude",
    called: CLAUDE_CODE,
    takes: CLAUDE_CODE_TAKES,
  },
  pi: {
    make: ({ world, homes }, entry) => pi(world, { name: entry.name, executable: entry.executable, homes }),
    door: { call: piHook.hookCall, answer: piHook.hookAnswer, blocked: piHook.hookBlocked },
    command: "pi",
    called: PI,
    takes: PI_TAKES,
  },
  codex: {
    make: ({ world, homes }, entry) => codex(world, { name: entry.name, executable: entry.executable, homes }),
    door: { call: codexHook.hookCall, answer: codexHook.hookAnswer, blocked: codexHook.hookBlocked },
    command: "codex",
    called: CODEX,
    takes: CODEX_TAKES,
  },
  opencode: {
    make: ({ world }, entry) => opencode(world, { name: entry.name, executable: entry.executable }),
    door: { call: opencodeHook.hookCall, answer: opencodeHook.hookAnswer, blocked: opencodeHook.hookBlocked },
    command: "opencode",
    called: OPENCODE,
    takes: OPENCODE_TAKES,
  },
}

export const shownNamesOf = (adapters: Adapters, entries: readonly ProgramEntry[]): ((name: ProgramName) => string) => shownNameOf(entries, (kind) => adapters[kind].called)

export const programOf = (adapters: Adapters, made: Made, entry: ProgramEntry): Program =>
  adapters[entry.kind].make(made, entry)

export const doorOf = (adapters: Adapters, kind: string): HookDoor | null => {
  const known = KINDS.find((one) => one === kind) ?? null
  return known === null ? null : adapters[known].door
}

const isProgramAt = async (files: Pick<Files, "isProgram">, path: string): Promise<boolean> => files.isProgram(path).catch(() => false)

const foundIn = async (files: Pick<Files, "isProgram">, folders: readonly string[], command: string): Promise<string | null> => {
  for (const folder of folders) {
    const path = `${folder.replace(/\/+$/, "")}/${command}`
    if (await isProgramAt(files, path)) return path
  }
  return null
}

export const programsFound = async (adapters: Adapters, files: Pick<Files, "isProgram">, launchPath: string | null): Promise<readonly ProgramFound[]> => {
  const folders = (launchPath ?? "").split(":").filter((folder) => folder.startsWith("/"))
  return Promise.all(
    KINDS.map(async (adapter): Promise<ProgramFound> => {
      const path = await foundIn(files, folders, adapters[adapter].command)
      const called = adapters[adapter].called
      return path === null ? { kind: "missing", adapter, called } : { kind: "found", adapter, called, path }
    }),
  )
}
