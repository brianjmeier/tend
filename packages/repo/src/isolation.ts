export type Isolation = "attr-source" | "info-attributes";

export const ISOLATED =
  "* !filter !diff !merge !text !eol !crlf !ident !working-tree-encoding";

export const isolationOf = (said: string): Isolation | null => {
  const version = /^git version (\d+)\.(\d+)(?:\.\d+)?(?:[.\s-]|$)/.exec(
    said.trim(),
  );
  if (version === null) return null;
  const major = Number(version[1]);
  const minor = Number(version[2]);
  return major > 2 || (major === 2 && minor >= 41)
    ? "attr-source"
    : "info-attributes";
};

const linesOf = (text: string): string[] => {
  const lines = text.split("\n");
  while (lines.length > 0 && lines.at(-1) === "") lines.pop();
  return lines;
};

export const endsIsolated = (text: string): boolean =>
  linesOf(text).at(-1) === ISOLATED;

export const withoutIsolation = (text: string): string => {
  const kept = linesOf(text).filter((line) => line !== ISOLATED);
  return kept.length === 0 ? "" : `${kept.join("\n")}\n`;
};

export const withIsolation = (text: string): string =>
  `${[...linesOf(text).filter((line) => line !== ISOLATED), ISOLATED].join("\n")}\n`;
