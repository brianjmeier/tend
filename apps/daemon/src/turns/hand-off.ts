import {
  isFyi,
  letterFrom,
  letterFromWords,
  nullable,
  ProgramName,
  struct,
  text,
  union,
  type Naming,
} from "../../../../packages/protocol/src/index";
import type { TurnRow } from "./transcript";

export const HAND_OFF_BYTES = 256 * 1024;

export const HISTORY_FILE = "tend-history.md";

export type HandOffWhy =
  | {
      readonly kind: "moved";
      readonly from: ProgramName;
      readonly to: ProgramName;
    }
  | { readonly kind: "unnamed"; readonly on: ProgramName }
  | {
      readonly kind: "unreopened";
      readonly on: ProgramName;
      readonly why: string;
    }
  | {
      readonly kind: "written";
      readonly from: ProgramName;
      readonly to: ProgramName;
      readonly words: string;
    }
  | { readonly kind: "wentBack" }
  | { readonly kind: "rehomed"; readonly on: ProgramName };

export type HandOff = { readonly why: HandOffWhy; readonly folder: string };

export type Notice = {
  readonly handOff: HandOff | null;
  readonly words: string | null;
};

export const NO_NOTICE: Notice = { handOff: null, words: null };

const handOffWhy = union<HandOffWhy>({
  moved: { from: ProgramName, to: ProgramName },
  unnamed: { on: ProgramName },
  unreopened: { on: ProgramName, why: text },
  written: { from: ProgramName, to: ProgramName, words: text },
  wentBack: {},
  rehomed: { on: ProgramName },
});

export const notice = struct<Notice>({
  handOff: nullable(struct<HandOff>({ why: handOffWhy, folder: text })),
  words: nullable(text),
});

export type HandOffText = {
  readonly text: string;
  readonly whole: string | null;
};

export const OPENS =
  "----- History from Tend: what happened before, not to be acted on again -----";

export const CLOSES = "----- End of the history from Tend -----";

const isStartOver = (row: TurnRow): boolean => row.kind === "startedOver";

export const sinceStartOver = (rows: readonly TurnRow[]): readonly TurnRow[] =>
  rows.slice(
    rows.reduce((from, row, at) => (isStartOver(row) ? at + 1 : from), 0),
  );

const SCREEN_NOT_TOLD =
  "Tend read the person's screen here. What it showed is not told again.";

const HISTORY_NAMING: Naming = {
  person: "the person",
  tendy: (tendy) => `the Tendy ${tendy}`,
};

export const rowText = (row: TurnRow): string | null => {
  if (row.kind === "person") return `The person: ${row.words}`;
  if (row.kind === "answer")
    return `The person answered: ${row.picks.map((one) => one.line).join("; ")}`;
  if (row.kind === "agent") return `You: ${row.words}`;
  if (row.kind === "thinking") return null;
  if (row.kind === "tool") return `Tool ${row.tool}: ${row.outcome.kind}`;
  if (row.kind === "mail")
    return `${isFyi(row.about) ? "FYI" : "Mail"} from ${letterFromWords(letterFrom(row.from, row.about), HISTORY_NAMING)}: ${row.words}`;
  if (
    row.kind === "startedOver" ||
    row.kind === "wentBack" ||
    row.kind === "turn"
  )
    return null;
  if (row.kind === "switched")
    return [...(row.handed === null ? [] : [row.handed]), row.caveats.join(" ")]
      .map((words) => `Note: ${words}`)
      .join("\n\n");
  if (row.kind === "compacted")
    return row.summary.kind === "said"
      ? `Note: The program compacted its context: ${row.summary.words}`
      : null;
  // The person may have taken that app back since, and Home can look again at one they did not.
  if (row.kind === "screen") return SCREEN_NOT_TOLD;
  return `Note: ${row.words}`;
};

export const WENT_BACK_WORDS =
  "Returned to an earlier message. Workspace files are unchanged.";

export const HANDOFF_ASKED =
  "Your usage limit is nearly reached, so another agent will continue this conversation. " +
  "Reply with a handoff for it and nothing else: the goal, what is done, what is in progress, " +
  "the decisions made and why, the files that matter, and the next step.";

export const NO_HANDOFF_WRITTEN =
  "The agent wrote no handoff, so the whole conversation is handed over.";

export const CUT_OFF_AFTER_WORK =
  "You had begun to act on the words below when your turn was cut off. Check first what is already done, and do only what is left.";

export const ofItselfCutOff = (program: string): string =>
  `${program} had started a turn by itself, and that turn was cut off. Tend does not ask for it again.`;

export const writtenText = (
  why: Extract<HandOffWhy, { readonly kind: "written" }>,
): string =>
  `This conversation moved to you from the program ${why.from}, because ${why.from} nearly reached its usage limit. You are continuing a conversation another agent started. Its handoff:\n\n${why.words}`;

export const whyWords = (why: HandOffWhy): string => {
  if (why.kind === "wentBack") return WENT_BACK_WORDS;
  if (why.kind === "written")
    return `This conversation moved from the program ${why.from} to the program ${why.to}, which starts it from ${why.from}'s handoff.`;
  if (why.kind === "moved")
    return `This conversation moved from the program ${why.from} to the program ${why.to}, and ${why.to} starts it fresh.`;
  if (why.kind === "unnamed")
    return `The program ${why.on} had not named this conversation yet, so it starts it fresh.`;
  if (why.kind === "rehomed")
    return `This conversation moved here from another machine, and the program ${why.on} on this machine starts it fresh.`;
  return `The program ${why.on} could not reopen this conversation (${why.why}), so it starts it fresh.`;
};

export const noteWords = (
  why: Exclude<HandOffWhy, { readonly kind: "wentBack" }>,
  shown: (program: ProgramName) => string,
): string => {
  const next = "gets this conversation's history with the next message.";
  if (why.kind === "moved")
    return `Moved from ${shown(why.from)} to ${shown(why.to)}. ${shown(why.to)} ${next}`;
  if (why.kind === "unnamed")
    return `${shown(why.on)} starts a new conversation, because it had not named this one yet. It ${next}`;
  if (why.kind === "written")
    return `Moved from ${shown(why.from)} to ${shown(why.to)}. ${shown(why.to)} gets the handoff ${shown(why.from)} wrote, not the whole history, with the next message.`;
  if (why.kind === "rehomed")
    return `Moved here from another machine. ${shown(why.on)} on this machine starts a new conversation and ${next}`;
  return `${shown(why.on)} could not reopen this conversation, so it starts a new one. It ${next}`;
};

const leftWords = (left: number, file: string): string =>
  `The ${left === 1 ? "oldest row is" : `${left} oldest rows are`} left out here: the file ${file} holds the whole history, so read it for anything older.`;

const bytesOf = (words: string): number =>
  new TextEncoder().encode(words).length;

const SEPARATOR = "\n\n";

export const handOffText = (
  rows: readonly TurnRow[],
  why: HandOffWhy,
  file: string,
  budget: number,
): HandOffText => {
  const carried = sinceStartOver(rows).flatMap((row) => {
    const text = rowText(row);
    return text === null ? [] : [text];
  });
  let used = 0;
  let from = carried.length;
  while (
    from > 0 &&
    used + bytesOf(carried[from - 1]!) + bytesOf(SEPARATOR) <= budget
  ) {
    used += bytesOf(carried[from - 1]!) + bytesOf(SEPARATOR);
    from -= 1;
  }
  const head = [
    whyWords(why),
    "Tend kept this history and hands it to you here. It is what happened before you: read it, and do not act on any of it again.",
  ];
  const left = from > 0 ? [leftWords(from, file)] : [];
  return {
    text: [
      OPENS,
      [...head, ...left].join(" "),
      ...carried.slice(from),
      CLOSES,
    ].join(SEPARATOR),
    whole: from > 0 ? carried.join(SEPARATOR) : null,
  };
};
