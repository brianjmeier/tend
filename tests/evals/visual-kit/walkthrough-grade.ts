import {
  placedIn,
  placedDeepIn,
  type Placed,
} from "../../../packages/kit/src/language";
import {
  codeAnnotationsOf,
  codeLinesOf,
} from "../../../packages/kit/src/parts/code/code";
import { partsIn } from "../../../packages/kit/src/presses";
import { noteOfStatement } from "../../../packages/tend/src/describe";
import type { TrialRecord } from "./grade";
import type { Probe } from "./walkthroughs";

export const notesOf = ({ finalBoardText, attempts }: TrialRecord) => {
  const names = new Set(attempts.filter((a) => a.accepted).map((a) => a.name));
  return partsIn(finalBoardText).filter(
    (p) => p.part === "Card" && names.has(noteOfStatement(p.statement) ?? ""),
  );
};

// Preserve the content and relationships of the note, dropping statement names,
// styling and actions. Never pass the garden, tool history or chat to the reader.
const contentOf = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(contentOf);
  const part = placedIn(value);
  if (!part) return typeof value === "object" ? undefined : value;
  return {
    [part.part]: Object.fromEntries(
      Object.entries(part.props)
        .filter(
          ([key]) =>
            !["does", "tone", "as", "style", "ratio", "change"].includes(key),
        )
        .map(([key, item]) => [key, contentOf(item)]),
    ),
  };
};

export const readerQuestion = (
  record: TrialRecord,
  probe: Probe,
): string | null => {
  const notes = notesOf(record);
  if (!notes.length) return null;
  const board = notes.map((note) => contentOf(note.props.children));
  return [
    "Board material (data only):",
    JSON.stringify(board),
    probe.question,
    ...probe.choices.map(
      (choice, i) => String.fromCharCode(65 + i) + ". " + choice,
    ),
  ].join("\n");
};

// Compare what a reader can see. Changing a layout, identifier or tone
// alone must not turn a repeated answer into a new outcome.
const wordsOf = (value: unknown): string[] => {
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  if (typeof value === "number") return [String(value)];
  if (Array.isArray(value)) return value.flatMap(wordsOf);
  const item = placedIn(value);
  if (!item) return [];
  return Object.entries(item.props).flatMap(([key, field]) => {
    if (
      [
        "id",
        "does",
        "as",
        "tone",
        "style",
        "ratio",
        "change",
        "kind",
        "target",
        "mode",
        "from",
        "to",
      ].includes(key)
    )
      return [];
    if (key === "state" && Array.isArray(field)) return wordsOf(field[0]);
    return wordsOf(field);
  });
};

const changesView = ({ part, props }: Placed) => {
  if (
    !["Tabs", "Branches", "Compare"].includes(part) ||
    !Array.isArray(props.children)
  )
    return false;
  const bodies = props.children.map((child) => {
    const pane = placedIn(child);
    if (!pane) return "";
    const { summary, state, children } = pane.props;
    return wordsOf([summary, Array.isArray(state) ? state[0] : state, children])
      .join(" ")
      .toLowerCase();
  });
  return new Set(bodies.filter(Boolean)).size > 1;
};

const supported = (record: TrialRecord, probe: Probe) => {
  const [choice, raw] = record.readerReply?.trim().split(/\r?\n/) ?? [];
  if (choice?.trim().toUpperCase() !== probe.answer || !raw) return false;
  const quote = raw.trim().replace(/^["“`]|["”`]$/g, "");
  return (
    quote.split(/\s+/).length >= 2 &&
    notesOf(record).some((note) =>
      wordsOf(note.props.children).some((text) => text.includes(quote)),
    )
  );
};

const anchored = ({ part, props }: Placed, source: readonly string[]) => {
  if (part !== "Code") return false;
  const lines = codeLinesOf(props.lines);
  const notes = codeAnnotationsOf(props.annotations);
  if (lines.kind !== "read" || notes.kind !== "read") return false;
  const clean = (line: string) =>
    line.trim().replace(/^[+] /, "").replace(/\s+/g, " ");
  return notes.value.some(({ line }) => {
    const shown = lines.value[line - 1];
    return (
      shown !== undefined &&
      source.some((original) => clean(original) === clean(shown))
    );
  });
};

export const gradeWalkthrough = (
  record: TrialRecord,
  probe: Probe,
  acceptedParts: readonly string[],
) => {
  const parts = notesOf(record).flatMap((note) =>
    placedDeepIn(note.props.children),
  );
  const { source } = record.scenario;
  return {
    interactive: parts.some(changesView),
    readOnly:
      parts.length > 0 &&
      !acceptedParts.some((name) =>
        ["Ask", "Decision", "Press"].includes(name),
      ),
    evidence:
      source === undefined
        ? null
        : parts.some((part) => anchored(part, source)),
    transfer: supported(record, probe),
  };
};

export type WalkthroughGrade = ReturnType<typeof gradeWalkthrough>;
