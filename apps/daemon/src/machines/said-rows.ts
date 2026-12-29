import { isRecord, type Json } from "../../../../packages/protocol/src/index";
import type { Reply } from "../link/index";
import type { RowsRead } from "./settings-rows";

export const FAR_LIVE = "tendies.live";

const SAID_IN: readonly string[] = [
  "tendies.transcript",
  "tendies.above",
  "tendies.told",
  FAR_LIVE,
];

const LEADS: readonly string[] = [
  "answer",
  "change",
  "how",
  "page",
  "picks",
  "row",
  "rows",
  "said",
  "told",
];

const withoutOrigins = (value: Json): Json => {
  if (Array.isArray(value)) return value.map(withoutOrigins);
  if (!isRecord(value)) return value;
  const fields = value as { readonly [key: string]: Json };
  if (fields.kind === "typed" || fields.kind === "answered") {
    const { from: _from, ...how } = fields;
    return how;
  }
  return Object.fromEntries(
    Object.entries(fields).map(([key, one]) => [
      key,
      LEADS.includes(key) ? withoutOrigins(one) : one,
    ]),
  );
};

const withUndoUntil = (value: Json): Json =>
  isRecord(value) && value.kind === "read" && isRecord(value.answer)
    ? {
        ...value,
        answer: { ...value.answer, undoUntil: value.answer.at ?? null },
      }
    : value;

const beforeProviders = (procedure: string, value: Json): Json => {
  if (!isRecord(value) || value.kind !== "read") return value;
  const { answer } = value;
  if (procedure === "accounts.list" && Array.isArray(answer))
    return {
      ...value,
      answer: answer.map((row: Json) => {
        if (!isRecord(row)) return row;
        const { keys: _keys, ...account } = row;
        return account;
      }),
    };
  if (
    procedure === "tendy.options" &&
    isRecord(answer) &&
    isRecord(answer.done) &&
    isRecord(answer.done.options)
  ) {
    const { providers: _providers, ...options } = answer.done.options;
    return {
      ...value,
      answer: { ...answer, done: { ...answer.done, options } },
    };
  }
  return value;
};

export const linesFor = (
  read: RowsRead,
  procedure: string,
  answer: Reply,
): Reply => {
  if (answer.kind !== "answered") return answer;
  if (procedure === "asks.answer")
    return { ...answer, value: withUndoUntil(answer.value) };
  if (read === "providers") return answer;
  if (procedure === "accounts.list" || procedure === "tendy.options")
    return { ...answer, value: beforeProviders(procedure, answer.value) };
  return read === "origins" || !SAID_IN.includes(procedure)
    ? answer
    : { ...answer, value: withoutOrigins(answer.value) };
};
