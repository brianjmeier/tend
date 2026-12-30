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
import { AUTH as ANTIGRAVITY_AUTH } from "./antigravity/auth";
import { WHO as ANTIGRAVITY } from "./antigravity/models";
import { claudeCode } from "./claude-code/index";
import { AUTH as CLAUDE_CODE_AUTH } from "./claude-code/auth";
import { WHO as CLAUDE_CODE } from "./claude-code/models";
import { WHO as OPENCODE } from "./opencode/models";
import { WHO as PI } from "./pi/models";
import { AUTH as OPENCODE_AUTH } from "./opencode/auth";
import { AUTH as PI_AUTH } from "./pi/auth";
import * as claudeCodeHook from "./claude-code/hook";
import { KINDS, shownNameOf, type ProgramEntry } from "./entries";
import type { AdapterKind, HookDoor, Program, CredentialName } from "./index";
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
import type { HeldKey, ProgramAuth } from "./auth";
import * as piHook from "./pi/hook";

export { FOUND_BY_SEARCH } from "./claude-code/launch";

export type Made = {
  readonly api?: (
    entry: ProgramEntry,
    name: CredentialName,
  ) => Promise<HeldKey>;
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
  readonly auth: ProgramAuth;
};

export type Adapters = Readonly<Record<AdapterKind, Adapter>>;

export const ADAPTERS: Adapters = {
  "claude-code": {
    make: ({ world, homes, spent, api }, entry) =>
      claudeCode(world, {
        api: api
          ? async (name) => {
              const held = await api(entry, name);
              return held === "unusable" ? null : held;
            }
          : undefined,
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
    auth: CLAUDE_CODE_AUTH,
  },
  pi: {
    make: ({ world, homes, spent, api }, entry) =>
      pi(world, {
        api: async (name) => (await api?.(entry, name)) ?? null,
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
    auth: PI_AUTH,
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
    auth: OPENCODE_AUTH,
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
    auth: ANTIGRAVITY_AUTH,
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

export const authOf = (
  adapters: Adapters,
  kind: string,
): ProgramAuth | null => {
  const known = KINDS.find((one) => one === kind) ?? null;
  return known === null ? null : adapters[known].auth;
};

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
