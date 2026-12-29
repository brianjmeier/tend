import { spentBy, type SpentSigns } from "../spent";
import {
  spendingLimit,
  tendTool,
  type At,
  type Fact,
  type Json,
} from "../../../protocol/src/index";
import { stampOf, type Clock } from "../../../world/src/index";
import { listedCommands } from "../commands";
import { pairOf, pairsIn, unnumbered, type Pair } from "../edits";
import { contextFact, costFact, modelFact } from "../facts";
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
import { ASK_USER_QUESTION } from "./asks";
import { watchBackground, type BackgroundWatch } from "./background";
import { CALLS } from "./hook";
import {
  WindowName,
  callsInCode,
  codeCalls,
  olderReset,
  itemOf,
  itemRef,
  mayCompleteCall,
  shownCall,
  providerReason,
  resumeToken,
  usageIn,
  type Interrupt,
  type ItemKind,
  type ItemOutcome,
  type ItemRef,
  type ModelRefusal,
  type ProgramEvent,
} from "../index";

const AGENTS: readonly string[] = ["Task", "Agent"];

const blocksOf = (frame: Fields): readonly Fields[] =>
  listOf(fieldsOf(frame.message).content).filter(isFields);

const said = (content: unknown): string => {
  const plain = textOf(content);
  if (plain !== null) return plain;
  return listOf(content)
    .flatMap((block) => textOf(fieldsOf(block).text) ?? [])
    .join("\n");
};

const compaction = (frame: Fields): readonly ProgramEvent[] => {
  if (frame.subtype === "compact_boundary")
    return [{ kind: "context-reset", summary: null }];
  if (frame.subtype !== "status") return [];
  if (frame.status === "compacting") return [{ kind: "compacting" }];
  if (frame.compact_result === "failed") return [{ kind: "compaction-failed" }];
  return [];
};

const system = (frame: Fields): readonly ProgramEvent[] => {
  const conversation = textOf(frame.session_id);
  if (frame.subtype === "commands_changed")
    return listedCommands(frame.commands);
  if (frame.subtype === "background_tasks_changed")
    return [
      {
        kind: "background",
        work: listOf(frame.tasks).length > 0 ? "running" : "none",
      },
    ];
  if (frame.subtype !== "init" || conversation === null)
    return compaction(frame);
  return [
    { kind: "resumable", token: resumeToken(conversation) },
    ...listedCommands(frame.slash_commands),
  ];
};

export const messageReplayed = (line: string): string | null => {
  const frame = parsed(line);
  return frame !== null && frame.type === "user" && frame.isReplay === true
    ? textOf(frame.uuid)
    : null;
};

export const lifecycle = (line: string) => {
  const frame = parsed(line);
  if (frame?.type !== "command_lifecycle") return null;
  const id = textOf(frame.command_uuid);
  const state = frame.state;
  if (
    id === null ||
    (state !== "started" && state !== "completed" && state !== "cancelled")
  )
    return null;
  return { id, state } as const;
};

export const beginsAnswer = (line: string): boolean => {
  const frame = parsed(line);
  if (frame === null) return false;
  if (typeof frame.parent_tool_use_id === "string") return false;
  if (frame.type === "assistant") return true;
  return (
    frame.type === "stream_event" &&
    fieldsOf(frame.event).type === "message_start"
  );
};

export const isInit = (line: string): boolean => {
  const frame = parsed(line);
  return frame !== null && frame.type === "system" && frame.subtype === "init";
};

export const isResult = (line: string): boolean =>
  parsed(line)?.type === "result";

export const COMMANDS_REQUEST = "tend-commands";

export const commandsAsked = (agents: Fields): string =>
  JSON.stringify({
    type: "control_request",
    request_id: COMMANDS_REQUEST,
    request: {
      subtype: "initialize",
      ...(Object.keys(agents).length === 0 ? {} : { agents }),
    },
  });

export const commandsAnswer = (
  line: string,
): readonly ProgramEvent[] | null => {
  const frame = parsed(line);
  if (frame === null || frame.type !== "control_response") return null;
  const response = fieldsOf(frame.response);
  if (response.request_id !== COMMANDS_REQUEST) return null;
  if (response.subtype !== "success") return [];
  return listedCommands(fieldsOf(response.response).commands);
};

const rejected = (frame: Fields, id: string): boolean =>
  listOf(frame.tool_result_meta).some((meta) => {
    const fields = fieldsOf(meta);
    return (
      fields.id === id &&
      fieldsOf(fields.permission_decision).decision === "reject"
    );
  });

const outcomeOf = (frame: Fields, id: string, block: Fields): ItemOutcome => {
  if (rejected(frame, id)) return { kind: "blocked", why: said(block.content) };
  if (block.is_error === true)
    return { kind: "failed", why: said(block.content) };
  return { kind: "done" };
};

const REPORTED_CALLS = /\n\ntool calls: ([^\n]+?)(?:<\/tool_use_error>)?$/;

const COUNTED = /^(.+) ×(\d+)$/;

const reportedCalls = (
  item: ItemRef,
  output: string,
): readonly ProgramEvent[] => {
  const listed = REPORTED_CALLS.exec(output)?.[1];
  if (listed === undefined) return [];
  const calls = listed.split(", ").flatMap((one) => {
    const counted = COUNTED.exec(one);
    return counted === null
      ? [one]
      : Array.from({ length: Number(counted[2]) }, () => counted[1]!);
  });
  return [
    {
      kind: "inner-calls",
      item,
      calls: calls.map((tool) => ({ tool, given: null })),
      from: "ran",
    },
  ];
};

const hunkOf = (hunk: unknown): string | null => {
  const read = fieldsOf(hunk);
  const counts = [
    read.oldStart,
    read.oldLines,
    read.newStart,
    read.newLines,
  ].map(countOf);
  const lines = listOf(read.lines);
  if (
    counts.some((count) => count === null) ||
    !lines.every((line) => typeof line === "string")
  )
    return null;
  const [oldStart, oldLines, newStart, newLines] = counts;
  return [
    `@@ -${oldStart},${oldLines} +${newStart},${newLines} @@`,
    ...lines,
  ].join("\n");
};

const patched = (
  frame: Fields,
  item: ItemRef,
  block: Fields,
): readonly ProgramEvent[] => {
  const result = fieldsOf(frame.tool_use_result);
  const path = textOf(result.filePath);
  const hunks = listOf(result.structuredPatch).map(hunkOf);
  const one =
    blocksOf(frame).filter((each) => each.type === "tool_result").length === 1;
  if (
    !one ||
    block.is_error === true ||
    path === null ||
    hunks.length === 0 ||
    hunks.some((hunk) => hunk === null)
  )
    return [];
  return [
    {
      kind: "tool-edits",
      item,
      edits: [{ kind: "numbered", path, diff: hunks.join("\n") }],
    },
  ];
};

const closed = (frame: Fields, block: Fields): readonly ProgramEvent[] => {
  const id = textOf(block.tool_use_id);
  if (block.type !== "tool_result" || id === null) return [];
  const item = itemRef(id);
  const output = said(block.content);
  return [
    ...reportedCalls(item, output),
    ...patched(frame, item, block),
    { kind: "tool-output", item, output: { kind: "whole", text: output } },
    { kind: "item-closed", item, outcome: outcomeOf(frame, id, block) },
  ];
};

const user = (frame: Fields): readonly ProgramEvent[] => {
  const results = blocksOf(frame).flatMap((block) => closed(frame, block));
  if (results.length === 0 && frame.isReplay === true)
    return [{ kind: "turn-started" }];
  return results;
};

const what = (name: string, input: Fields, given: unknown): ItemKind => {
  const tool = tendTool(name);
  if (tool !== null) return { kind: "tool", tool };
  if (name === ASK_USER_QUESTION) return { kind: "asked" };
  if (AGENTS.includes(name))
    return {
      kind: "agent",
      name: textOf(input.description) ?? textOf(input.subagent_type) ?? name,
    };
  return shownCall(CALLS, name, (given ?? null) as Json);
};

const EDITS: Readonly<
  Record<string, (input: Fields) => readonly Pair[] | null>
> = {
  Edit: (input) => {
    const pair = pairOf(input, "old_string", "new_string");
    return pair === null ? null : [pair];
  },
  MultiEdit: (input) => pairsIn(input.edits, "old_string", "new_string"),
  Write: (input) => {
    const pair = pairOf(input, "", "content");
    return pair === null ? null : [pair];
  },
};

const editsOf = (
  item: ItemRef,
  name: string,
  input: Fields,
): readonly ProgramEvent[] => {
  const path = textOf(input.file_path);
  const pairs = Object.hasOwn(EDITS, name) ? EDITS[name]!(input) : null;
  return path === null || pairs === null
    ? []
    : [{ kind: "tool-edits", item, edits: [unnumbered(path, pairs)] }];
};

const opened = (block: Fields): readonly ProgramEvent[] => {
  const id = textOf(block.id);
  const name = textOf(block.name);
  if (block.type !== "tool_use" || id === null || name === null) return [];
  const item = itemRef(id);
  const input = fieldsOf(block.input);
  const asked: readonly ProgramEvent[] =
    block.input === undefined
      ? []
      : [{ kind: "tool-input", item, input: block.input as Json }];
  const shown = what(name, input, block.input);
  return [
    { kind: "item-opened", item, what: shown },
    ...asked,
    ...codeCalls(item, shown, block.input),
    ...editsOf(item, name, input),
  ];
};

const spoken = (
  item: ItemRef,
  kind: "message" | "thinking",
  text: string,
): readonly ProgramEvent[] => [
  { kind: "item-opened", item, what: { kind } },
  { kind: "text-delta", item, text },
  { kind: "item-closed", item, outcome: { kind: "done" } },
];

const joined = (
  blocks: readonly Fields[],
  type: string,
  field: string,
): string =>
  blocks
    .flatMap((block) =>
      block.type === type ? (textOf(block[field]) ?? []) : [],
    )
    .join("");

const assistant = (frame: Fields): readonly ProgramEvent[] => {
  const blocks = blocksOf(frame);
  const words = joined(blocks, "text", "text");
  const thought = joined(blocks, "thinking", "thinking");
  const uuid = textOf(frame.uuid);
  const message = textOf(fieldsOf(frame.message).id);
  const thinkingRef = words === "" ? uuid : message;
  const thinking =
    thought === "" || thinkingRef === null
      ? []
      : spoken(itemRef(thinkingRef), "thinking", thought);
  const said =
    words === "" || uuid === null
      ? []
      : spoken(itemRef(uuid), "message", words);
  return [...thinking, ...said, ...blocks.flatMap(opened)];
};

const result = (frame: Fields): readonly ProgramEvent[] => {
  return [
    ...usageIn(fieldsOf(frame.usage), "input_tokens", "output_tokens"),
    { kind: "turn-ended" },
  ];
};

export const translate = (line: string): readonly ProgramEvent[] => {
  const frame = parsed(line);
  if (frame === null) return [];
  if (frame.type === "system") return system(frame);
  if (frame.type === "user") return user(frame);
  if (frame.type === "assistant") return assistant(frame);
  if (frame.type === "result") return result(frame);
  return [];
};

const PART_KINDS: Readonly<Record<string, "message" | "thinking">> = {
  text: "message",
  thinking: "thinking",
};

const DELTA_FIELDS: Readonly<Record<string, string>> = {
  text_delta: "text",
  thinking_delta: "thinking",
};

const isWords = (event: ProgramEvent): boolean =>
  event.kind === "item-opened" &&
  (event.what.kind === "message" || event.what.kind === "thinking");

const UNNAMED = WindowName.spelled("usage");

const LATEST_EPOCH_SECONDS = 8_640_000_000_000;

const EXPIRED_SIGN_IN =
  /\bNot logged in\b|\bLogin expired\b|\bOAuth (?:access )?token (?:has )?(?:been )?(?:revoked|expired)\b|\bOAuth session expired\b|\bAuthentication required · Sign in again\b|\bInvalid bearer token\b/;

const MODEL_MISSING =
  /API Error: 404\b|not_found_error|issue with the selected model|model[\s\S]{0,80}?(?:not found|does not exist|may not exist)/i;

const OVERLOADED = /overloaded_error/;

const UPSTREAM_DOWN = /API Error: 5\d\d\b/;

const THROTTLED =
  /^(?:(?:API Error:\s*)?(?:429\b|Request rejected \(429\))|Too many requests\b|Rate limit exceeded\b)/i;

const LOCAL_ECHO =
  /^\s*<(command-name|local-command-stdout|local-command-stderr|local-command-caveat)>/;

const contextOf = (usage: Fields): number =>
  (countOf(usage.input_tokens) ?? 0) +
  (countOf(usage.cache_creation_input_tokens) ?? 0) +
  (countOf(usage.cache_read_input_tokens) ?? 0);

const CACHE_KEPT_MS: readonly (readonly [string, number])[] = [
  ["ephemeral_5m_input_tokens", 5 * 60_000],
  ["ephemeral_1h_input_tokens", 60 * 60_000],
];

const cacheKept = (usage: Fields): readonly ProgramEvent[] => {
  if (usage.cache_creation === undefined) return [];
  const made = fieldsOf(usage.cache_creation);
  return [
    {
      kind: "cache-kept",
      forMs:
        CACHE_KEPT_MS.find(([field]) => (countOf(made[field]) ?? 0) > 0)?.[1] ??
        null,
    },
  ];
};

const resetOf = (seconds: number | null): At | null =>
  seconds === null || Math.abs(seconds) > LATEST_EPOCH_SECONDS
    ? null
    : stampOf(seconds * 1000);

const windowOf = (said: unknown): WindowName => {
  const named = typeof said === "string" ? WindowName.parse(said) : null;
  return named === null || named.kind === "refused" ? UNNAMED : named.id;
};

const troubleOf = (error: unknown, text: string): ModelRefusal | null => {
  if (error === "authentication_failed" || EXPIRED_SIGN_IN.test(text))
    return { kind: "signed-out" };
  if (MODEL_MISSING.test(text)) return { kind: "server-error" };
  if (OVERLOADED.test(text)) return { kind: "overloaded" };
  if (error === "server_error" || UPSTREAM_DOWN.test(text))
    return { kind: "server-error" };
  return null;
};

const PRIORITY = {
  "content-refused": 0,
  "server-error": 1,
  overloaded: 1,
  "rate-limited": 2,
  spent: 3,
  "spend-limit": 4,
  "signed-out": 5,
} as const satisfies Record<ModelRefusal["kind"], number>;

const priorityOf = (refusal: ModelRefusal): number =>
  refusal.kind === "spent" && spendingLimit(refusal.window, refusal.reason)
    ? PRIORITY["spend-limit"]
    : PRIORITY[refusal.kind];

const errorText = (frame: Fields): string =>
  said(fieldsOf(frame.message).content) || (textOf(frame.error) ?? "");

const failedResultTexts = (frame: Fields): readonly string[] => {
  if (
    frame.is_error !== true ||
    frame.subtype === "success" ||
    (textOf(frame.terminal_reason) ?? "").startsWith("aborted")
  )
    return [];
  const messages = [...listOf(frame.errors), frame.result].flatMap(
    (error) => filledTextOf(error) ?? [],
  );
  return messages.length > 0 ? messages : [""];
};

const isSummary = (frame: Fields): boolean => {
  const content = fieldsOf(frame.message).content;
  return (
    frame.type === "user" &&
    typeof content === "string" &&
    !LOCAL_ECHO.test(content)
  );
};

const CODE_BEGINS = /"code"\s*:\s*"/;

const escapeWidth = (text: string, at: number): number =>
  text[at + 1] === "u" ? 6 : 2;

const stringSoFar = (text: string): string => {
  let end = 0;
  while (end < text.length && text[end] !== '"') {
    const width = text[end] === "\\" ? escapeWidth(text, end) : 1;
    if (end + width > text.length) break;
    end += width;
  }
  return text.slice(0, end);
};

type Writing = {
  readonly item: ItemRef;
  pending: string | null;
  code: string | null;
  calls: string;
};

const nextCode = (written: Writing, piece: string): string | null => {
  if (written.pending === null) return null;
  written.pending += piece;
  if (written.code === null) {
    const begins = CODE_BEGINS.exec(written.pending);
    if (begins === null) return null;
    written.pending = written.pending.slice(begins.index + begins[0].length);
  }
  const part = stringSoFar(written.pending);
  const rest = written.pending.slice(part.length);
  written.pending = rest.startsWith('"') ? null : rest;
  try {
    return textOf(JSON.parse(`"${part}"`));
  } catch {
    written.pending = null;
    return null;
  }
};

export type Follow = {
  (line: string): readonly ProgramEvent[];
  readonly background: BackgroundWatch;
};

export const following = (
  spent: SpentSigns,
  clock: Pick<Clock, "now">,
): Follow => {
  const background = watchBackground();
  let message: string | null = null;
  const streamed = new Set<string>();
  const parts = new Map<number, ItemRef>();
  const writing = new Map<number, Writing>();
  const windows = new Map<string, number>();
  let tokens: number | null = null;
  let model: string | null = null;
  let pending: Extract<ProgramEvent, { kind: "model-refused" }> | null = null;
  let boundary = false;

  const counted = (usage: Fields): void => {
    const context = contextOf(usage);
    if (context > 0) tokens = context;
  };

  const reported = (said: Fields): readonly ProgramEvent[] => {
    const name = filledTextOf(said.model);
    if (name === null || name === "<synthetic>" || name === model) return [];
    model = name;
    return [{ kind: "facts", facts: [modelFact(name)] }];
  };

  const factsOf = (cost: number | null): readonly Fact[] => {
    const window = model === null ? null : (windows.get(model) ?? null);
    const counts = [
      ...(tokens === null ? [] : [contextFact(tokens, window)]),
      ...(cost === null ? [] : [costFact(cost)]),
    ];
    return model === null || counts.length === 0
      ? counts
      : [modelFact(model), ...counts];
  };

  const refuse = (refusal: ModelRefusal, said: string | null): void => {
    if (pending !== null && priorityOf(pending.refusal) > priorityOf(refusal))
      return;
    pending = { kind: "model-refused", refusal, said };
  };

  const limited = (frame: Fields): readonly ProgramEvent[] => {
    const info = fieldsOf(frame.rate_limit_info);
    const window = windowOf(info.rateLimitType);
    const resets = resetOf(numberOf(info.resetsAt));
    if (resets !== null && Date.parse(resets) <= clock.now()) return [];
    const usage = { window, resets };
    const prior = pending?.refusal;
    const quota = prior?.kind === "spent" ? prior : null;
    if (quota?.window === window && olderReset(resets, quota.resets)) return [];
    if (info.status === "rejected") {
      const same =
        quota !== null && (quota.window === UNNAMED || quota.window === window);
      refuse(
        { kind: "spent", ...usage, reason: same ? quota.reason : null },
        same ? (pending?.said ?? null) : null,
      );
      return [];
    }
    if (prior !== undefined && priorityOf(prior) > PRIORITY.spent) return [];
    if (info.status !== "allowed" && info.status !== "allowed_warning")
      return [];
    const utilization = numberOf(info.utilization);
    if (
      info.isUsingOverage === true ||
      (utilization !== null && (utilization < 0 || utilization >= 1))
    )
      return [];
    if (window === UNNAMED) return [];
    if (quota?.window === window) pending = null;
    return info.status === "allowed_warning" && utilization !== null
      ? [{ kind: "limit-warning", ...usage, utilization }]
      : [{ kind: "limit-allowed", ...usage }];
  };

  const erred = (frame: Fields, text: string): boolean => {
    const trouble = troubleOf(frame.error, text);
    if (trouble?.kind === "signed-out") {
      refuse(trouble, null);
      return true;
    }
    const signed = spentBy(spent(), text);
    const said = text.trim() || null;
    if (signed !== null) refuse(signed, said);
    else if (THROTTLED.test(text.trim()))
      refuse({ kind: "rate-limited", resets: null }, said);
    else if (frame.error === "rate_limit") {
      const prior = pending?.refusal;
      const quota =
        prior?.kind === "spent" && priorityOf(prior) === PRIORITY.spent
          ? prior
          : null;
      refuse(
        {
          kind: "spent",
          window: quota?.window ?? UNNAMED,
          resets: quota?.resets ?? null,
          reason: providerReason(text),
        },
        said,
      );
    } else if (
      /^(?:Error during compaction: )?You've hit your individual spend limit\b/.test(
        text.trim(),
      )
    ) {
      refuse({ kind: "spend-limit" }, said);
    } else if (trouble !== null && frame.type === "assistant") {
      refuse(trouble, null);
    } else return false;
    return true;
  };

  const ending = (
    frame: Fields,
    read: readonly ProgramEvent[],
  ): readonly ProgramEvent[] => {
    const refusal = pending?.refusal;
    if (refusal?.kind === "spent") {
      const expired =
        refusal.resets !== null && Date.parse(refusal.resets) <= clock.now();
      const answered =
        pending?.said === null &&
        frame.subtype === "success" &&
        frame.is_error === false &&
        frame.stop_reason === "end_turn" &&
        filledTextOf(frame.result) !== null;
      if (expired || answered) pending = null;
    }
    for (const failed of failedResultTexts(frame)) erred(frame, failed);
    if (frame.stop_reason === "refusal")
      refuse({ kind: "content-refused" }, null);
    for (const [named, usage] of Object.entries(fieldsOf(frame.modelUsage))) {
      const window = countOf(fieldsOf(usage).contextWindow);
      if (window !== null) windows.set(named, window);
    }
    const facts = factsOf(numberOf(frame.total_cost_usd));
    const refused = pending === null ? [] : [pending];
    pending = null;
    return [
      ...read.filter((event) => event.kind !== "turn-ended"),
      ...(facts.length === 0 ? [] : [{ kind: "facts", facts } as const]),
      ...refused,
      { kind: "turn-ended" },
    ];
  };

  const programStarted = (
    index: number,
    block: Fields,
  ): readonly ProgramEvent[] => {
    const id = textOf(block.id);
    const name = textOf(block.name);
    if (id === null || name === null) return [];
    const shown = what(name, {}, {});
    if (shown.kind !== "call" || shown.does !== "codemode") return [];
    const item = itemRef(id);
    writing.set(index, { item, pending: "", code: null, calls: "[]" });
    return [{ kind: "item-opened", item, what: shown }];
  };

  const programGrown = (
    index: number,
    delta: Fields,
  ): readonly ProgramEvent[] => {
    const written = writing.get(index);
    const piece = textOf(delta.partial_json);
    if (written === undefined || piece === null) return [];
    const added = nextCode(written, piece);
    if (added === null) return [];
    const first = written.code === null;
    const code = (written.code ?? "") + added;
    written.code = code;
    const events: ProgramEvent[] = [];
    if (first || added.includes("\n"))
      events.push({ kind: "tool-input", item: written.item, input: { code } });
    if (!mayCompleteCall(added)) return events;
    const calls = callsInCode(code);
    const said = JSON.stringify(calls);
    if (said !== written.calls)
      events.push({
        kind: "inner-calls",
        item: written.item,
        calls,
        from: "code",
      });
    written.calls = said;
    return events;
  };

  const started = (index: number, block: Fields): readonly ProgramEvent[] => {
    if (block.type === "tool_use") return programStarted(index, block);
    const kind = PART_KINDS[textOf(block.type) ?? ""];
    if (kind === undefined || message === null) return [];
    const item = itemRef(`${message}.${index}`);
    parts.set(index, item);
    const first = textOf(block.text) ?? textOf(block.thinking) ?? "";
    return [
      { kind: "item-opened", item, what: { kind } },
      ...(first === ""
        ? []
        : [{ kind: "text-delta", item, text: first } as const]),
    ];
  };

  const grown = (index: number, delta: Fields): readonly ProgramEvent[] => {
    if (delta.type === "input_json_delta") return programGrown(index, delta);
    const item = parts.get(index);
    const field = DELTA_FIELDS[textOf(delta.type) ?? ""];
    const text = field === undefined ? null : textOf(delta[field]);
    return item === undefined || text === null || text === ""
      ? []
      : [{ kind: "text-delta", item, text }];
  };

  const stopped = (index: number): readonly ProgramEvent[] => {
    writing.delete(index);
    const item = parts.get(index);
    if (item === undefined) return [];
    parts.delete(index);
    return [{ kind: "item-closed", item, outcome: { kind: "done" } }];
  };

  const stream = (event: Fields): readonly ProgramEvent[] => {
    const index = countOf(event.index);
    if (event.type === "message_delta") counted(fieldsOf(event.usage));
    if (event.type === "message_start") {
      const started = fieldsOf(event.message);
      if (started.model !== "<synthetic>") pending = null;
      const usage = fieldsOf(started.usage);
      counted(usage);
      message = textOf(started.id);
      if (message !== null) streamed.add(message);
      parts.clear();
      writing.clear();
      return [...reported(started), ...cacheKept(usage)];
    }
    if (index === null) return [];
    if (event.type === "content_block_start")
      return started(index, fieldsOf(event.content_block));
    if (event.type === "content_block_delta")
      return grown(index, fieldsOf(event.delta));
    if (event.type === "content_block_stop") return stopped(index);
    return [];
  };

  const heard = (frame: Fields, line: string): readonly ProgramEvent[] => {
    const current =
      typeof frame.parent_tool_use_id !== "string" && frame.isReplay !== true;
    if (frame.type === "stream_event")
      return current ? stream(fieldsOf(frame.event)) : [];
    if (
      !current &&
      (frame.type === "rate_limit_event" || frame.type === "result")
    )
      return [];
    if (frame.type === "rate_limit_event") return limited(frame);
    if (
      current &&
      frame.type === "system" &&
      frame.compact_result === "failed"
    ) {
      const error = textOf(frame.compact_error);
      if (error !== null) erred(frame, error);
    }
    const failed =
      frame.type === "assistant" &&
      (frame.is_api_error_message === true || typeof frame.error === "string");
    const refusing = current && failed && erred(frame, errorText(frame));
    const read = translate(line);
    if (frame.type === "result") return ending(frame, read);
    if (frame.type !== "assistant") return read;
    const assistant = fieldsOf(frame.message);
    const id = textOf(assistant.id);
    const replay = id !== null && streamed.has(id);
    const name = filledTextOf(assistant.model);
    if (
      current &&
      !failed &&
      !replay &&
      name !== null &&
      name !== "<synthetic>"
    )
      pending = null;
    const report =
      failed || !current || (replay && id !== message)
        ? []
        : reported(assistant);
    if (!replay && !refusing) return [...report, ...read];
    const said = new Set(
      read.filter(isWords).flatMap((event) => itemOf(event) ?? []),
    );
    return [
      ...report,
      ...read.filter((event) => !said.has(itemOf(event) ?? itemRef(""))),
    ];
  };

  const follow = (line: string): readonly ProgramEvent[] => {
    const frame = parsed(line);
    if (frame === null) return [];
    const after = boundary;
    boundary = false;
    if (after && isSummary(frame))
      return [
        {
          kind: "context-reset",
          summary: textOf(fieldsOf(frame.message).content),
        },
      ];
    const read = background.read(frame, heard(frame, line));
    boundary = read.some((event) => event.kind === "context-reset");
    const told: readonly ProgramEvent[] = after
      ? [{ kind: "context-reset", summary: null }]
      : [];
    return [...told, ...read.filter((event) => event.kind !== "context-reset")];
  };
  return Object.assign(follow, { background });
};

export type StopAnswer = {
  readonly request: string;
  readonly interrupt: Interrupt;
};

export const stopAnswer = (line: string): StopAnswer | null => {
  const frame = parsed(line);
  if (frame === null || frame.type !== "control_response") return null;
  const response = fieldsOf(frame.response);
  const request = textOf(response.request_id);
  if (request === null) return null;
  if (response.subtype === "success")
    return { request, interrupt: { kind: "accepted" } };
  const why = textOf(response.error) ?? "no reason given";
  return {
    request,
    interrupt: {
      kind: "refused",
      why: `Claude Code would not interrupt its turn: ${why}`,
    },
  };
};
