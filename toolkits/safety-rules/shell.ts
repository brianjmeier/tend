const SEPARATORS = ["&&", "||", ";", "|", "&", "\r\n", "\n"] as const;

const isSpace = (char: string): boolean => /\s/.test(char);

const isDigit = (char: string | undefined): boolean =>
  char !== undefined && char >= "0" && char <= "9";

const escaped = (pattern: string): string =>
  pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");

export const glob = (pattern: string, subject: string): boolean =>
  new RegExp(`^${escaped(pattern)}$`).test(subject);

export const unquoted = (link: string): string => link.replace(/["'\\]/g, "");

const digitsAt = (text: string, at: number): number => {
  let end = at;
  while (isDigit(text[end])) end += 1;
  return end;
};

const spacesAt = (text: string, at: number): number => {
  let end = at;
  while (text[end] === " " || text[end] === "\t") end += 1;
  return end;
};

const ENDS_A_WORD = [" ", "\t", "\n", ";", "|", "&", "(", ")", "<", ">"];

const harmlessAt = (text: string, at: number): number | null => {
  const afterFd = digitsAt(text, at);
  const tail = ((): number | null => {
    if (text.startsWith(">&", afterFd)) {
      const target = digitsAt(text, afterFd + 2);
      return target > afterFd + 2 ? target : null;
    }
    if (text[afterFd] !== ">") return null;
    const target = spacesAt(text, afterFd + 1);
    return text.startsWith("/dev/null", target)
      ? target + "/dev/null".length
      : null;
  })();
  if (tail === null) return null;
  return tail === text.length || ENDS_A_WORD.includes(text[tail]!)
    ? tail
    : null;
};

const endsAWord = (text: string, at: number): boolean =>
  at > 0 && isDigit(text[at]) && !ENDS_A_WORD.includes(text[at - 1]!);

const withoutHarmless = (text: string): string => {
  let kept = "";
  let at = 0;
  while (at < text.length) {
    const end = endsAWord(text, at) ? null : harmlessAt(text, at);
    if (end === null) {
      kept += text[at];
      at += 1;
    } else {
      at = end;
    }
  }
  return kept;
};

const separatorAt = (text: string, at: number): string | null =>
  SEPARATORS.find((separator) => text.startsWith(separator, at)) ?? null;

const opensUnread = (rest: string, quote: string | null): boolean => {
  if (quote !== null) return /^(?:[\r\n]|\\[\r\n])/.test(rest);
  return rest.startsWith("$'") || rest.startsWith('$"');
};

const unquotedPieces = (command: string): string[] | null => {
  const pieces: string[] = [];
  let piece = "";
  let quote: string | null = null;
  let at = 0;
  while (at < command.length) {
    const char = command[at]!;
    if (opensUnread(command.slice(at, at + 2), quote)) return null;
    const separator = quote === null ? separatorAt(command, at) : null;
    if (quote === "'") {
      piece += char;
      quote = char === "'" ? null : quote;
      at += 1;
    } else if (char === "\\" && at + 1 < command.length) {
      piece += command.slice(at, at + 2);
      at += 2;
    } else if (quote === '"') {
      piece += char;
      quote = char === '"' ? null : quote;
      at += 1;
    } else if (char === "'" || char === '"') {
      quote = char;
      piece += char;
      at += 1;
    } else if (separator !== null) {
      pieces.push(piece);
      piece = "";
      at += separator.length;
    } else {
      piece += char;
      at += 1;
    }
  }
  if (quote !== null) return null;
  pieces.push(piece);
  return pieces;
};

const everyPiece = (command: string): string[] => {
  const pieces = [""];
  let at = 0;
  while (at < command.length) {
    const separator = separatorAt(command, at);
    if (separator === null) {
      pieces[pieces.length - 1] += command[at]!;
      at += 1;
    } else {
      pieces.push("");
      at += separator.length;
    }
  }
  return pieces;
};

export const links = (command: string): readonly string[] => {
  const bare = withoutHarmless(command);
  const pieces = unquotedPieces(bare) ?? everyPiece(bare);
  const found = pieces
    .map((piece) =>
      piece
        .split(/[ \t\r\n]/)
        .filter((word) => word !== "")
        .join(" "),
    )
    .filter((link) => link !== "");
  return found.length === 0 ? [""] : found;
};

const bashRedirectAt = (text: string, at: number): number | null => {
  if (!text.startsWith("&>", at)) return null;
  const target = spacesAt(text, text[at + 2] === ">" ? at + 3 : at + 2);
  const tail = text.startsWith("/dev/null", target)
    ? target + "/dev/null".length
    : null;
  if (tail === null) return null;
  return tail === text.length || ENDS_A_WORD.includes(text[tail]!)
    ? tail
    : null;
};

const asBashReads = (command: string): string => {
  let kept = "";
  let at = 0;
  while (at < command.length) {
    const end = bashRedirectAt(command, at);
    kept += end === null ? command[at]! : " ";
    at = end ?? at + 1;
  }
  return kept;
};

export const readings = (command: string): readonly (readonly string[])[] =>
  command.includes("&>")
    ? [links(command), links(asBashReads(command))]
    : [links(command)];

const plain = (char: string): boolean =>
  /[A-Za-z0-9]/.test(char) || "_-./,:=+@%~ \t".includes(char);

const EXPANDS_IN_DOUBLE_QUOTES = /[\p{L}\p{N}_{@*#?!-]/u;

const respelled = (link: string): boolean => {
  const chars = [...link];
  let quote: string | null = null;
  let wordStarts = true;
  let named = false;
  for (let at = 0; at < chars.length; at += 1) {
    const char = chars[at]!;
    const next = chars[at + 1];
    if (quote !== null && char === quote) {
      if (!named && next !== undefined && !isSpace(next)) return true;
      quote = null;
    } else if (
      quote === '"' &&
      char === "$" &&
      next !== undefined &&
      EXPANDS_IN_DOUBLE_QUOTES.test(next)
    ) {
      return true;
    } else if (
      quote === '"' &&
      char === "\\" &&
      (next === "\n" || next === "\r")
    ) {
      return true;
    } else if (quote === '"' && char === "\\") {
      at += 1;
    } else if (quote === null && (char === "'" || char === '"')) {
      if (!named && !wordStarts) return true;
      quote = char;
    } else if (quote === null && !plain(char)) {
      return true;
    }
    wordStarts = quote === null && isSpace(char);
    named = named || wordStarts;
  }
  return quote !== null;
};

const MARKS = ["$(", "`", "<(", ">(", ">"];

export const unvouchable = (link: string): boolean =>
  MARKS.some((mark) => link.includes(mark)) || respelled(link);
