// Batch fragments so even byte-sized reads don't keep a string per byte alive.
const FRAGMENTS_PER_BATCH = 1024;

export const lineSplitter = () => {
  const batches: string[] = [];
  const parts: string[] = [];
  const take = (last: string): string => {
    if (parts.length === 0 && batches.length === 0) return last;
    parts.push(last);
    const all = batches.length === 0 ? parts : batches.concat(parts);
    const line = all.join("");
    batches.length = 0;
    parts.length = 0;
    return line;
  };

  return {
    *read(text: string): Generator<string> {
      let start = 0;
      let end = text.indexOf("\n");
      while (end >= 0) {
        yield take(text.slice(start, end));
        start = end + 1;
        end = text.indexOf("\n", start);
      }
      if (start < text.length) parts.push(text.slice(start));
      if (parts.length === FRAGMENTS_PER_BATCH) {
        batches.push(parts.join(""));
        parts.length = 0;
      }
    },
    end: take,
  };
};
