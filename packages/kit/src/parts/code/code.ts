import { z } from "zod/v4";

import {
  all,
  thisOneIs,
  given,
  isTone,
  isWords,
  read,
  TONE_NAMES,
  wordsIn,
  wrong,
  type Read,
  type Tone,
} from "../../given";
import { lines, part, words } from "../../part";
import { SIGNED } from "./code.signature";

export const CODE_KINDS = ["code", "pseudocode", "diff"] as const;

export type CodeKind = (typeof CODE_KINDS)[number];

export const CODE_MAX_LINES = 80;

export const CODE_LINE_CHARS = 140;

export const CODE_ANNOTATIONS = 16;

export const CODE_NOTE_WORDS = 24;

export type CodeAnnotation = {
  readonly line: number;
  readonly note: string;
  readonly tone: Tone;
};

export const codeLinesOf = (value: unknown): Read<readonly string[]> => {
  if (!Array.isArray(value) || value.length === 0)
    return wrong(
      'lines is a list of 1 to 80 code lines, as ["on event(x):", "  handle(x)"]',
    );
  if (value.length > CODE_MAX_LINES)
    return wrong(
      `a Code block holds at most ${CODE_MAX_LINES} lines, and this one holds ${value.length}: show the focused excerpt`,
    );
  return all(
    value.map((line, index) => {
      if (!isWords(line)) return wrong(`line ${index + 1} must be a string`);
      if (line.length > CODE_LINE_CHARS)
        return wrong(
          `line ${index + 1} is ${line.length} characters (at most ${CODE_LINE_CHARS}): wrap or shorten it`,
        );
      return read(line);
    }),
  );
};

export const codeAnnotationsOf = (
  value: unknown,
): Read<readonly CodeAnnotation[]> => {
  if (!Array.isArray(value))
    return wrong(
      'annotations is a list of [lineNumber, "note", "tone"] rows, or [] for none',
    );
  if (value.length > CODE_ANNOTATIONS)
    return wrong(
      `a Code block holds at most ${CODE_ANNOTATIONS} annotations, and this one holds ${value.length}`,
    );
  return all(
    value.map((item, index) => {
      if (
        !Array.isArray(item) ||
        item.length !== 3 ||
        typeof item[0] !== "number" ||
        !Number.isInteger(item[0]) ||
        item[0] < 1 ||
        !isWords(item[1]) ||
        item[1].trim() === "" ||
        !isTone(item[2])
      ) {
        return wrong(
          thisOneIs(
            `annotation ${index + 1} is written [lineNumber, "note", "tone"] with a tone of ${TONE_NAMES}`,
            item,
          ),
        );
      }
      const [line, note, tone] = item as [number, string, Tone];
      if (wordsIn(note) > CODE_NOTE_WORDS)
        return wrong(
          `annotation ${index + 1} holds at most ${CODE_NOTE_WORDS} words, and this one holds ${wordsIn(note)}`,
        );
      return read({ line, note, tone });
    }),
  );
};

export const Code = part({
  name: "Code",
  description:
    'A readable multi-line code, pseudocode, or diff block ("code", "pseudocode" or "diff") with line numbers and optional line annotations [[lineNumber, "note", "tone"]]. In "diff" kind, lines starting with "+ ", "- " or "~ " highlight changes.',
  props: z
    .object({
      title: words,
      kind: z.enum(CODE_KINDS),
      lines: given(codeLinesOf, '["on event(x):", "  handle(x)"]'),
      annotations: given(codeAnnotationsOf, '[[1, "Entry point", "plain"]]'),
    })
    .superRefine((props, context) => {
      const parsedLines = codeLinesOf(props.lines);
      const parsedNotes = codeAnnotationsOf(props.annotations);
      if (parsedLines.kind !== "read" || parsedNotes.kind !== "read") return;
      const count = parsedLines.value.length;
      parsedNotes.value
        .filter((note) => note.line > count)
        .forEach((note) =>
          context.addIssue({
            code: "custom",
            message: `annotation points to line ${note.line}, and this Code block has only ${count} lines`,
          }),
        );
    }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [snippet])',
      'snippet = Code("Bounded batch flush", "diff", ["on file_events(batch):", "  deduped = unique(batch)", "- queue.push(deduped)", "+ if queue.len > LIMIT: coalesce(queue)", "+ send_sealed(deduped, retries=3)"], [[4, "Caps memory growth under burst.", "good"], [5, "Retries transient link drops.", "waits"]])',
    ),
    narrow: true,
  },
});
