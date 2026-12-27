// Search only the new text. Join a fragmented line once, when it ends.
export const lineSplitter = () => {
  const parts: string[] = [];
  const take = (last: string): string => {
    if (parts.length === 0) return last;
    parts.push(last);
    const line = parts.join("");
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
    },
    end: take,
  };
};
