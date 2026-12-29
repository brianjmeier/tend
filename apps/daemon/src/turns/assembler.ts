import {
  isRecord,
  MAIL_CALL,
  NO_EDITS,
  type Ended,
  type FileEdit,
  type Grown,
  type InnerCall,
  type Json,
  type OpenItem,
  type Called,
  type SentMail,
  type ToolInput,
  type ToolOutcome,
  type TranscriptRow,
} from "../../../../packages/protocol/src/index";
import {
  servedOf,
  type ItemKind,
  type ItemOutcome,
  type ItemRef,
  type MadeCall,
  type ProgramEvent,
} from "../../../../packages/programs/src/index";
import type { Clock } from "../../../../packages/world/src/index";
import { kept, keptEdits, trimmed } from "./caps";
import type { Kept, Whole } from "./transcript";

type Slot =
  | { readonly kind: "agent"; words: string }
  | { readonly kind: "thinking"; words: string }
  | {
      readonly kind: "tool";
      readonly tool: string;
      called: Called;
      began: number;
      readonly background: boolean;
      input: ToolInput;
      output: string;
      edits: readonly FileEdit[];
      code: string;
      coded: readonly SentMail[];
    };

export type Moved =
  | {
      readonly kind: "row";
      readonly item: string;
      readonly row: TranscriptRow;
      readonly wholes: readonly Whole[];
    }
  | { readonly kind: "opened"; readonly open: OpenItem }
  | { readonly kind: "grew"; readonly item: string; readonly grown: Grown };

export type Assembler = {
  read(event: ProgramEvent): readonly Moved[];
  rest(how: Ended): readonly Moved[];
  holding(): boolean;
  programIdle(): boolean;
  toolsOpen(): boolean;
  prompted(): void;
  resting(): boolean;
};

const EXITED: Ended = { kind: "failed", why: "its program ended" };
const UNFINISHED: ToolOutcome = {
  kind: "blocked",
  why: "the turn ended before it finished",
};

type Naming = { readonly tool: string; readonly called: Called };

export type CallOf = (programTool: string) => string;

const RUNNING_CODE: Called = {
  kind: "code",
  code: "",
  cut: { kind: "whole" },
  calls: [],
  took: { kind: "running" },
  mailed: [],
};

const calledFor = (
  what: Extract<ItemKind, { readonly kind: "call" }>,
): Called =>
  what.does === "codemode"
    ? RUNNING_CODE
    : {
        kind: "program",
        does: what.does,
        title: what.title,
        gist: what.gist,
        served: what.does === "mcp" ? servedOf(what.name) : null,
      };

const sameCalled = (one: Called, other: Called): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

const counted = (calls: readonly string[]): readonly InnerCall[] =>
  [
    ...calls.reduce(
      (times, tool) => times.set(tool, (times.get(tool) ?? 0) + 1),
      new Map<string, number>(),
    ),
  ].map(([tool, times]) => ({ tool, times }));

const sentIn = (given: Json): SentMail | null =>
  isRecord(given) &&
  typeof given.to === "string" &&
  typeof given.body === "string"
    ? { to: given.to, body: given.body }
    : null;

const calledBy = (
  what: Exclude<ItemKind, { readonly kind: "message" | "thinking" }>,
  callOf: CallOf,
): Naming => {
  if (what.kind === "tool")
    return { tool: callOf(what.tool), called: { kind: "tend" } };
  if (what.kind === "call") return { tool: what.name, called: calledFor(what) };
  if (what.kind === "agent")
    return { tool: what.name, called: { kind: "agent" } };
  return { tool: what.kind, called: { kind: "asked" } };
};

const opened = (what: ItemKind, callOf: CallOf, began: number): Slot => {
  if (what.kind === "message") return { kind: "agent", words: "" };
  if (what.kind === "thinking") return { kind: "thinking", words: "" };
  return {
    kind: "tool",
    ...calledBy(what, callOf),
    began,
    background: what.kind === "agent",
    input: { kind: "unsaid" },
    output: "",
    edits: [],
    code: "",
    coded: [],
  };
};

const recalled = (
  slot: Slot | null,
  what: ItemKind,
  now: number,
): Grown | null => {
  if (slot === null || slot.kind !== "tool" || what.kind !== "call")
    return null;
  if (slot.called.kind === "code") {
    slot.began = now;
    return null;
  }
  const called = calledFor(what);
  if (sameCalled(called, slot.called)) return null;
  slot.called = called;
  return { kind: "called", called };
};

const openOf = (item: string, slot: Slot): OpenItem => {
  if (slot.kind === "agent")
    return { kind: "message", item, words: slot.words };
  if (slot.kind === "thinking")
    return { kind: "thinking", item, words: slot.words };
  return {
    kind: "tool",
    item,
    tool: slot.tool,
    called: slot.called,
    input: slot.input,
    output: slot.output,
  };
};

const endedBy = (outcome: ItemOutcome): Ended => {
  if (outcome.kind === "done") return { kind: "whole" };
  if (outcome.kind === "stopped") return outcome;
  return { kind: "failed", why: outcome.why };
};

const toolEnd = (how: Ended): ToolOutcome => {
  if (how.kind === "whole") return UNFINISHED;
  return how;
};

const wholesOf = (
  part: Whole["part"],
  whole: string | null,
): readonly Whole[] => (whole === null ? [] : [{ part, text: whole }]);

const tookBy = (called: Called, ms: number): Called =>
  called.kind === "code" ? { ...called, took: { kind: "took", ms } } : called;

const codeKept = (
  slot: Extract<Slot, { readonly kind: "tool" }>,
): { readonly called: Called; readonly whole: string | null } => {
  if (slot.called.kind !== "code") return { called: slot.called, whole: null };
  const made = kept(slot.code);
  return {
    called: { ...slot.called, code: made.text, cut: made.cut },
    whole: made.whole,
  };
};

const shown = (
  slot: Slot,
  agentEnded: Ended,
  toolEnded: ToolOutcome,
  now: number,
): Kept => {
  if (slot.kind === "agent")
    return {
      row: { kind: "agent", words: slot.words, ended: agentEnded },
      wholes: [],
    };
  if (slot.kind === "thinking") {
    const made = kept(slot.words);
    return {
      row: { kind: "thinking", words: made.text, cut: made.cut },
      wholes: wholesOf("words", made.whole),
    };
  }
  const made = kept(slot.output);
  const edited =
    toolEnded.kind === "done"
      ? keptEdits(slot.edits)
      : { edits: NO_EDITS, whole: null };
  const code = codeKept(slot);
  return {
    row: {
      kind: "tool",
      tool: slot.tool,
      called: tookBy(code.called, Math.max(0, Math.round(now - slot.began))),
      input: slot.input,
      output: made.text,
      outcome: toolEnded,
      cut: made.cut,
      edits: edited.edits,
    },
    wholes: [
      ...wholesOf("output", made.whole),
      ...wholesOf("edits", edited.whole),
      ...wholesOf("code", code.whole),
    ],
  };
};

const grownBy = (slot: Slot, event: ProgramEvent): Grown | null => {
  if (event.kind === "text-delta" && slot.kind !== "tool") {
    slot.words += event.text;
    return { kind: "words", text: event.text };
  }
  if (
    event.kind === "tool-input" &&
    slot.kind === "tool" &&
    slot.called.kind === "code"
  ) {
    slot.input = { kind: "said", input: trimmed(event.input) };
    slot.code =
      isRecord(event.input) && typeof event.input.code === "string"
        ? event.input.code
        : slot.code;
    slot.called = codeKept(slot).called;
    return { kind: "called", called: slot.called };
  }
  if (event.kind === "tool-input" && slot.kind === "tool") {
    const input = trimmed(event.input);
    slot.input = { kind: "said", input };
    return { kind: "input", input };
  }
  if (
    event.kind === "tool-output" &&
    slot.kind === "tool" &&
    event.output.kind === "grew"
  ) {
    slot.output += event.output.text;
    return { kind: "output", text: event.output.text };
  }
  if (event.kind === "tool-output" && slot.kind === "tool") {
    slot.output = event.output.text;
    return { kind: "replaced", text: event.output.text };
  }
  return null;
};

const mailedBy = (
  calls: readonly MadeCall[],
  coded: readonly SentMail[],
  callOf: CallOf,
): readonly SentMail[] =>
  calls
    .filter((call) => callOf(call.tool) === MAIL_CALL)
    .flatMap((call, at) => sentIn(call.given) ?? coded[at] ?? []);

const innerGrown = (
  slot: Slot,
  event: ProgramEvent,
  callOf: CallOf,
): Grown | null => {
  if (
    event.kind !== "inner-calls" ||
    slot.kind !== "tool" ||
    slot.called.kind !== "code"
  )
    return null;
  if (event.from === "code") slot.coded = mailedBy(event.calls, [], callOf);
  slot.called = {
    ...slot.called,
    calls: counted(event.calls.map((call) => callOf(call.tool))),
    mailed: mailedBy(event.calls, slot.coded, callOf),
  };
  return { kind: "called", called: slot.called };
};

export const assembler = (
  callOf: CallOf,
  clock: Pick<Clock, "monotonic">,
): Assembler => {
  const open = new Map<ItemRef, Slot>();
  const closed = new Set<ItemRef>();
  let over = false;

  const agents = (): number =>
    [...open.values()].filter((slot) => slot.kind === "tool" && slot.background)
      .length;

  const rest = (how: Ended): readonly Moved[] => {
    const left = [...open.entries()];
    open.clear();
    over = false;
    for (const [item] of left) closed.add(item);
    const now = clock.monotonic();
    return left.map(([item, slot]) => ({
      kind: "row",
      item,
      ...shown(slot, how, toolEnd(how), now),
    }));
  };

  const read = (event: ProgramEvent): readonly Moved[] => {
    if (event.kind === "turn-started" || event.kind === "own-turn-started")
      over = false;
    if (event.kind === "turn-ended") over = true;
    if (event.kind === "exited") {
      const left = rest(EXITED);
      over = true;
      return left;
    }
    if (
      event.kind === "item-opened" &&
      !open.has(event.item) &&
      !closed.has(event.item)
    ) {
      const slot = opened(event.what, callOf, clock.monotonic());
      open.set(event.item, slot);
      return [{ kind: "opened", open: openOf(event.item, slot) }];
    }
    if (event.kind === "item-opened") {
      const grown = recalled(
        open.get(event.item) ?? null,
        event.what,
        clock.monotonic(),
      );
      return grown === null ? [] : [{ kind: "grew", item: event.item, grown }];
    }
    if (
      event.kind !== "text-delta" &&
      event.kind !== "tool-input" &&
      event.kind !== "tool-output" &&
      event.kind !== "tool-edits" &&
      event.kind !== "inner-calls" &&
      event.kind !== "item-closed"
    )
      return [];
    const slot = open.get(event.item) ?? null;
    if (slot === null) return [];
    if (event.kind === "tool-edits") {
      if (slot.kind === "tool") slot.edits = event.edits;
      return [];
    }
    if (event.kind !== "item-closed") {
      const grown = grownBy(slot, event) ?? innerGrown(slot, event, callOf);
      return grown === null ? [] : [{ kind: "grew", item: event.item, grown }];
    }
    open.delete(event.item);
    closed.add(event.item);
    return [
      {
        kind: "row",
        item: event.item,
        ...shown(
          slot,
          endedBy(event.outcome),
          event.outcome,
          clock.monotonic(),
        ),
      },
    ];
  };

  return {
    read,
    rest,
    holding: () => agents() > 0,
    programIdle: () => over && agents() > 0,
    toolsOpen: () => [...open.values()].some((slot) => slot.kind === "tool"),
    prompted: () => {
      over = false;
    },
    resting: () => over && agents() === 0,
  };
};
