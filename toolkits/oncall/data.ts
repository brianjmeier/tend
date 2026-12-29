const AT_MOST = 500;

const NAMED_AT_MOST = 20;

export const shown = (words: string): string => {
  const line = words.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Zs}]+/gu, " ").trim();
  const chars = [...line];
  return chars.length > AT_MOST ? `${chars.slice(0, AT_MOST).join("")}…` : line;
};

export const named = (lines: readonly string[]): readonly string[] => [
  ...lines.slice(0, NAMED_AT_MOST).map((one) => `- ${one}`),
  ...(lines.length > NAMED_AT_MOST
    ? [`- and ${lines.length - NAMED_AT_MOST} more`]
    : []),
];
