import type { NativeMcps } from "./mcp";
import { antigravityMcps } from "./antigravity/mcp";
import { claudeMcps } from "./claude-code/mcp";
import { readsClaudeProject } from "./claude-code/project/index";
import { claudeKnownProjects } from "./claude-code/project/persons";
import { openCodeMcps } from "./opencode/mcp";
import { piMcps } from "./pi/mcp";
import type { ProgramFound, ProgramName } from "../../protocol/src/index";
import type { Files, World } from "../../world/src/index";
import type { Judge } from "./acp/hook";
import { antigravity } from "./antigravity/index";
import * as antigravityHook from "./antigravity/hook";
import { TAKES as ANTIGRAVITY_TAKES } from "./antigravity/launch";
import { WHO as ANTIGRAVITY } from "./antigravity/models";
import { claudeCode } from "./claude-code/index";
import { TAKES as CLAUDE_CODE_TAKES } from "./claude-code/launch";
import { WHO as CLAUDE_CODE } from "./claude-code/models";
import { WHO as OPENCODE } from "./opencode/models";
import { WHO as PI } from "./pi/models";
import { TAKES as OPENCODE_TAKES } from "./opencode/launch";
import { TAKES as PI_TAKES } from "./pi/launch";
import * as claudeCodeHook from "./claude-code/hook";
import { KINDS, shownNameOf, type ProgramEntry } from "./entries";
import type {
  AdapterKind,
  HookDoor,
  Program,
  Takes,
  CredentialName,
} from "./index";
import type { ApiConnection } from "./claude-code/launch";
import { opencode } from "./opencode/index";
import * as opencodeHook from "./opencode/hook";
import { pi } from "./pi/index";
import {
  readsNothing,
  knowsNoProjects,
  type ReadsProject,
  type ReadsKnownProjects,
} from "./project-settings";
import type { SpentSigns } from "./spent";
import * as piHook from "./pi/hook";

export {
  FOUND_BY_SEARCH,
  externallyManaged as claudeExternallyManaged,
} from "./claude-code/launch";

export type Made = {
  readonly api?: (
    entry: ProgramEntry,
    name: CredentialName,
  ) => Promise<ApiConnection | null>;
  readonly world: World;
  readonly homes: string;
  readonly spent: SpentSigns;
  readonly judge: Judge;
};

export type Adapter = {
  readonly mcps: NativeMcps;
  readonly readsProject: ReadsProject;
  readonly knownProjects: ReadsKnownProjects;
  make(made: Made, entry: ProgramEntry): Program;
  readonly door: HookDoor;
  readonly command: string;
  readonly called: string;
  readonly takes: Takes;
};

export type Adapters = Readonly<Record<AdapterKind, Adapter>>;

export const ADAPTERS: Adapters = {
  "claude-code": {
    make: ({ world, homes, spent, api }, entry) =>
      claudeCode(world, {
        api: api ? (name) => api(entry, name) : undefined,
        name: entry.name,
        executable: entry.executable,
        homes,
        spent,
      }),
    door: {
      call: claudeCodeHook.hookCall,
      answer: claudeCodeHook.hookAnswer,
      blocked: claudeCodeHook.hookBlocked,
    },
    mcps: claudeMcps,
    readsProject: readsClaudeProject,
    knownProjects: claudeKnownProjects,
    command: "claude",
    called: CLAUDE_CODE,
    takes: CLAUDE_CODE_TAKES,
  },
  pi: {
    make: ({ world, homes, spent }, entry) =>
      pi(world, {
        name: entry.name,
        executable: entry.executable,
        homes,
        spent,
      }),
    door: {
      call: piHook.hookCall,
      answer: piHook.hookAnswer,
      blocked: piHook.hookBlocked,
    },
    mcps: piMcps,
    readsProject: readsNothing,
    knownProjects: knowsNoProjects,
    command: "pi",
    called: PI,
    takes: PI_TAKES,
  },
  opencode: {
    make: ({ world, judge }, entry) =>
      opencode(world, {
        name: entry.name,
        executable: entry.executable,
        judge,
      }),
    door: {
      call: opencodeHook.hookCall,
      answer: opencodeHook.hookAnswer,
      blocked: opencodeHook.hookBlocked,
    },
    mcps: openCodeMcps,
    readsProject: readsNothing,
    knownProjects: knowsNoProjects,
    command: "opencode",
    called: OPENCODE,
    takes: OPENCODE_TAKES,
  },
  antigravity: {
    make: ({ world, homes, judge }, entry) =>
      antigravity(world, {
        name: entry.name,
        executable: entry.executable,
        homes,
        judge,
      }),
    door: {
      call: antigravityHook.hookCall,
      answer: antigravityHook.hookAnswer,
      blocked: antigravityHook.hookBlocked,
    },
    mcps: antigravityMcps,
    readsProject: readsNothing,
    knownProjects: knowsNoProjects,
    command: "agy",
    called: ANTIGRAVITY,
    takes: ANTIGRAVITY_TAKES,
  },
};

export const shownNamesOf = (
  adapters: Adapters,
  entries: readonly ProgramEntry[],
): ((name: ProgramName) => string) =>
  shownNameOf(entries, (kind) => adapters[kind].called);

export const programOf = (
  adapters: Adapters,
  made: Made,
  entry: ProgramEntry,
): Program => adapters[entry.kind].make(made, entry);

export const doorOf = (adapters: Adapters, kind: string): HookDoor | null => {
  const known = KINDS.find((one) => one === kind) ?? null;
  return known === null ? null : adapters[known].door;
};

const isProgramAt = async (
  files: Pick<Files, "isProgram">,
  path: string,
): Promise<boolean> => files.isProgram(path).catch(() => false);

const foundIn = async (
  files: Pick<Files, "isProgram">,
  folders: readonly string[],
  command: string,
): Promise<string | null> => {
  for (const folder of folders) {
    const path = `${folder.replace(/\/+$/, "")}/${command}`;
    if (await isProgramAt(files, path)) return path;
  }
  return null;
};

export const programsFound = async (
  adapters: Adapters,
  files: Pick<Files, "isProgram">,
  launchPath: string | null,
): Promise<readonly ProgramFound[]> => {
  const folders = (launchPath ?? "")
    .split(":")
    .filter((folder) => folder.startsWith("/"));
  return Promise.all(
    KINDS.map(async (adapter): Promise<ProgramFound> => {
      const path = await foundIn(files, folders, adapters[adapter].command);
      const called = adapters[adapter].called;
      return path === null
        ? { kind: "missing", adapter, called }
        : { kind: "found", adapter, called, path };
    }),
  );
};
