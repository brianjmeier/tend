const FENCE = /^ {0,3}(`{3,}|~{3,})/;

export const opensFence = (line: string): string | null =>
  FENCE.exec(line)?.[1] ?? null;

export const closesFence = (fence: string, line: string): boolean => {
  const opens = opensFence(line);
  return (
    opens !== null &&
    opens[0] === fence[0] &&
    opens.length >= fence.length &&
    line.trim() === opens
  );
};
