import {
  isRecord,
  MCP_PROXY_RESULT,
  type Answer,
} from "../../../packages/protocol/src/index";

/** The scenario a test plays by hand. */
export const caseOf = <S extends { readonly id: string }>(
  all: readonly S[],
  id: string,
): S => {
  const found = all.find((one) => one.id === id);
  if (found === undefined) throw new Error(`no scenario ${id}`);
  return found;
};

/** What a look at a window said in words. */
export const rowsIn = (answer: Answer): string => {
  if (answer.kind !== "done") return "";
  const told = answer.done[MCP_PROXY_RESULT];
  if (!isRecord(told) || !Array.isArray(told.content)) return "";
  const [first] = told.content;
  return isRecord(first) && typeof first.text === "string" ? first.text : "";
};

/** The element of the row that holds these words, as a Tendy would name it. */
export const elementOn = (rows: string, words: string): string => {
  const row = new RegExp(`\\[(\\d+)\\] [^\\n]*${words}`).exec(rows)?.[1];
  const snapshot = /element (s[0-9a-f]+):N/.exec(rows)?.[1];
  if (row === undefined) throw new Error(`no row ${words} in\n${rows}`);
  return `${snapshot}:${row}`;
};
