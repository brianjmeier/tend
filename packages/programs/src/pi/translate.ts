import {
  CONTEXT_FACT,
  MODEL_FACT,
  tokensOf,
  type Fact,
  type Json,
} from "../../../protocol/src/index";
import { costFact, gaugeOf, modelFact, saidFact, wholePercent } from "../facts";
import {
  countOf,
  fieldsOf,
  filledTextOf,
  isFields,
  listOf,
  numberOf,
  parsed,
  textOf,
  type Fields,
} from "../fields";
import { LAST_REPLY_KEY, pacedBy } from "./pace";
import {
  codeCalls,
  itemOf,
  itemRef,
  shownCall,
  usageIn,
  type CallTable,
  type ItemKind,
  type ItemOutcome,
  type ItemRef,
  type MadeCall,
  type ModelRefusal,
  type ProgramEvent,
} from "../index";
import { tendTool } from "../server";
import { spentBy, type SpentSign, type SpentSigns } from "../spent";
import { pairOf, pairsIn, unnumbered } from "../edits";

export const GATE_SAYS = "Tend's gate";

const DROPPED = ["econnreset", "etimedout", "fetch failed", "socket hang up"];

const startsWithStatus = (error: string, code: string): boolean =>
  error.startsWith(code) && !/^[\p{L}\p{N}_]/u.test(error.slice(code.length));

const statusOf = (error: string): number | null => {
  const digits = error.slice(0, 3);
  return /^\d{3}$/.test(digits) && startsWithStatus(error, digits)
    ? Number(digits)
    : null;
};

export const refusalOf = (
  signs: readonly SpentSign[],
  error: string,
): ModelRefusal | null => {
  const spent = spentBy(signs, error);
  if (spent !== null) return spent;
  const lower = error.toLowerCase();
  if (
    startsWithStatus(error, "401") ||
    lower.startsWith("your authentication token has expired")
  )
    return { kind: "signed-out" };
  if (startsWithStatus(error, "429"))
    return { kind: "rate-limited", resets: null };
  const status = statusOf(error);
  const modelGroup =
    lower.includes("no fallback model group") ||
    (status === 404 && lower.includes("model group"));
  const dropped =
    status === null && DROPPED.some((said) => lower.includes(said));
  if (
    (status !== null && status >= 500 && status < 600) ||
    modelGroup ||
    dropped
  )
    return { kind: "server-error" };
  return error.endsWith("finish_reason: content_filter")
    ? { kind: "content-refused" }
    : null;
};

const endedAs = (said: Fields): ItemOutcome => {
  if (said.stopReason === "aborted") return { kind: "stopped" };
  if (said.stopReason === "error")
    return {
      kind: "failed",
      why: textOf(said.errorMessage) ?? "no reason given",
    };
  return { kind: "done" };
};

const spokenIn = (
  said: Fields,
  item: ItemRef | null,
  words: readonly string[],
  refusal: ModelRefusal | null,
): readonly ProgramEvent[] => {
  if (item === null) return [];
  const opened: ProgramEvent = {
    kind: "item-opened",
    item,
    what: { kind: "message" },
  };
  const closed: ProgramEvent = {
    kind: "item-closed",
    item,
    outcome: endedAs(said),
  };
  if (words.length > 0)
    return [opened, { kind: "text-delta", item, text: words.join("") }, closed];
  return said.stopReason === "error" && refusal === null
    ? [opened, closed]
    : [];
};

const message = (
  signs: readonly SpentSign[],
  said: Fields,
): readonly ProgramEvent[] => {
  if (said.role !== "assistant") return [];
  const words = listOf(said.content).flatMap((block) =>
    fieldsOf(block).type === "text" ? (textOf(fieldsOf(block).text) ?? []) : [],
  );
  const at = countOf(said.timestamp);
  const name = textOf(said.responseId) ?? (at === null ? null : String(at));
  const error = textOf(said.errorMessage);
  const refusal =
    said.stopReason === "error" ? refusalOf(signs, error ?? "") : null;
  const spoken = spokenIn(
    said,
    name === null ? null : itemRef(name),
    words,
    refusal,
  );
  const counted = usageIn(fieldsOf(said.usage), "input", "output");
  return [
    ...spoken,
    ...counted,
    ...(refusal === null
      ? []
      : [{ kind: "model-refused", refusal, said: error } as const]),
  ];
};

export const CALLS: CallTable = [
  ["bash", { does: "shell", gist: "command", gated: "command", absent: null }],
  ["edit", { does: "edit", gist: "path", gated: "path", absent: null }],
  ["write", { does: "write", gist: "path", gated: "path", absent: null }],
  ["read", { does: "read", gist: "path", gated: "path", absent: null }],
  ["grep", { does: "search", gist: "pattern", gated: "path", absent: "." }],
  ["find", { does: "search", gist: "pattern", gated: "path", absent: "." }],
  ["ls", { does: "read", gist: "path", gated: "path", absent: "." }],
  ["codemode", { does: "codemode", gist: "code", gated: "code", absent: null }],
  [
    "tool_code",
    { does: "codemode", gist: "code", gated: "code", absent: null },
  ],
];

const called = (name: string, args: unknown): ItemKind => {
  const tool = tendTool(name);
  if (tool !== null) return { kind: "tool", tool };
  return shownCall(CALLS, name, (args ?? null) as Json);
};

const EDITED = new Set(["edit", "write"]);

const editPath = (frame: Fields): string | null =>
  typeof frame.toolName === "string" && EDITED.has(frame.toolName)
    ? textOf(fieldsOf(frame.args).path)
    : null;

const pairEdits = (item: ItemRef, frame: Fields): readonly ProgramEvent[] => {
  const path = editPath(frame);
  const args = fieldsOf(frame.args);
  const pairs =
    frame.toolName === "write"
      ? [pairOf(args, "", "content")].flatMap((pair) =>
          pair === null ? [] : [pair],
        )
      : Array.isArray(args.edits)
        ? pairsIn(args.edits, "oldText", "newText")
        : [pairOf(args, "oldText", "newText")].flatMap((pair) =>
            pair === null ? [] : [pair],
          );
  if (path === null || pairs === null || pairs.length === 0) return [];
  return [{ kind: "tool-edits", item, edits: [unnumbered(path, pairs)] }];
};

const opened = (frame: Fields): readonly ProgramEvent[] => {
  const id = textOf(frame.toolCallId);
  const name = textOf(frame.toolName);
  if (id === null || name === null) return [];
  const item = itemRef(id);
  const asked: readonly ProgramEvent[] =
    frame.args === undefined
      ? []
      : [{ kind: "tool-input", item, input: frame.args as Json }];
  const what = called(name, frame.args);
  return [
    { kind: "item-opened", item, what },
    ...asked,
    ...codeCalls(item, what, frame.args),
    ...pairEdits(item, frame),
  ];
};

const saidIn = (result: unknown): string =>
  listOf(fieldsOf(result).content)
    .flatMap((block) => textOf(fieldsOf(block).text) ?? [])
    .join("\n");

const progressed = (frame: Fields): readonly ProgramEvent[] => {
  const id = textOf(frame.toolCallId);
  if (id === null) return [];
  return [
    {
      kind: "tool-output",
      item: itemRef(id),
      output: { kind: "whole", text: saidIn(frame.partialResult) },
    },
  ];
};

const outcomeOf = (isError: boolean, said: string): ItemOutcome => {
  if (!isError) return { kind: "done" };
  if (said.startsWith(GATE_SAYS)) return { kind: "blocked", why: said };
  return { kind: "failed", why: said };
};

const closed = (frame: Fields): readonly ProgramEvent[] => {
  const id = textOf(frame.toolCallId);
  if (id === null) return [];
  const said = saidIn(frame.result);
  const item = itemRef(id);
  return [
    { kind: "tool-output", item, output: { kind: "whole", text: said } },
    {
      kind: "item-closed",
      item,
      outcome: outcomeOf(frame.isError === true, said),
    },
  ];
};

const nested = (frame: Fields): boolean =>
  Object.hasOwn(frame, "parentToolCallId");

const TERMINAL_ESCAPES =
  /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[ -/]*[@-~]/g;

const isLines = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((one) => typeof one === "string");

const widget = (frame: Fields): readonly ProgramEvent[] => {
  const key = textOf(frame.widgetKey);
  if (key === null) return [];
  const placement = frame.widgetPlacement === "belowEditor" ? "below" : "above";
  if (frame.widgetLines === undefined)
    return [{ kind: "widget", key, placement, lines: null }];
  if (!isLines(frame.widgetLines)) return [];
  return [
    {
      kind: "widget",
      key,
      placement,
      lines: frame.widgetLines.map((one) => one.replace(TERMINAL_ESCAPES, "")),
    },
  ];
};

export const translating =
  (spent: SpentSigns) =>
  (line: string): readonly ProgramEvent[] => {
    const frame = parsed(line);
    if (frame === null) return [];
    if (frame.type === "extension_ui_request" && frame.method === "setWidget")
      return widget(frame);
    if (frame.type === "agent_start") return [{ kind: "turn-started" }];
    if (frame.type === "agent_settled") return [{ kind: "turn-ended" }];
    if (frame.type === "compaction_start") return [{ kind: "compacting" }];
    if (frame.type === "compaction_end")
      return [
        isFields(frame.result)
          ? { kind: "context-reset", summary: textOf(frame.result.summary) }
          : { kind: "compaction-failed" },
      ];
    if (frame.type === "message_end")
      return message(spent(), fieldsOf(frame.message));
    if (frame.type === "tool_execution_start" && !nested(frame))
      return opened(frame);
    if (frame.type === "tool_execution_update" && !nested(frame))
      return progressed(frame);
    if (frame.type === "tool_execution_end" && !nested(frame))
      return closed(frame);
    return [];
  };

const PART_KINDS: Readonly<Record<string, "message" | "thinking">> = {
  text: "message",
  thinking: "thinking",
};

const partOf = (
  type: string,
): readonly ["message" | "thinking", string] | null => {
  const at = type.lastIndexOf("_");
  const kind = PART_KINDS[type.slice(0, at)];
  return kind === undefined ? null : [kind, type.slice(at + 1)];
};

const isWords = (event: ProgramEvent): boolean =>
  event.kind === "item-opened" &&
  (event.what.kind === "message" || event.what.kind === "thinking");

const HAND_KEY = "hand";

const MODEL_LISTING_KEY = "tend:model-listing";

type Stats = {
  readonly tokens: number | null;
  readonly window: number | null;
  readonly percent: number | null;
  readonly cost: number | null;
  readonly cache: number | null;
};

const NO_STATS: Stats = {
  tokens: null,
  window: null,
  percent: null,
  cost: null,
  cache: null,
};

const statsOf = (data: Fields): Stats => {
  const usage = fieldsOf(data.contextUsage);
  const tokens = fieldsOf(data.tokens);
  const percent = numberOf(usage.percent);
  const cacheRead = numberOf(tokens.cacheRead) ?? 0;
  const read = (numberOf(tokens.input) ?? 0) + cacheRead;
  return {
    tokens: numberOf(usage.tokens),
    window: numberOf(usage.contextWindow),
    percent: percent === null ? null : wholePercent(percent),
    cost: numberOf(data.cost),
    cache: read > 0 ? Math.round((cacheRead / read) * 100) : null,
  };
};

const contextValue = (stats: Stats): string | null => {
  const window = stats.window === null ? "" : tokensOf(stats.window);
  const percent = stats.percent === null ? "" : ` (${stats.percent}%)`;
  if (stats.tokens !== null)
    return `${tokensOf(stats.tokens)}${stats.window === null ? "" : ` / ${window}`}${percent}`;
  if (stats.window !== null) return `window ${window}${percent}`;
  return stats.percent === null ? null : `${stats.percent}%`;
};

const piFacts = (
  model: string | null,
  stats: Stats,
  pace: number | null,
  statuses: ReadonlyMap<string, string>,
): readonly Fact[] => {
  const context = contextValue(stats);
  return [
    ...(model === null ? [] : [modelFact(model)]),
    ...(context === null
      ? []
      : [
          {
            id: CONTEXT_FACT,
            label: "context",
            value: context,
            gauge: gaugeOf(stats.tokens, stats.window, stats.percent),
          },
        ]),
    ...(stats.cost === null ? [] : [costFact(stats.cost)]),
    ...(stats.cache === null
      ? []
      : [saidFact("cache", "cache", `${stats.cache}%`)]),
    ...(pace === null
      ? []
      : [saidFact("outputRate", "Pace", `${Math.round(pace)} tok/s`)]),
    ...[...statuses].map(([key, value]) => saidFact(key, key, value)),
  ];
};

export const STATS_COMMAND = "get_session_stats";

export type Follow = (line: string) => readonly ProgramEvent[];

export const following = (spent: SpentSigns): Follow => {
  const translate = translating(spent);
  let model: string | null = null;
  let stats = NO_STATS;
  let pace: number | null = null;
  const statuses = new Map<string, string>();
  let messages = 0;
  let message = "";
  let streamed = false;
  const parts = new Map<number, ItemRef>();

  const begun = (said: Fields): void => {
    messages += 1;
    const at = countOf(said.timestamp);
    message = at === null ? `message-${messages}` : String(at);
    streamed = false;
    parts.clear();
  };

  const opening = (
    index: number,
    kind: "message" | "thinking",
  ): readonly ProgramEvent[] => {
    if (parts.has(index)) return [];
    const item = itemRef(`${message}.${index}`);
    parts.set(index, item);
    streamed = true;
    return [{ kind: "item-opened", item, what: { kind } }];
  };

  const written = (event: Fields): readonly ProgramEvent[] => {
    const part = partOf(textOf(event.type) ?? "");
    const index = countOf(event.contentIndex) ?? 0;
    if (part === null) return [];
    const [kind, step] = part;
    if (step === "start") return opening(index, kind);
    const item = parts.get(index);
    if (step === "end") {
      parts.delete(index);
      return item === undefined
        ? []
        : [{ kind: "item-closed", item, outcome: { kind: "done" } }];
    }
    const text = textOf(event.delta) ?? "";
    if (step !== "delta" || text === "") return [];
    const opened = opening(index, kind);
    return [...opened, { kind: "text-delta", item: parts.get(index)!, text }];
  };

  const ended = (
    said: Fields,
    read: readonly ProgramEvent[],
  ): readonly ProgramEvent[] => {
    if (!streamed) return read;
    const outcome = endedAs(said);
    const left = [...parts.values()].map((item): ProgramEvent => ({
      kind: "item-closed",
      item,
      outcome,
    }));
    parts.clear();
    const words = new Set(
      read.filter(isWords).flatMap((event) => itemOf(event) ?? []),
    );
    const rest = read.filter(
      (event) => !words.has(itemOf(event) ?? itemRef("")),
    );
    const unsaid =
      left.length === 0 &&
      outcome.kind === "failed" &&
      !rest.some((event) => event.kind === "model-refused");
    const failed = itemRef(`${message}.failed`);
    const told: readonly ProgramEvent[] = unsaid
      ? [
          { kind: "item-opened", item: failed, what: { kind: "message" } },
          { kind: "item-closed", item: failed, outcome },
        ]
      : [];
    return [...left, ...told, ...rest];
  };

  const told = (): readonly ProgramEvent[] => [
    { kind: "facts", facts: piFacts(model, stats, pace, statuses) },
  ];

  const editing = new Map<string, string>();

  const diffed = (
    frame: Fields,
    read: readonly ProgramEvent[],
  ): readonly ProgramEvent[] => {
    const id = textOf(frame.toolCallId) ?? "";
    const path = editing.get(id) ?? null;
    editing.delete(id);
    const diff = textOf(fieldsOf(fieldsOf(frame.result).details).diff);
    if (path === null || diff === null || frame.isError === true) return read;
    return [
      {
        kind: "tool-edits",
        item: itemRef(id),
        edits: [{ kind: "numbered", path, diff }],
      },
      ...read,
    ];
  };

  const toolBegun = (frame: Fields): void => {
    const id = textOf(frame.toolCallId);
    const path = editPath(frame);
    if (id !== null && path !== null && !nested(frame)) editing.set(id, path);
  };

  const inner = new Map<string, readonly MadeCall[]>();

  const innerCalled = (frame: Fields): readonly ProgramEvent[] => {
    const parent = textOf(frame.parentToolCallId);
    const name = textOf(frame.toolName);
    if (parent === null || name === null) return [];
    const calls = [
      ...(inner.get(parent) ?? []),
      { tool: name, given: (frame.args ?? null) as Json },
    ];
    inner.set(parent, calls);
    return [{ kind: "inner-calls", item: itemRef(parent), calls, from: "ran" }];
  };

  const statused = (frame: Fields): readonly ProgramEvent[] => {
    const key = textOf(frame.statusKey) ?? "";
    const text = textOf(frame.statusText);
    if (key === HAND_KEY || key === MODEL_LISTING_KEY || key === MODEL_FACT)
      return [];
    if (key === LAST_REPLY_KEY) {
      const paced = pacedBy(text ?? "");
      if (paced.kind === "unread") return [];
      pace = paced.rate;
      return told();
    }
    if (text === null) statuses.delete(key);
    else statuses.set(key, text.replace(TERMINAL_ESCAPES, ""));
    return told();
  };

  return (line) => {
    const frame = parsed(line);
    if (frame === null) return [];
    if (
      frame.type === "response" &&
      frame.command === STATS_COMMAND &&
      frame.success === true
    ) {
      stats = statsOf(fieldsOf(frame.data));
      return told();
    }
    if (frame.type === "extension_ui_request" && frame.method === "setStatus")
      return statused(frame);
    const said = fieldsOf(frame.message);
    const assistant = said.role === "assistant";
    if (
      assistant &&
      (frame.type === "message_start" || frame.type === "message_end")
    ) {
      const start = frame.type === "message_start";
      if (start) begun(said);
      const events = start ? [] : ended(said, translate(line));
      const name = filledTextOf(said.model);
      if (nested(frame) || name === null || name === model) return events;
      model = name;
      return [...told(), ...events];
    }
    if (frame.type === "message_update")
      return written(fieldsOf(frame.assistantMessageEvent));
    if (frame.type === "tool_execution_start") toolBegun(frame);
    if (frame.type === "tool_execution_start" && nested(frame))
      return innerCalled(frame);
    const read = translate(line);
    if (frame.type === "tool_execution_end" && !nested(frame))
      inner.delete(textOf(frame.toolCallId) ?? "");
    if (frame.type === "tool_execution_end" && !nested(frame))
      return diffed(frame, read);
    return read;
  };
};

export const userStarted = (line: string): boolean => {
  const frame = parsed(line);
  return (
    frame !== null &&
    frame.type === "message_start" &&
    fieldsOf(frame.message).role === "user"
  );
};

export type Answer = {
  readonly id: string;
  readonly success: boolean;
  readonly error: string;
  readonly data: unknown;
};

export const answerOf = (line: string): Answer | null => {
  const frame = parsed(line);
  const id = frame === null ? null : textOf(frame.id);
  if (frame === null || frame.type !== "response" || id === null) return null;
  return {
    id,
    success: frame.success !== false,
    error: textOf(frame.error) ?? "no reason given",
    data: frame.data,
  };
};
