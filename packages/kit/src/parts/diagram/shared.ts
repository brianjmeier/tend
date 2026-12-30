import { z } from "zod/v4";

import {
  all,
  thisOneIs,
  isTone,
  isToned,
  isWords,
  longWordBesideLinks,
  longWordIn,
  read,
  reasonsIn,
  statedOf,
  TONE_NAMES,
  wordsIn,
  wrong,
  type Read,
  type State,
} from "../../given";

export const CHANGES = ["same", "added", "removed", "changed"] as const;

export type ChangeKind = (typeof CHANGES)[number];

export const EDGE_STYLES = ["solid", "dashed", "thick", "both"] as const;

export type EdgeStyle = (typeof EDGE_STYLES)[number];

export const DIAGRAM_KINDS = ["flow", "erd", "map"] as const;

export type DiagramKind = (typeof DIAGRAM_KINDS)[number];

export const DIAGRAM_NODES = 40;

export const DIAGRAM_EDGES = 80;

export const DIAGRAM_PINS = 16;

export const DIAGRAM_MAX_DEPTH = 3;

export const DIAGRAM_MAX_DEGREE = 10;

export const DIAGRAM_FLAT_LIMIT = 5;

export const DIAGRAM_TITLE_WORDS = 8;

export const DIAGRAM_LINE_WORDS = 10;

export const DIAGRAM_NODE_LINES = 4;

export const DIAGRAM_ENTITY_FIELDS = 24;

export const DIAGRAM_GROUP_WORDS = 5;

export const DIAGRAM_EDGE_WORDS = 4;

export const DIAGRAM_PIN_WORDS = 24;

export const DIAGRAM_PIN_MARK_CHARS = 6;

export const DIAGRAM_CARDINALITY_CHARS = 12;

export const diagramStateOf = (
  value: unknown,
  where: string,
): Read<State | null> => {
  if (value === "") return read(null);
  if (isTone(value))
    return wrong(
      `the state ${where} is ${value}, which is a tone and says nothing alone: write the state in words, with its tone if it has one, as ["live", "good"]`,
    );
  if (isWords(value))
    return statedOf(value, "plain", where, "the detail lines");
  if (isToned(value))
    return statedOf(value[0], value[1], where, "the detail lines");
  return wrong(
    thisOneIs(
      `the state ${where} is "", words, or ["words", "tone"] with a tone of ${TONE_NAMES}`,
      value,
    ),
  );
};

export const diagramStateProp = (where: string) =>
  z.any().superRefine((value, context) => {
    reasonsIn(diagramStateOf(value, where)).forEach((message) =>
      context.addIssue({ code: "custom", message }),
    );
  });

const shortWith =
  (longWord: typeof longWordIn) =>
  (said: string, most: number, what: string): readonly string[] =>
    wordsIn(said) > most
      ? [
          `${what} holds at most ${most} words, and "${said}" holds ${wordsIn(said)}`,
        ]
      : longWord(said, `${what} has`);

export const shortWordsWrong = shortWith(longWordIn);

export const shortLineWrong = shortWith(longWordBesideLinks);

export const detailLinesOf = (value: unknown): Read<readonly string[]> => {
  if (!Array.isArray(value))
    return wrong(
      'lines is a list of short strings, as ["polls fs", "emits events"], or [] for none',
    );
  if (value.length > DIAGRAM_NODE_LINES)
    return wrong(
      `a Node holds at most ${DIAGRAM_NODE_LINES} detail lines, and this one holds ${value.length}`,
    );
  return all(
    value.map((line, index) => {
      if (!isWords(line) || line.trim() === "")
        return wrong(`line ${index + 1} must be non-empty words`);
      const bad = shortLineWrong(line, DIAGRAM_LINE_WORDS, `line ${index + 1}`);
      return bad.length > 0 ? wrong(...bad) : read(line);
    }),
  );
};

export type EntityField = {
  readonly name: string;
  readonly type: string;
  readonly key: string;
  readonly change: ChangeKind;
};

const isChangeKind = (value: unknown): value is ChangeKind =>
  (CHANGES as readonly unknown[]).includes(value);

const FIELD_SHOWN =
  '["name", "type", "key"], with "" for no key, and a fourth word "added", "removed" or "changed" to mark that field alone';

export const entityFieldsOf = (
  value: unknown,
): Read<readonly EntityField[]> => {
  if (!Array.isArray(value) || value.length === 0)
    return wrong(
      `fields is a list of 1 to ${DIAGRAM_ENTITY_FIELDS} rows, each written ["name", "type", "PK"] with "" for no key badge`,
    );
  if (value.length > DIAGRAM_ENTITY_FIELDS)
    return wrong(
      `an Entity holds at most ${DIAGRAM_ENTITY_FIELDS} fields, and this one holds ${value.length}`,
    );
  return all(
    value.map((row, index) => {
      if (
        !Array.isArray(row) ||
        (row.length !== 3 && row.length !== 4) ||
        !isWords(row[0]) ||
        !isWords(row[1]) ||
        !isWords(row[2]) ||
        (row.length === 4 && !isChangeKind(row[3]))
      )
        return wrong(
          thisOneIs(`field ${index + 1} is written ${FIELD_SHOWN}`, row),
        );
      const [name, type, key, change = "same"] = row as [
        string,
        string,
        string,
        ChangeKind?,
      ];
      if (name.trim() === "") return wrong(`field ${index + 1} needs a name`);
      const bad = [
        ...shortWordsWrong(name, 4, `field ${index + 1} name`),
        ...(type === ""
          ? []
          : shortWordsWrong(type, 4, `field ${index + 1} type`)),
        ...(key === ""
          ? []
          : shortWordsWrong(key, 2, `field ${index + 1} key`)),
      ];
      return bad.length > 0 ? wrong(...bad) : read({ name, type, key, change });
    }),
  );
};
