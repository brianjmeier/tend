import { listedCommands } from "../commands";
import { amountOf, contextFact, saidFact } from "../facts";
import {
  fieldsOf,
  isFields,
  numberOf,
  parsed,
  textOf,
  type Fields,
} from "../fields";
import {
  itemRef,
  usageIn,
  type ItemKind,
  type ItemRef,
  type ModelRefusal,
  type ProgramEvent,
} from "../index";

const UNNAMED = "unnamed";

export const declinedWords = (who: string): string =>
  `Tend's gate declined ${who}'s ask for it`;

export const contentText = (content: unknown): string => {
  if (typeof content === "string") return content;
  if (Array.isArray(content))
    return content
      .map(contentText)
      .filter((text) => text !== "")
      .join("\n");
  const block = fieldsOf(content);
  if (block.type === "text") return textOf(block.text) ?? "";
  if (block.type === "content") return contentText(block.content);
  if (block.type === "diff")
    return `${textOf(block.path) ?? ""}\n${textOf(block.newText) ?? ""}`;
  return "";
};

const WORDS: Readonly<Record<string, "message" | "thinking">> = {
  agent_message_chunk: "message",
  agent_thought_chunk: "thinking",
};

const wordsRef = (
  messageId: string | null,
  kind: "message" | "thinking",
): ItemRef => itemRef(`${messageId ?? UNNAMED}.${kind}`);

const chunk = (
  update: Fields,
  kind: "message" | "thinking",
): readonly ProgramEvent[] => {
  const content = fieldsOf(update.content);
  if (content.type !== "text") return [];
  const item = wordsRef(textOf(update.messageId), kind);
  const text = textOf(content.text) ?? "";
  const opened: ProgramEvent = { kind: "item-opened", item, what: { kind } };
  return text === "" ? [opened] : [opened, { kind: "text-delta", item, text }];
};

export const lineOf = (what: ItemKind): string => {
  if (what.kind === "call") return what.gist === "" ? what.name : what.gist;
  if (what.kind === "tool") return what.tool;
  return what.kind;
};

const DOLLARS = "USD";

const used = (update: Fields): readonly ProgramEvent[] => {
  const tokens = numberOf(update.used);
  const size = numberOf(update.size);
  if (tokens === null || size === null) return [];
  const cost = fieldsOf(update.cost);
  const amount = numberOf(cost.amount);
  const currency = textOf(cost.currency);
  const sign = currency === null || currency === DOLLARS ? "$" : `${currency} `;
  const costs =
    amount === null || amount <= 0
      ? []
      : [saidFact("cost", "cost", `${sign}${amountOf(amount)}`)];
  return [{ kind: "facts", facts: [contextFact(tokens, size), ...costs] }];
};

const compactionOf = (update: Fields): readonly ProgramEvent[] => {
  const status = textOf(update.status);
  if (status === "in_progress") return [{ kind: "compacting" }];
  if (status === "completed") {
    const text = contentText(update.summary).trim();
    return [{ kind: "context-reset", summary: text === "" ? null : text }];
  }
  if (status === "failed" || status === "cancelled")
    return [{ kind: "compaction-failed" }];
  return [];
};

export type ToolCalls = {
  opened(update: Fields): readonly ProgramEvent[];
  changed(update: Fields, current: ItemKind | null): readonly ProgramEvent[];
};

export const updateOf = (frame: Fields): Fields | null =>
  frame.method === "session/update" && !Object.hasOwn(frame, "id")
    ? fieldsOf(fieldsOf(frame.params).update)
    : null;

const updated = (
  update: Fields,
  current: ItemKind | null,
  tools: ToolCalls,
): readonly ProgramEvent[] => {
  const kind = textOf(update.sessionUpdate) ?? "";
  if (kind === "usage_update") return used(update);
  if (kind === "compaction_update") return compactionOf(update);
  const words = Object.hasOwn(WORDS, kind) ? WORDS[kind]! : null;
  if (words !== null) return chunk(update, words);
  if (kind === "tool_call") return tools.opened(update);
  if (kind === "tool_call_update") return tools.changed(update, current);
  if (kind === "available_commands_update")
    return listedCommands(update.availableCommands);
  return [];
};

const answered = (result: Fields): readonly ProgramEvent[] => {
  if (typeof result.stopReason !== "string") return [];
  const usage = usageIn(fieldsOf(result.usage), "inputTokens", "outputTokens");
  const refused: readonly ProgramEvent[] =
    result.stopReason === "refusal"
      ? [
          {
            kind: "model-refused",
            refusal: { kind: "content-refused" },
            said: null,
          },
        ]
      : [];
  return [...usage, ...refused, { kind: "turn-ended" }];
};

export const translated = (
  frame: Fields,
  current: ItemKind | null,
  tools: ToolCalls,
): readonly ProgramEvent[] => {
  const update = updateOf(frame);
  if (update !== null) return updated(update, current, tools);
  if (
    frame.method === undefined &&
    Object.hasOwn(frame, "id") &&
    isFields(frame.result)
  )
    return answered(frame.result);
  return [];
};

export const translator =
  (tools: ToolCalls) =>
  (line: string): readonly ProgramEvent[] => {
    const frame = parsed(line);
    return frame === null ? [] : translated(frame, null, tools);
  };

export type Reader = {
  read(
    frame: Fields,
    open: (item: ItemRef) => ItemKind | null,
  ): readonly ProgramEvent[];
  held(): readonly ProgramEvent[];
  refusal(code: number | null, why: string): ModelRefusal | null;
};

export type Follow = {
  heard(line: string): readonly ProgramEvent[];
  turnStarted(): void;
  declined(toolCall: string): void;
  failedTurn(code: number | null, why: string): readonly ProgramEvent[];
};

const isWords = (what: ItemKind): boolean =>
  what.kind === "message" || what.kind === "thinking";

export const following = (who: string, reader: Reader): Follow => {
  const open = new Map<ItemRef, ItemKind>();
  const declined = new Set<string>();
  const declinedWhy = declinedWords(who);
  let turn = 0;

  const named = (item: ItemRef): ItemRef =>
    item.startsWith(`${UNNAMED}.`)
      ? itemRef(`turn-${turn}${item.slice(UNNAMED.length)}`)
      : item;

  const renamed = (event: ProgramEvent): ProgramEvent => {
    if (
      event.kind === "item-opened" ||
      event.kind === "text-delta" ||
      event.kind === "tool-input" ||
      event.kind === "tool-output" ||
      event.kind === "tool-edits"
    ) {
      return { ...event, item: named(event.item) };
    }
    if (event.kind !== "item-closed") return event;
    const blocked =
      (event.outcome.kind === "failed" || event.outcome.kind === "done") &&
      declined.has(event.item);
    return {
      ...event,
      item: named(event.item),
      outcome: blocked ? { kind: "blocked", why: declinedWhy } : event.outcome,
    };
  };

  const closing = (stopped: boolean): readonly ProgramEvent[] =>
    [...open.entries()].flatMap(([item, what]): ProgramEvent[] => {
      if (stopped)
        return [{ kind: "item-closed", item, outcome: { kind: "stopped" } }];
      return isWords(what)
        ? [{ kind: "item-closed", item, outcome: { kind: "done" } }]
        : [];
    });

  const kept = (event: ProgramEvent): readonly ProgramEvent[] => {
    const fresh = event.kind === "item-opened" && !open.has(event.item);
    const spoken = fresh ? closing(false) : [];
    for (const one of [...spoken, event]) {
      if (one.kind === "item-opened") open.set(one.item, one.what);
      if (one.kind === "item-closed") open.delete(one.item);
    }
    return [...spoken, event];
  };

  const ended = (read: readonly ProgramEvent[]): readonly ProgramEvent[] => {
    const events = read.flatMap(kept);
    if (events.some((event) => event.kind === "turn-ended")) {
      open.clear();
      declined.clear();
    }
    return events;
  };

  return {
    heard: (line) => {
      const frame = parsed(line);
      if (frame === null) return [];
      const read = reader
        .read(frame, (item) => open.get(item) ?? null)
        .map(renamed);
      const ends = read.some((event) => event.kind === "turn-ended");
      const left = ends
        ? [
            ...reader.held(),
            ...closing(fieldsOf(frame.result).stopReason === "cancelled"),
          ]
        : [];
      return ended([...left, ...read]);
    },
    turnStarted: () => {
      turn += 1;
    },
    declined: (toolCall) => {
      declined.add(toolCall);
    },
    failedTurn: (code, why) => {
      const refusal = reader.refusal(code, why);
      const item = itemRef(`turn-${turn}.failed`);
      return ended([
        ...reader.held(),
        ...closing(false),
        ...(refusal === null
          ? []
          : [{ kind: "model-refused", refusal, said: why } as const]),
        { kind: "item-opened", item, what: { kind: "message" } },
        { kind: "text-delta", item, text: why },
        { kind: "item-closed", item, outcome: { kind: "failed", why } },
        { kind: "turn-ended" },
      ]);
    },
  };
};
