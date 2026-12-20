import {
  isRecord,
  type Json,
  type ToolKind,
} from "../../../protocol/src/index";
import { hookCallFor } from "../acp/hook";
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

const COMMAND = ["command", "cmd"];

const FILE = ["filePath", "filepath", "path"];

export const CALLS: Readonly<Record<string, Reading>> = {
  execute: { does: "shell", gated: COMMAND, shows: COMMAND },
  edit: { does: "edit", gated: FILE, shows: FILE },
  read: { does: "read", gated: FILE, shows: FILE },
  search: {
    does: "search",
    gated: ["path"],
    shows: ["pattern", "query", "path"],
  },
  fetch: { does: "web", gated: ["url"], shows: ["url", "query"] },
};

const fieldOf = (input: Json, field: string): string | null => {
  if (!isRecord(input)) return null;
  const value = (input as { readonly [key: string]: Json })[field];
  return typeof value === "string" ? value : null;
};

export const ownCall = (kind: string, input: Json): OwnCall => {
  const reading = Object.hasOwn(CALLS, kind) ? CALLS[kind]! : null;
  const named =
    reading === null
      ? null
      : (reading.gated
          .map((field) => fieldOf(input, field))
          .find((value) => value !== null) ?? null);
  if (reading === null || named === null)
    return {
      kind: "tool",
      call: "other",
      subject: `${kind} ${JSON.stringify(input)}`,
    };
  const gated = GATED_AS[reading.does];
  if (gated === "command") return { kind: "command", line: named };
  return { kind: "tool", call: gated, subject: named };
};

export const hookCall = hookCallFor("OpenCode", (asked) =>
  ownCall(asked.kind, asked.input),
);
