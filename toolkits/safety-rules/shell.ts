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

export const landing = (
  path: string,
  cwd: string,
  home: string,
): string | null => {
  const named = ((): string | null => {
    if (path === "~") return home;
    if (path.startsWith("~/")) return `${home}/${path.slice(2)}`;
    if (path.startsWith("~")) return null;
    return path.startsWith("/") ? path : `${cwd}/${path}`;
  })();
  if (named === null) return null;
  const parts = named.split("/").reduce<string[]>((kept, part) => {
    if (part === "..") return kept.slice(0, -1);
    if (part === "" || part === ".") return kept;
    return [...kept, part];
  }, []);
  return `/${parts.join("/")}`;
};

export const wordsOf = (link: string): readonly string[] => {
  const words: string[] = [];
  let word = "";
  let quote: string | null = null;
  for (let at = 0; at < link.length; at += 1) {
    const char = link[at]!;
    if (quote === null && char === " ") {
      if (word !== "") words.push(word);
      word = "";
    } else if (char === "\\" && quote !== "'" && at + 1 < link.length) {
      word += link.slice(at, at + 2);
      at += 1;
    } else {
      if (quote === null && (char === "'" || char === '"')) quote = char;
      else if (char === quote) quote = null;
      word += char;
    }
  }
  if (quote !== null) return link.split(" ");
  if (word !== "") words.push(word);
  return words;
};

type Wrapper = {
  readonly flags: readonly string[];
  readonly valued: readonly string[];
  readonly long: readonly string[];
  readonly operands: number;
  readonly assignments: boolean;
  readonly runs: "words" | "line";
};

// watch and parallel hand their words to a shell as one line, so a separator quoted on the outer line still separates there.
const WRAPPERS: Readonly<Record<string, Wrapper>> = {
  exec: {
    flags: ["-c", "-l"],
    valued: ["-a"],
    long: [],
    operands: 0,
    assignments: false,
    runs: "words",
  },
  eval: {
    flags: [],
    valued: [],
    long: [],
    operands: 0,
    assignments: false,
    runs: "line",
  },
  timeout: {
    flags: ["--preserve-status", "--foreground", "-v", "--verbose"],
    valued: ["-k", "-s"],
    long: ["--kill-after=", "--signal="],
    operands: 1,
    assignments: false,
    runs: "words",
  },
  env: {
    flags: ["-i", "--ignore-environment", "-", "-0", "--null"],
    valued: ["-u"],
    long: ["--unset="],
    operands: 0,
    assignments: true,
    runs: "words",
  },
  nice: {
    flags: [],
    valued: ["-n"],
    long: ["--adjustment="],
    operands: 0,
    assignments: false,
    runs: "words",
  },
  command: {
    flags: ["-p"],
    valued: [],
    long: [],
    operands: 0,
    assignments: false,
    runs: "words",
  },
  nohup: {
    flags: [],
    valued: [],
    long: [],
    operands: 0,
    assignments: false,
    runs: "words",
  },
  time: {
    flags: ["-p"],
    valued: [],
    long: [],
    operands: 0,
    assignments: false,
    runs: "words",
  },
  stdbuf: {
    flags: [],
    valued: ["-i", "-o", "-e"],
    long: ["--input=", "--output=", "--error="],
    operands: 0,
    assignments: false,
    runs: "words",
  },
  xargs: {
    flags: [
      "-0",
      "-r",
      "-t",
      "-p",
      "-x",
      "--null",
      "--no-run-if-empty",
      "--verbose",
      "--interactive",
      "--exit",
    ],
    valued: ["-n", "-I", "-P", "-L", "-s", "-d", "-E", "-a"],
    long: [
      "--max-args=",
      "--max-procs=",
      "--max-lines=",
      "--max-chars=",
      "--delimiter=",
      "--arg-file=",
      "--replace=",
      "--eof=",
    ],
    operands: 0,
    assignments: false,
    runs: "words",
  },
  setsid: {
    flags: ["-f", "--fork", "-w", "--wait", "-c", "--ctty"],
    valued: [],
    long: [],
    operands: 0,
    assignments: false,
    runs: "words",
  },
  ionice: {
    flags: ["-t", "--ignore"],
    valued: ["-c", "-n", "-p", "-P", "-u", "--class", "--classdata"],
    long: ["--class=", "--classdata="],
    operands: 0,
    assignments: false,
    runs: "words",
  },
  taskset: {
    flags: ["-a", "--all-tasks", "-c", "--cpu-list", "-p", "--pid"],
    valued: [],
    long: [],
    operands: 1,
    assignments: false,
    runs: "words",
  },
  flock: {
    flags: [
      "-s",
      "--shared",
      "-x",
      "-e",
      "--exclusive",
      "-n",
      "--nb",
      "--nonblock",
      "-u",
      "--unlock",
      "-o",
      "--close",
      "-F",
      "--no-fork",
      "--verbose",
    ],
    valued: ["-w", "--wait", "--timeout", "-E", "--conflict-exit-code"],
    long: ["--wait=", "--timeout=", "--conflict-exit-code="],
    operands: 1,
    assignments: false,
    runs: "words",
  },
  chrt: {
    flags: [
      "-a",
      "--all-tasks",
      "-b",
      "--batch",
      "-d",
      "--deadline",
      "-f",
      "--fifo",
      "-i",
      "--idle",
      "-m",
      "--max",
      "-o",
      "--other",
      "-p",
      "--pid",
      "-r",
      "--rr",
      "-R",
      "--reset-on-fork",
      "-v",
      "--verbose",
    ],
    valued: [
      "-T",
      "--sched-runtime",
      "-P",
      "--sched-period",
      "-D",
      "--sched-deadline",
    ],
    long: ["--sched-runtime=", "--sched-period=", "--sched-deadline="],
    operands: 1,
    assignments: false,
    runs: "words",
  },
  unbuffer: {
    flags: ["-p"],
    valued: [],
    long: [],
    operands: 0,
    assignments: false,
    runs: "words",
  },
  caffeinate: {
    flags: ["-d", "-i", "-m", "-s", "-u"],
    valued: ["-t", "-w"],
    long: [],
    operands: 0,
    assignments: false,
    runs: "words",
  },
  watch: {
    flags: [
      "-b",
      "--beep",
      "-c",
      "--color",
      "-C",
      "--no-color",
      "-d",
      "--differences",
      "-e",
      "--errexit",
      "-g",
      "--chgexit",
      "-p",
      "--precise",
      "-r",
      "--no-rerun",
      "-t",
      "--no-title",
      "-w",
      "--no-wrap",
      "-x",
      "--exec",
    ],
    valued: ["-n", "--interval", "-q", "--equexit"],
    long: ["--interval=", "--differences=", "--equexit="],
    operands: 0,
    assignments: false,
    runs: "line",
  },
  parallel: {
    flags: [
      "-0",
      "--null",
      "-k",
      "--keep-order",
      "-u",
      "--ungroup",
      "--line-buffer",
      "--group",
      "--tag",
      "--bar",
      "--eta",
      "--progress",
      "-v",
      "--verbose",
      "--dry-run",
      "-q",
      "--quote",
    ],
    valued: [
      "-j",
      "--jobs",
      "-P",
      "--max-procs",
      "-n",
      "--max-args",
      "-N",
      "--delay",
      "--timeout",
      "--joblog",
      "--halt",
    ],
    long: [
      "--jobs=",
      "--max-procs=",
      "--max-args=",
      "--delay=",
      "--timeout=",
      "--joblog=",
      "--halt=",
    ],
    operands: 0,
    assignments: false,
    runs: "line",
  },
};

// find closes a clause at ";", or at "+" only right after "{}"; fd reads bundled short flags and "--exec=", so "-Hx" opens a clause too,
// while in "-tx" the x is the value of fd's -t, as it is after any of fd's short options that take one.
type Finder = {
  readonly opens: readonly string[];
  readonly batches: boolean;
  readonly respelled: RegExp;
};

const NO_OTHER_SPELLING = /(?!)/;

const FINDERS: Readonly<Record<string, Finder>> = {
  find: {
    opens: ["-exec", "-execdir", "-ok", "-okdir"],
    batches: true,
    respelled: NO_OTHER_SPELLING,
  },
  fd: {
    opens: ["-x", "--exec", "-X", "--exec-batch"],
    batches: false,
    respelled: /^--exec(?:-batch)?=|^-(?:(?![dEetScjo])[A-Za-z])*[xX]/,
  },
};

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

const afterWrapper = (
  words: readonly string[],
  at: number,
  wrapper: Wrapper,
): number | null => {
  let next = at + 1;
  while (
    next < words.length &&
    words[next]!.startsWith("-") &&
    words[next] !== "--"
  ) {
    const option = words[next]!;
    if (wrapper.flags.includes(option)) next += 1;
    else if (wrapper.valued.includes(option)) next += 2;
    else if (
      wrapper.valued.some((flag) => option.startsWith(flag)) ||
      wrapper.long.some((flag) => option.startsWith(flag))
    )
      next += 1;
    else return null;
  }
  if (words[next] === "--") next += 1;
  while (
    wrapper.assignments &&
    next < words.length &&
    ASSIGNMENT.test(words[next]!)
  )
    next += 1;
  return next + wrapper.operands;
};

export type Inner =
  | { readonly kind: "none" }
  | { readonly kind: "inner"; readonly links: readonly string[] }
  | { readonly kind: "unread" };

const NONE: Inner = { kind: "none" };
const UNREAD: Inner = { kind: "unread" };

const innerLinks = (found: readonly string[]): Inner =>
  found.length === 0 ? NONE : { kind: "inner", links: found };

export const commandAt = (words: readonly string[]): number | null => {
  let at = 0;
  while (at < words.length) {
    const word = words[at]!;
    const wrapper = Object.hasOwn(WRAPPERS, word) ? WRAPPERS[word]! : null;
    if (!ASSIGNMENT.test(word) && wrapper === null) return at;
    const next = wrapper === null ? at + 1 : afterWrapper(words, at, wrapper);
    if (next === null) return null;
    if (wrapper !== null && next >= words.length) return at;
    at = next;
  }
  return at;
};

// A wrapper that runs its words runs the next wrapper's words too, so wrappers stacked on one line are peeled together and only the outer one and what they run are judged.
const wrappedOf = (
  words: readonly string[],
  plain: readonly string[],
  at: number,
  wrapper: Wrapper,
): Inner => {
  const after = afterWrapper(plain, at, wrapper);
  if (after === null) return UNREAD;
  if (after >= words.length) return NONE;
  const rest = words.slice(after).join(" ");
  if (wrapper.runs === "line") return innerLinks(links(unquoted(rest)));
  const stacked = plain[after]!;
  return Object.hasOwn(WRAPPERS, stacked)
    ? wrappedOf(words, plain, after, WRAPPERS[stacked]!)
    : innerLinks([rest]);
};

const closesClause = (
  plain: readonly string[],
  at: number,
  finder: Finder,
): boolean =>
  plain[at] === ";" ||
  (finder.batches && plain[at] === "+" && plain[at - 1] === "{}");

const clausesOf = (
  words: readonly string[],
  plain: readonly string[],
  at: number,
  finder: Finder,
): Inner => {
  const clauses: string[][] = [];
  let open: string[] | null = null;
  for (let next = at + 1; next < words.length; next += 1) {
    if (open === null && finder.opens.includes(plain[next]!)) open = [];
    else if (open === null && finder.respelled.test(plain[next]!))
      return UNREAD;
    else if (open !== null && closesClause(plain, next, finder)) {
      clauses.push(open);
      open = null;
    } else if (open !== null) open.push(words[next]!);
  }
  return innerLinks(
    [...clauses, ...(open === null ? [] : [open])]
      .filter((clause) => clause.length > 0)
      .map((clause) => clause.join(" ")),
  );
};

export const innerOf = (link: string): Inner => {
  const words = wordsOf(link);
  const plain = words.map(unquoted);
  const at = plain.findIndex((word) => !ASSIGNMENT.test(word));
  if (at < 0) return NONE;
  const program = plain[at]!;
  if (Object.hasOwn(WRAPPERS, program))
    return wrappedOf(words, plain, at, WRAPPERS[program]!);
  if (Object.hasOwn(FINDERS, program))
    return clausesOf(words, plain, at, FINDERS[program]!);
  return at === 0 ? NONE : innerLinks([words.slice(at).join(" ")]);
};

export const homed = (text: string, home: string): string =>
  text.replace(/\$\{HOME\}|\$HOME(?![A-Za-z0-9_])/g, home);

const REDIRECT = /^[0-9]*[<>]+&?/;

const pathsIn = (word: string, home: string): readonly string[] => {
  // Quoted repetition counts in search patterns are literal, not shell
  // brace expansions. Keep checking every file argument independently.
  const literal = word.includes("/")
    ? word
    : word.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, (quoted) =>
        quoted.replace(/\{(\d+,\d*)\}/g, "($1)"),
      );
  const bare = unquoted(homed(literal, home)).replace(REDIRECT, "");
  const valued = bare.indexOf("=");
  return valued === -1 ? [bare] : [bare, bare.slice(valued + 1)];
};

export const chainLands = (
  chain: readonly string[],
  cwd: string,
  home: string,
  lands: (path: string, here: string) => boolean,
): boolean => {
  let here = cwd;
  for (const link of chain) {
    const words = wordsOf(link);
    if (
      words
        .flatMap((word) => pathsIn(word, home))
        .some((path) => path !== "" && lands(path, here))
    )
      return true;
    const target =
      unquoted(words[0] ?? "") === "cd" && words[1] !== undefined
        ? landing(pathsIn(words[1], home)[0]!, here, home)
        : null;
    here = target ?? here;
  }
  return false;
};

const GROUPING: readonly string[] = [
  "{",
  "}",
  "(",
  ")",
  "!",
  "if",
  "then",
  "else",
  "elif",
  "fi",
  "while",
  "until",
  "do",
  "done",
];

const redirectAt = (word: string): number => {
  let quote: string | null = null;
  for (let at = 0; at < word.length; at += 1) {
    const char = word[at]!;
    if (quote !== null) quote = char === quote ? null : quote;
    else if (char === "\\") at += 1;
    else if (char === "'" || char === '"') quote = char;
    else if ((char === "<" || char === ">") && word[at + 1] !== "(") return at;
  }
  return -1;
};

const withoutRedirections = (words: readonly string[]): string[] => {
  const kept: string[] = [];
  for (let at = 0; at < words.length; at += 1) {
    const word = words[at]!;
    const found = redirectAt(word);
    if (found === -1) {
      kept.push(word);
      continue;
    }
    const before = word.slice(0, found);
    if (!/^(?:[0-9]*|&)$/.test(before)) kept.push(before);
    if (word.slice(found).replace(/^[<>&|]+/, "") === "") at += 1;
  }
  return kept;
};

const ungrouped = (words: string[]): readonly string[] => {
  let from = 0;
  while (from < words.length && GROUPING.includes(words[from]!)) from += 1;
  let to = words.length;
  while (to > from && GROUPING.includes(words[to - 1]!)) to -= 1;
  const kept = words.slice(from, to);
  if (kept.length === 0) return kept;
  kept[0] = kept[0]!.replace(/^\(+/, "");
  kept[kept.length - 1] = kept[kept.length - 1]!.replace(/\)+$/, "");
  return kept.filter((word) => word !== "");
};

export const commandWords = (link: string): readonly string[] =>
  ungrouped(withoutRedirections(wordsOf(link)));

const closingAt = (line: string, from: number): number => {
  let depth = 1;
  for (let at = from; at < line.length; at += 1) {
    if (line[at] === "(") depth += 1;
    if (line[at] === ")") depth -= 1;
    if (depth === 0) return at;
  }
  return line.length;
};

export const substitutions = (line: string): readonly string[] => {
  const found: string[] = [];
  let single = false;
  let double = false;
  for (let at = 0; at < line.length; at += 1) {
    const char = line[at]!;
    if (single) {
      single = char !== "'";
    } else if (char === "\\") {
      at += 1;
    } else if (char === "'" && !double) {
      single = true;
    } else if (char === '"') {
      double = !double;
    } else if (char === "`") {
      const close = line.indexOf("`", at + 1);
      const end = close === -1 ? line.length : close;
      found.push(line.slice(at + 1, end));
      at = end;
    } else if (
      "$<>".includes(char) &&
      line[at + 1] === "(" &&
      line[at + 2] !== "("
    ) {
      const end = closingAt(line, at + 2);
      found.push(line.slice(at + 2, end));
      at = end;
    }
  }
  return found;
};
