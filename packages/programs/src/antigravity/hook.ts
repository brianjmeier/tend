import {
  isRecord,
  type Json,
  type ToolKind,
} from "../../../protocol/src/index";
import { hookCallFor } from "../acp/hook";
import { fieldsOf, isFields, textOf, type Fields } from "../fields";
import { GATED_AS, type OwnCall } from "../index";

export {
  allowed,
  GATE_SAYS,
  hookAnswer,
  hookBlocked,
  question,
  type Question,
} from "../acp/hook";

export type Reading = {
  readonly does: ToolKind;
  readonly gated: readonly string[];
  readonly shows: readonly string[];
};

const COMMAND = [
  "CommandLine",
  "commandLine",
  "command_line",
  "command",
  "cmd",
];

const FILE = [
  "Path",
  "path",
  "TargetFile",
  "AbsolutePath",
  "filePath",
  "filepath",
];

const SEARCH = ["SearchPath", "DirectoryPath", "Path", "path"];

const WEB = ["url", "Url", "query", "Query"];

const TOOL_CALLS: Readonly<Record<string, Reading>> = {
  run_command: { does: "shell", gated: COMMAND, shows: COMMAND },
  read_file: { does: "read", gated: FILE, shows: FILE },
  write_file: { does: "write", gated: FILE, shows: FILE },
  edit_file: { does: "edit", gated: FILE, shows: FILE },
  search_web: { does: "web", gated: WEB, shows: WEB },
  read_url_content: { does: "web", gated: WEB, shows: WEB },
  grep_search: {
    does: "search",
    gated: SEARCH,
    shows: ["Query", "pattern", "query", ...SEARCH],
  },
  find_by_name: {
    does: "search",
    gated: SEARCH,
    shows: ["Pattern", "pattern", ...SEARCH],
  },
  list_dir: {
    does: "read",
    gated: ["DirectoryPath", ...FILE],
    shows: ["DirectoryPath", ...FILE],
  },
};

const KIND_CALLS: Readonly<Record<string, Reading>> = {
  execute: { does: "shell", gated: COMMAND, shows: COMMAND },
  edit: { does: "edit", gated: FILE, shows: FILE },
  delete: { does: "edit", gated: FILE, shows: FILE },
  move: { does: "edit", gated: FILE, shows: FILE },
  read: { does: "read", gated: FILE, shows: FILE },
  search: {
    does: "search",
    gated: SEARCH,
    shows: ["pattern", "query", "Query", "Pattern", ...SEARCH],
  },
  fetch: { does: "web", gated: WEB, shows: WEB },
};

const fieldOf = (input: Json, field: string): string | null => {
  if (!isRecord(input)) return null;
  const value = (input as { readonly [key: string]: Json })[field];
  return typeof value === "string" && value !== "" ? value : null;
};

const firstField = (input: Json, fields: readonly string[]): string | null =>
  fields
    .map((field) => fieldOf(input, field))
    .find((value) => value !== null) ?? null;

export const readingFor = (
  name: string | null,
  kind: string | null,
): Reading | null => {
  if (name !== null && Object.hasOwn(TOOL_CALLS, name))
    return TOOL_CALLS[name]!;
  if (kind !== null && Object.hasOwn(KIND_CALLS, kind))
    return KIND_CALLS[kind]!;
  return null;
};

export const callInput = (call: Fields): Fields =>
  isFields(call.rawInput) && Object.keys(call.rawInput).length > 0
    ? call.rawInput
    : fieldsOf(call.args);

const isMcpTool = (name: string): boolean =>
  name === "call_mcp_tool" || name.startsWith("mcp_");

const TEND_SERVER = "tend_[0-9a-f]{16}";

const serverPattern = (server: string | null): string =>
  server === null ? TEND_SERVER : server.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const tendToolOf = (
  server: string | null,
  name: string | null,
  title: string | null,
  input: Fields,
): string | null => {
  const named = serverPattern(server);
  const prefixed = new RegExp(`^mcp_(?:${named}_|_${named}__)(.+)$`);
  const shown = name === null ? (title?.trim() ?? null) : null;
  const ranTitle =
    shown === null
      ? null
      : (/^Run\s+(mcp_[A-Za-z0-9_-]+)\??$/.exec(shown)?.[1] ?? null);
  for (const called of [name, ranTitle]) {
    const tool = called === null ? undefined : prefixed.exec(called)?.[1];
    if (tool !== undefined) return tool;
  }
  const viaCall =
    name === "call_mcp_tool" || (shown !== null && /^MCP Tool\s+/.test(shown));
  const target = textOf(input.ServerName);
  return viaCall && target !== null && new RegExp(`^${named}$`).test(target)
    ? textOf(input.ToolName)
    : null;
};

export const isOwnTendTool = (
  server: string,
  name: string | null,
  kind: string | null,
  input: Fields,
): boolean => {
  if (name === null || (kind !== null && kind !== "other")) return false;
  if (input.ServerName !== undefined && input.ServerName !== server)
    return false;
  const tool = tendToolOf(server, name, null, input);
  return tool !== null && tool.trim() !== "";
};

const mcpSubject = (tool: string, input: Json): string => {
  if (tool === "call_mcp_tool" && isRecord(input)) {
    const fields = fieldsOf(input);
    const server = textOf(fields.ServerName);
    const named = textOf(fields.ToolName);
    if (server !== null && named !== null)
      return `${server}/${named} ${JSON.stringify(fields.Arguments ?? {})}`;
  }
  return `${tool} ${JSON.stringify(input)}`;
};

export const ownCall = (tool: string, input: Json, kind: string): OwnCall => {
  if (isMcpTool(tool))
    return { kind: "tool", call: "mcp", subject: mcpSubject(tool, input) };
  const reading = readingFor(tool, kind);
  if (reading === null)
    return {
      kind: "tool",
      call: "other",
      subject: `${tool} ${JSON.stringify(input)}`,
    };
  const named = firstField(input, reading.gated);
  if (named === null)
    return {
      kind: "tool",
      call: "other",
      subject: `${tool} ${JSON.stringify(input)}`,
    };
  const gated = GATED_AS[reading.does];
  if (gated === "command") return { kind: "command", line: named };
  return { kind: "tool", call: gated, subject: named };
};

export const hookCall = hookCallFor("Antigravity", (asked) =>
  ownCall(asked.tool, asked.input, asked.kind),
);
