import { TENDS_SERVER, type Json } from "../../../protocol/src/index";
import {
  contentText,
  declinedWords,
  following as acpFollowing,
  lineOf,
  translated,
  translator,
  updateOf,
  type Follow,
  type ToolCalls,
} from "../acp/translate";
import { pairOf, unnumbered } from "../edits";
import { fieldsOf, isFields, numberOf, textOf, type Fields } from "../fields";
import {
  callsInCode,
  codeCalls,
  givenWords,
  itemRef,
  readCall,
  type ItemKind,
  type ItemOutcome,
  type ItemRef,
  type MadeCall,
  type ProgramEvent,
} from "../index";
import { CALLS, type Reading } from "./hook";
import { WHO } from "./models";

export const DECLINED = declinedWords(WHO);

const TENDS = new RegExp(`^${TENDS_SERVER}[._](.+)$`);

export const tendTool = (name: string): string | null =>
  TENDS.exec(name)?.[1] ?? null;

const commandOf = (update: Fields): string | null => {
  const input = fieldsOf(update.rawInput);
  return textOf(input.command) ?? textOf(input.cmd);
};

const readingOf = (update: Fields): Reading | null => {
  const kind = textOf(update.kind) ?? "";
  return Object.hasOwn(CALLS, kind) ? CALLS[kind]! : null;
};

const gistOf = (reading: Reading, update: Fields): string | null =>
  reading.shows
    .map((field) => textOf(fieldsOf(update.rawInput)[field]))
    .find((value) => value !== null) ?? null;

const SKILL = "skill";

const WRITE = "write";

const shownBy = (update: Fields, name: string): ItemKind => {
  if (name === SKILL)
    return {
      kind: "call",
      does: "skill",
      name,
      title: name,
      gist: textOf(fieldsOf(update.rawInput).name) ?? "",
    };
  const reading = readingOf(update);
  if (reading !== null && reading.does === "read")
    return readCall(name, gistOf(reading, update) ?? "");
  if (reading === null)
    return {
      kind: "call",
      does: "other",
      name,
      title: name,
      gist: givenWords(fieldsOf(update.rawInput) as Json),
    };
  return {
    kind: "call",
    does: name === WRITE ? "write" : reading.does,
    name,
    title: name,
    gist: gistOf(reading, update) ?? "",
  };
};

const reshown = (
  update: Fields,
  title: string | null,
  current: ItemKind | null,
): ItemKind | null => {
  if (
    current !== null &&
    (current.kind !== "call" || current.does === "codemode")
  )
    return null;
  const shown = shownBy(
    update,
    title ?? current?.name ?? textOf(update.kind) ?? "tool",
  );
  const gained =
    shown.kind === "call" &&
    shown.gist !== "" &&
    (current === null ||
      current.gist !== shown.gist ||
      current.does !== shown.does);
  return gained ? shown : null;
};

const singleCodeCall = (
  update: Fields,
): { readonly tool: string; readonly input: Json | null } | null => {
  const calls = fieldsOf(fieldsOf(update.rawOutput).metadata).toolCalls;
  if (Array.isArray(calls) && calls.length === 1) {
    const first = fieldsOf(calls[0]);
    const named = textOf(first.tool);
    const tool = named === null ? null : tendTool(named);
    if (tool !== null)
      return {
        tool,
        input: isFields(first.input) ? (first.input as Json) : null,
      };
  }
  const code = textOf(fieldsOf(update.rawInput).code);
  if (code === null) return null;
  const found = [
    ...new Set(
      callsInCode(code)
        .map((call) => tendTool(call.tool))
        .filter((one): one is string => one !== null),
    ),
  ];
  return found.length === 1 ? { tool: found[0]!, input: null } : null;
};

const ranTool = (call: MadeCall): MadeCall => ({
  ...call,
  tool: tendTool(call.tool) ?? call.tool,
});

const reportedCall = (one: unknown): readonly MadeCall[] => {
  const call = fieldsOf(one);
  const tool = textOf(call.tool);
  return tool === null
    ? []
    : [{ tool, given: isFields(call.input) ? (call.input as Json) : null }];
};

const ranCalls = (
  item: ItemRef,
  what: ItemKind,
  update: Fields,
): readonly ProgramEvent[] => {
  if (what.kind !== "call" || what.does !== "codemode") return [];
  const reported = fieldsOf(fieldsOf(update.rawOutput).metadata).toolCalls;
  if (Array.isArray(reported))
    return [
      {
        kind: "inner-calls",
        item,
        calls: reported.flatMap(reportedCall).map(ranTool),
        from: "ran",
      },
    ];
  return codeCalls(item, what, update.rawInput).map((event) =>
    event.kind === "inner-calls"
      ? { ...event, calls: event.calls.map(ranTool) }
      : event,
  );
};

const isPendingExecute = (update: Fields): boolean =>
  update.status === "pending" &&
  update.kind === "other" &&
  textOf(update.title) === "execute" &&
  (!isFields(update.rawInput) || Object.keys(update.rawInput).length === 0);

const whatOf = (update: Fields): ItemKind => {
  const title = textOf(update.title);
  const tends = title === null ? null : tendTool(title);
  if (tends !== null) return { kind: "tool", tool: tends };
  return shownBy(update, title ?? textOf(update.kind) ?? "tool");
};

const inputOf = (update: Fields): readonly ProgramEvent[] => {
  const input = update.rawInput;
  return isFields(input) && Object.keys(input).length > 0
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
  if (update.content !== undefined && update.content !== null)
    return contentText(update.content);
  const raw = fieldsOf(update.rawOutput);
  return textOf(raw.output) ?? textOf(raw.error);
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

const outcomeOf = (update: Fields, line: string): ItemOutcome | null => {
  const raw = fieldsOf(update.rawOutput);
  const meta = fieldsOf(raw.metadata);
  if (update.status === "failed") {
    if (meta.interrupted === true) return { kind: "stopped" };
    return {
      kind: "failed",
      why:
        textOf(raw.error) ??
        (outputText(update) || `OpenCode says \`${line}\` failed`),
    };
  }
  if (update.status !== "completed") return null;
  if (
    meta.interrupted === true ||
    (meta.exit === null &&
      (outputText(update) ?? "").includes("User aborted the command"))
  )
    return { kind: "stopped" };
  const exit = numberOf(meta.exit) ?? numberOf(meta.exitCode);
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

const editsOf = (update: Fields): readonly ProgramEvent[] => {
  if (update.status !== "completed") return [];
  const input = fieldsOf(update.rawInput);
  const meta = fieldsOf(fieldsOf(update.rawOutput).metadata);
  const path = textOf(input.filePath) ?? textOf(meta.filepath);
  if (path === null) return [];
  const item = itemRef(String(update.toolCallId));
  const diff = textOf(meta.diff);
  if (diff !== null)
    return [
      { kind: "tool-edits", item, edits: [{ kind: "numbered", path, diff }] },
    ];
  const pair = pairOf(input, "", "content");
  return pair === null
    ? []
    : [{ kind: "tool-edits", item, edits: [unnumbered(path, [pair])] }];
};

const toolCall = (update: Fields): readonly ProgramEvent[] => {
  if (typeof update.toolCallId !== "string" || update.toolCallId === "")
    return [];
  const what = whatOf(update);
  return [
    { kind: "item-opened", item: itemRef(update.toolCallId), what },
    ...inputOf(update),
    ...outputOf(update),
    ...editsOf(update),
    ...closed(update, lineOf(what)),
  ];
};

const toolCallUpdate = (
  update: Fields,
  current: ItemKind | null,
): readonly ProgramEvent[] => {
  if (typeof update.toolCallId !== "string" || update.toolCallId === "")
    return [];
  const command = update.kind === "execute" ? commandOf(update) : null;
  const title = textOf(update.title);
  const shown = reshown(update, title, current);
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
  return [
    ...reopened,
    ...inputOf(update),
    ...outputOf(update),
    ...editsOf(update),
    ...closed(
      update,
      command ?? title ?? (current === null ? null : lineOf(current)) ?? "tool",
    ),
  ];
};

const toolCalls: ToolCalls = { opened: toolCall, changed: toolCallUpdate };

export const translate = translator(toolCalls);

export const following = (): Follow => {
  const deferred = new Map<ItemRef, Fields>();
  let compactionSummary = "";

  const held = (): readonly ProgramEvent[] => {
    const events = [...deferred.values()].flatMap(toolCall);
    deferred.clear();
    return events;
  };

  const resolveDeferred = (
    item: ItemRef,
    update: Fields,
  ): readonly ProgramEvent[] => {
    deferred.delete(item);
    const code = singleCodeCall(update);
    const what: ItemKind =
      code === null
        ? {
            kind: "call",
            does: "codemode",
            name: "execute",
            title: "execute",
            gist: textOf(fieldsOf(update.rawInput).code) ?? "",
          }
        : { kind: "tool", tool: code.tool };
    const input: readonly ProgramEvent[] =
      code !== null && code.input !== null
        ? [{ kind: "tool-input", item, input: code.input }]
        : inputOf(update);
    return [
      { kind: "item-opened", item, what },
      ...input,
      ...ranCalls(item, what, update),
      ...outputOf(update),
      ...closed(update, lineOf(what)),
    ];
  };

  const read = (
    frame: Fields,
    open: (item: ItemRef) => ItemKind | null,
  ): readonly ProgramEvent[] => {
    const update = updateOf(frame);
    if (update === null) return translated(frame, null, toolCalls);
    const kind = textOf(update.sessionUpdate) ?? "";
    if (kind === "compaction_summary_chunk") {
      compactionSummary += textOf(fieldsOf(update.content).text) ?? "";
      return [];
    }
    if (kind === "compaction_update") {
      const status = textOf(update.status);
      if (status === "in_progress") compactionSummary = "";
      if (status === "completed") {
        const text =
          contentText(update.summary).trim() || compactionSummary.trim();
        compactionSummary = "";
        return [{ kind: "context-reset", summary: text === "" ? null : text }];
      }
      if (status === "failed" || status === "cancelled") {
        compactionSummary = "";
        return [{ kind: "compaction-failed" }];
      }
    }
    if (
      kind === "tool_call" &&
      typeof update.toolCallId === "string" &&
      update.toolCallId !== "" &&
      isPendingExecute(update)
    ) {
      deferred.set(itemRef(update.toolCallId), update);
      return [];
    }
    if (
      kind === "tool_call_update" &&
      typeof update.toolCallId === "string" &&
      update.toolCallId !== ""
    ) {
      const item = itemRef(update.toolCallId);
      if (deferred.has(item)) return resolveDeferred(item, update);
      const current = open(item);
      const code = current?.kind === "tool" ? singleCodeCall(update) : null;
      const base = [
        ...(current === null ? [] : ranCalls(item, current, update)),
        ...toolCallUpdate(update, current),
      ];
      if (code === null || code.input === null) return base;
      return [{ kind: "tool-input", item, input: code.input }, ...base];
    }
    return translated(frame, null, toolCalls);
  };

  return acpFollowing(WHO, { read, held, refusal: () => null });
};
