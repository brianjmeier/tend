const PLAIN_MARKS: readonly (readonly [RegExp, string])[] = [
  [/^(?:#{1,6}\s+|>\s?|(?:[-*]|\d+[.)])\s+)+/, ""],
  [/!?\[([^\]]*)\]\([^)]*\)/g, "$1"],
  [/`+([^`]*)`+/g, "$1"],
  [/\*\*(.+?)\*\*/g, "$1"],
  [/(^|[^\w*])\*(?!\s)([^*]+?)\*(?!\w)/g, "$1$2"],
];

const plainLineOf = (line: string): string =>
  PLAIN_MARKS.reduce(
    (text, [mark, kept]) => text.replace(mark, kept),
    line.trim(),
  ).trim();

export const gistOf = (body: string): string =>
  plainLineOf(body.split("\n").find((line) => line.trim() !== "") ?? "");

export const plainWordsOf = (body: string): string =>
  body
    .split("\n")
    .map(plainLineOf)
    .filter((line) => line !== "")
    .join(" ");
