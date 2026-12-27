import {
  isRecord,
  type GateAnswer,
  type Json,
} from "../../../protocol/src/index";
import { fieldsOf, parsed } from "../fields";
import {
  callFor,
  readOwnCall,
  type CallTable,
  type HookCall,
  type HookSaid,
  type OwnCall,
} from "../index";

export const CALLS: CallTable = [
  ["Bash", { does: "shell", gist: "command", gated: "command", absent: null }],
  [
    "Edit",
    { does: "edit", gist: "file_path", gated: "file_path", absent: null },
  ],
  [
    "Write",
    { does: "write", gist: "file_path", gated: "file_path", absent: null },
  ],
  [
    "MultiEdit",
    { does: "edit", gist: "file_path", gated: "file_path", absent: null },
  ],
  [
    "NotebookEdit",
    {
      does: "edit",
      gist: "notebook_path",
      gated: "notebook_path",
      absent: null,
    },
  ],
  [
    "Read",
    { does: "read", gist: "file_path", gated: "file_path", absent: null },
  ],
  ["Grep", { does: "search", gist: "pattern", gated: "path", absent: "." }],
  ["Glob", { does: "search", gist: "pattern", gated: "path", absent: "." }],
  ["LS", { does: "read", gist: "path", gated: "path", absent: "." }],
  ["WebFetch", { does: "web", gist: "url", gated: "url", absent: null }],
  ["WebSearch", { does: "web", gist: "query", gated: "query", absent: null }],
  ["Skill", { does: "skill", gist: "skill", gated: "skill", absent: null }],
  [
    "mcp__codemode__run",
    { does: "codemode", gist: "code", gated: "code", absent: null },
  ],
];

export const OUR_SOURCE = "dynamic";

const claiming = (tool: string, from: unknown, server: string): HookCall => {
  const { name, source } = fieldsOf(from);
  return name === server && source === OUR_SOURCE
    ? { kind: "ours" }
    : {
        kind: "unread",
        why: `${tool} is named like one of Tend's tools, and it comes from ${typeof name === "string" ? `the MCP server ${JSON.stringify(name)} (${String(source)})` : "a server Claude Code did not name"}. Rename that server to use it`,
      };
};

export const ownCall = (tool: string, input: Json): OwnCall =>
  readOwnCall(CALLS, tool, input);

export const hookCall = (stdin: string, server: string | null): HookCall => {
  const read = parsed(stdin);
  if (read === null)
    return {
      kind: "unread",
      why: "Claude Code's hook input is not a JSON object",
    };
  if (read.hook_event_name !== "PreToolUse")
    return {
      kind: "unread",
      why: "Claude Code's hook input is not a PreToolUse call",
    };
  const { tool_name: tool, tool_input: input, cwd } = read;
  if (typeof tool !== "string" || tool === "")
    return { kind: "unread", why: "Claude Code's hook input names no tool" };
  if (server !== null) return claiming(tool, read.mcp_server, server);
  if (!isRecord(input))
    return {
      kind: "unread",
      why: `Claude Code's hook input for ${tool} carries no input object`,
    };
  if (typeof cwd !== "string" || !cwd.startsWith("/"))
    return {
      kind: "unread",
      why: `Claude Code's hook input for ${tool} names no folder it runs in`,
    };
  return {
    kind: "call",
    call: callFor(ownCall(tool, input as Json), tool, input as Json, cwd),
  };
};

const ALLOWED: HookSaid = { code: 0, stdout: "", stderr: "" };

const BLOCKS = 2;

export const hookAnswer = (answer: GateAnswer): HookSaid => {
  if (answer.kind === "allow") return ALLOWED;
  const decision = {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: `Tend's gate refused this call: ${answer.reason}`,
    },
  };
  return { code: 0, stdout: `${JSON.stringify(decision)}\n`, stderr: "" };
};

export const hookBlocked = (why: string): HookSaid => ({
  code: BLOCKS,
  stdout: "",
  stderr: `Tend could not judge this call, so it was blocked: ${why}\n`,
});
