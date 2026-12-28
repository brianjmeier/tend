const AT_MOST = 500;

/** Words others wrote, on one line and cut short, with nothing in them that draws, breaks a line or reorders it. */
export const shown = (words: string): string => {
  const line = words.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Zs}]+/gu, " ").trim();
  const chars = [...line];
  return chars.length > AT_MOST ? `${chars.slice(0, AT_MOST).join("")}…` : line;
};
