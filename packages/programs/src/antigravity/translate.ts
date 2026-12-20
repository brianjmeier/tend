import type { FileEdit, Json } from "../../../protocol/src/index";
import {
  declinedWords,
  following as acpFollowing,
  lineOf,
  translated,
  translator,
  updateOf,
  contentText,
  type Follow,
  type ToolCalls,
} from "../acp/translate";
import { unnumbered } from "../edits";
import { fieldsOf, numberOf, textOf, type Fields } from "../fields";
import {
  givenWords,
  itemRef,
  providerReason,
  readCall,
  servedTitle,
  WindowName,
  type ItemKind,
  type ItemOutcome,
  type ModelRefusal,
  type ProgramEvent,
} from "../index";
import { callInput, readingFor, tendToolOf, type Reading } from "./hook";
import { WHO } from "./models";

export const DECLINED = declinedWords(WHO);

const MCP_OTHER = /^mcp_([^_]+(?:_[^_]+)*?)_([^_]+)$/;

const servedName = (server: string, tool: string): string =>
  `mcp__${server}__${tool}`;

const gistOf = (
  reading: Reading,
  input: Fields,
  locations: unknown,
): string => {
  const found = reading.shows
    .map((field) => textOf(input[field]))
    .find((value) => value !== null);
  if (found !== undefined && found !== null) return found;
  if (Array.isArray(locations)) {
    const firstPath = locations
      .map((one) => textOf(fieldsOf(one).path))
      .find((value) => value !== null);
    if (firstPath !== undefined && firstPath !== null) return firstPath;
  }
  return "";
};

const whatOf = (update: Fields, server: string | null): ItemKind => {
  const name = textOf(update.name);
  const title = textOf(update.title);
  const kind = textOf(update.kind);
  const input = callInput(update);
  const tends = tendToolOf(server, name, title, input);
  if (tends !== null) return { kind: "tool", tool: tends };

  if (name === "call_mcp_tool") {
    const srv = textOf(input.ServerName);
    const tool = textOf(input.ToolName);
    const served =
      srv !== null && tool !== null ? servedName(srv, tool) : (tool ?? name);
    return {
      kind: "call",
      does: "mcp",
      name: served,
      title: servedTitle(served),
      gist: givenWords(fieldsOf(input.Arguments) as Json),
    };
  }
  if (name !== null && name.startsWith("mcp_")) {
    const parts = MCP_OTHER.exec(name);
    const served = parts === null ? name : servedName(parts[1]!, parts[2]!);
    return {
      kind: "call",
      does: "mcp",
      name: served,
      title: servedTitle(served),
      gist: givenWords(input as Json),
    };
  }

  const label = name ?? title ?? kind ?? "tool";
  const reading = readingFor(name, kind);
  if (reading === null)
    return {
      kind: "call",
      does: "other",
      name: label,
      title: title ?? label,
      gist: givenWords(input as Json),
    };
  const gist = gistOf(reading, input, update.locations);
  if (reading.does === "read") return readCall(label, gist);
  return { kind: "call", does: reading.does, name: label, title: label, gist };
};

const inputOf = (update: Fields): readonly ProgramEvent[] => {
  const input = callInput(update);
  return Object.keys(input).length > 0
    ? [
        {
          kind: "tool-input",
          item: itemRef(String(update.toolCallId)),
          input: input as Json,
        },
      ]
    : [];
};

const outputText = (update: Fields): string | null => {
  if (update.content !== undefined && update.content !== null) {
    const text = contentText(update.content);
    if (text !== "") return text;
  }
  if (typeof update.rawOutput === "string") return update.rawOutput;
  const raw = fieldsOf(update.rawOutput);
  return (
    textOf(raw.output) ??
    textOf(raw.combinedOutput) ??
    textOf(raw.combined_output) ??
    textOf(raw.error)
  );
};

const outputOf = (update: Fields): readonly ProgramEvent[] => {
  const text = outputText(update);
  return text === null
    ? []
    : [
        {
          kind: "tool-output",
          item: itemRef(String(update.toolCallId)),
          output: { kind: "whole", text },
        },
      ];
};

const exitCodeOf = (raw: Fields): number | null =>
  numberOf(raw.exit_code) ?? numberOf(raw.exitCode);

const outcomeOf = (update: Fields, line: string): ItemOutcome | null => {
  const raw = fieldsOf(update.rawOutput);
  if (update.status === "failed") {
    const why =
      textOf(raw.error) ??
      outputText(update) ??
      `Antigravity says \`${line}\` failed`;
    return { kind: "failed", why };
  }
  if (update.status !== "completed") return null;
  const exit = exitCodeOf(raw);
  return exit !== null && exit !== 0
    ? { kind: "failed", why: `\`${line}\` exited ${exit}` }
    : { kind: "done" };
};

const closed = (update: Fields, line: string): readonly ProgramEvent[] => {
  const outcome = outcomeOf(update, line);
  return outcome === null
    ? []
    : [
        {
          kind: "item-closed",
          item: itemRef(String(update.toolCallId)),
          outcome,
        },
      ];
};

const diffEdits = (content: unknown): readonly FileEdit[] => {
  if (!Array.isArray(content)) return [];
  return content.flatMap((entry) => {
    const block = fieldsOf(entry);
    if (block.type !== "diff") return [];
    const path = textOf(block.path);
    if (path === null) return [];
    const removed = typeof block.oldText === "string" ? block.oldText : "";
    const added = typeof block.newText === "string" ? block.newText : "";
    return [unnumbered(path, [{ removed, added }])];
  });
};

const editsOf = (update: Fields): readonly ProgramEvent[] => {
  if (update.status !== "completed") return [];
  const edits = diffEdits(update.content);
  return edits.length === 0
    ? []
    : [{ kind: "tool-edits", item: itemRef(String(update.toolCallId)), edits }];
};

const toolCall = (
  update: Fields,
  server: string | null,
): readonly ProgramEvent[] => {
  if (typeof update.toolCallId !== "string" || update.toolCallId === "")
    return [];
  const what = whatOf(update, server);
  return [
    { kind: "item-opened", item: itemRef(update.toolCallId), what },
    ...inputOf(update),
    ...outputOf(update),
    ...editsOf(update),
    ...closed(update, lineOf(what)),
  ];
};

const reshown = (
  update: Fields,
  current: ItemKind | null,
  server: string | null,
): ItemKind | null => {
  if (current !== null && current.kind !== "call") return null;
  const shown = whatOf(update, server);
  const gained =
    shown.kind === "call" &&
    shown.gist !== "" &&
    (current === null ||
      current.gist !== shown.gist ||
      current.does !== shown.does);
  return gained ? shown : null;
};

const labelForUpdate = (
  shown: ItemKind | null,
  current: ItemKind | null,
  update: Fields,
): string => {
  if (shown !== null) return lineOf(shown);
  if (current !== null) return lineOf(current);
  return textOf(update.title) ?? textOf(update.name) ?? "tool";
};

const toolCallUpdate = (
  update: Fields,
  current: ItemKind | null,
  server: string | null,
): readonly ProgramEvent[] => {
  if (typeof update.toolCallId !== "string" || update.toolCallId === "")
    return [];
  const shown = reshown(update, current, server);
  const reopened: readonly ProgramEvent[] =
    shown === null
      ? []
      : [
          {
            kind: "item-opened",
            item: itemRef(update.toolCallId),
            what: shown,
          },
        ];
  const label = labelForUpdate(shown, current, update);
  return [
    ...reopened,
    ...inputOf(update),
    ...outputOf(update),
    ...editsOf(update),
    ...closed(update, label),
  ];
};

export const refusalOf = (
  code: number | null,
  message: string,
): ModelRefusal | null => {
  if (
    code === -32000 ||
    /\b(authentication required|not authenticated|sign in|unauthorized|unauthenticated)\b/i.test(
      message,
    )
  ) {
    return { kind: "signed-out" };
  }
  if (
    /\b(quota|subscription_required|usage limit|exhausted|credits?)\b/i.test(
      message,
    )
  ) {
    return {
      kind: "spent",
      window: WindowName.spelled("usage"),
      resets: null,
      reason: providerReason(message),
    };
  }
  if (
    /\b(429|rate limit|too many requests|resource_exhausted)\b/i.test(message)
  ) {
    return { kind: "rate-limited", resets: null };
  }
  if (/\b(529|overloaded)\b/i.test(message)) {
    return { kind: "overloaded" };
  }
  if (
    /\b(500|502|503|504|internal server error|service unavailable)\b/i.test(
      message,
    )
  ) {
    return { kind: "server-error" };
  }
  return null;
};

const toolCalls = (server: string | null): ToolCalls => ({
  opened: (update) => toolCall(update, server),
  changed: (update, current) => toolCallUpdate(update, current, server),
});

export const translate = translator(toolCalls(null));

export const following = (server: string): Follow => {
  const tools = toolCalls(server);
  return acpFollowing(WHO, {
    read: (frame, open) => {
      const update = updateOf(frame);
      const current =
        update !== null && typeof update.toolCallId === "string"
          ? open(itemRef(update.toolCallId))
          : null;
      return translated(frame, current, tools);
    },
    held: () => [],
    refusal: refusalOf,
  });
};
