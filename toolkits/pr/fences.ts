const ITEM = /^( *)([-*+]|\d{1,9}[.)])( +)(?=\S|$)/;

const MARKED = /^ *(?:(?:[-*+]|\d{1,9}[.)]) +)+(`{3,}|~{3,})(.*)$/;

export const underOf = (line: string, under: number): number => {
  const item = ITEM.exec(line);
  if (item !== null) {
    const [, before = "", marker = "", spaces = ""] = item;
    return (
      before.length + marker.length + (spaces.length > 4 ? 1 : spaces.length)
    );
  }
  if (line.trim() === "") return under;
  return line.length - line.trimStart().length >= under ? under : 0;
};

export const opensFence = (line: string, under: number): string | null => {
  const found =
    MARKED.exec(line) ??
    new RegExp(`^ {0,${under + 3}}(\`{3,}|~{3,})(.*)$`).exec(line);
  if (found === null) return null;
  const [, fence = "", after = ""] = found;
  return fence[0] === "`" && after.includes("`") ? null : fence;
};

export const closesFence = (
  fence: string,
  line: string,
  under: number,
): boolean => {
  const opens = opensFence(line, under);
  return (
    opens !== null &&
    opens[0] === fence[0] &&
    opens.length >= fence.length &&
    line.trim() === opens
  );
};
