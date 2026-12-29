import {
  commandAt,
  commandWords,
  innerOf,
  links,
  unquoted,
} from "../safety-rules/shell";

// What fills a machine when many agents run it at once. Tend also sees a command at work, so this only has to know the usual ones before they start.
const HEAVY: readonly string[] = [
  "next build",
  "vite build",
  "tsc",
  "eslint",
  "knip",
  "jest",
  "vitest",
  "playwright test",
  "pytest",
  "cargo build",
  "cargo check",
  "cargo test",
  "cargo clippy",
  "cargo nextest run",
  "cargo nextest list",
  "go build",
  "go test",
  "swift build",
  "swift test",
  "make",
  "mvn",
  "mvnw",
  "ninja",
  "xcodebuild",
  "gradle",
  "gradlew",
  "docker build",
  "docker buildx build",
  "docker compose build",
];

const MANAGERS: readonly string[] = ["npm", "pnpm", "yarn", "bun"];

// They run a project's scripts by name.
const TASK_RUNNERS: readonly string[] = ["turbo", "nx"];

const SCRIPT =
  /^(?:build|lint|test|typecheck|type-check|check|verify)(?:[:._]|$)/;

// A manager's flags whose value is the next word.
const VALUED: readonly string[] = [
  "--filter",
  "-F",
  "--prefix",
  "--cwd",
  "-C",
  "--dir",
];

// They run the program that follows them, from the project or fetched.
const RUNNERS: readonly (readonly string[])[] = [
  ["npx"],
  ["bunx"],
  ["bun", "x"],
  ["npm", "exec"],
  ["pnpm", "exec"],
  ["pnpm", "dlx"],
  ["yarn", "dlx"],
  ["uv", "run"],
  ["poetry", "run"],
  ["python", "-m"],
  ["python3", "-m"],
];

const nameOf = (program: string): string =>
  program.slice(program.lastIndexOf("/") + 1);

const withoutRunner = (words: readonly string[]): readonly string[] => {
  if (words[0] === "mise") return words.slice(words.indexOf("--") + 1);
  const runner = RUNNERS.find((one) =>
    one.every((word, at) => words[at] === word),
  );
  if (runner === undefined) return words;
  const rest = words.slice(runner.length);
  const at = rest.findIndex((word) => !word.startsWith("-"));
  return at < 0 ? [] : rest.slice(at);
};

const scriptOf = (manager: string, args: readonly string[]): string | null => {
  let at = 0;
  let explicit = false;
  while (at < args.length) {
    const word = args[at]!;
    if (
      VALUED.includes(word) ||
      word === "workspace" ||
      (manager === "npm" && ["-w", "--workspace"].includes(word))
    )
      at += 2;
    else if (word === "run") {
      explicit = true;
      at += 1;
    } else if (word.startsWith("-")) at += 1;
    else return manager === "npm" && !explicit && word === "t" ? "test" : word;
  }
  return null;
};

const isHeavy = (words: readonly string[]): boolean => {
  const [program = "", ...args] = words;
  if (MANAGERS.includes(program))
    return SCRIPT.test(scriptOf(program, args) ?? "");
  if (TASK_RUNNERS.includes(program))
    return args.some((word) => SCRIPT.test(word.split(":").at(-1)!));
  if (args.length === 1) {
    const [option] = args;
    if (program === "make" && option === "help") return false;
    if (
      (option === "--version" || option === "--help") &&
      [
        "tsc",
        "eslint",
        "knip",
        "jest",
        "vitest",
        "pytest",
        "make",
        "mvn",
        "mvnw",
        "ninja",
        "gradle",
        "gradlew",
      ].includes(program)
    )
      return false;
    if (option === "-v" && ["tsc", "make", "mvn", "mvnw"].includes(program))
      return false;
  }
  const line = words.join(" ");
  return HEAVY.some((one) => line === one || line.startsWith(`${one} `));
};

const SHELLS: readonly string[] = ["sh", "bash", "zsh", "dash"];

// Stands for a line break inside quotes, which ends no command.
const QUOTED_BREAK = "\u0001";

const HEREDOC = /^<<-?[ \t]*(?:'([^'\n]+)'|"([^"\n]+)"|\\?([\w.-]+))/;

const COMMENT = /^#[^\n]*/;

const ARITHMETIC = /^\$?\(\((?:[^()\n]|\([^()\n]*\))*\)\)/;

// Where a here-document that ends with each of these rows is over.
const afterBodies = (line: string, from: number, ends: readonly string[]) => {
  let at = from;
  for (const end of ends) {
    let row: string;
    do {
      const next = line.indexOf("\n", at);
      row = line.slice(at, next < 0 ? line.length : next).trim();
      at = next < 0 ? line.length : next + 1;
    } while (row !== end && at < line.length);
  }
  return at;
};

/** The line as its shell reads it: without comments and what a here-document holds, and with each quoted text on one line. */
const asRead = (line: string): string => {
  // Each $( … ) opens a line of its own, also inside quotes.
  const outer: { readonly quote: string | null; depth: number }[] = [];
  let kept = "";
  let quote: string | null = null;
  let ends: string[] = [];
  let at = 0;
  const inQuotes = (): boolean =>
    quote !== null || outer.some((one) => one.quote !== null);
  while (at < line.length) {
    const char = line[at]!;
    const rest = line.slice(at, at + 2) === "<<" ? line.slice(at) : "";
    const heredoc =
      quote === null && !rest.startsWith("<<<") ? HEREDOC.exec(rest) : null;
    const skipped =
      quote !== null
        ? null
        : char === "#" && /^$|\s$/.test(kept.slice(-1))
          ? COMMENT.exec(line.slice(at))
          : char === "$" || char === "("
            ? ARITHMETIC.exec(line.slice(at))
            : null;
    const inside = outer.at(-1);
    if (heredoc !== null) {
      ends.push((heredoc[1] ?? heredoc[2] ?? heredoc[3])!);
      at += heredoc[0].length;
    } else if (rest.startsWith("<<<")) {
      kept += "<<<";
      at += 3;
    } else if (skipped !== null) {
      at += skipped[0].length;
    } else if (char === "\\" && quote !== "'") {
      kept += line.slice(at, at + 2);
      at += 2;
    } else if (char === "\n" && quote === null && ends.length > 0) {
      kept += inQuotes() ? QUOTED_BREAK : "\n";
      at = afterBodies(line, at + 1, ends);
      ends = [];
    } else if (quote !== "'" && line.startsWith("$(", at)) {
      outer.push({ quote, depth: 0 });
      quote = null;
      kept += "$(";
      at += 2;
    } else {
      if (quote === null && inside !== undefined && char === "(")
        inside.depth += 1;
      else if (quote === null && inside !== undefined && char === ")") {
        if (inside.depth > 0) inside.depth -= 1;
        else ({ quote } = outer.pop()!);
      } else if (quote === null && (char === "'" || char === '"')) quote = char;
      else if (char === quote) quote = null;
      kept += char === "\n" && inQuotes() ? QUOTED_BREAK : char;
      at += 1;
    }
  }
  return kept;
};

// What a shell is given to run after -c, or a spelling that holds it, such as -lc.
const givenToShell = (words: readonly string[]): string | null => {
  const [program, ...args] = words;
  if (program === undefined || !SHELLS.includes(nameOf(program))) return null;
  const at = args.findIndex((word) => /^-[a-z]*c$/.test(word));
  return at < 0 ? null : (args[at + 1]?.replaceAll(QUOTED_BREAK, "\n") ?? null);
};

const DEEPEST = 5;

// Each command a line runs, by its program's own name, through the wrappers and shells around it.
const ranBy = (line: string, depth: number): readonly (readonly string[])[] =>
  links(line).flatMap((link): readonly (readonly string[])[] => {
    const inner = innerOf(link);
    if (inner.kind === "inner" && depth < DEEPEST)
      return inner.links.flatMap((one) => ranBy(one, depth + 1));
    const words = commandWords(link).map(unquoted);
    const own = words.slice(commandAt(words) ?? 0);
    const given = givenToShell(own);
    if (given !== null && depth < DEEPEST)
      return ranBy(asRead(given), depth + 1);
    const [program, ...args] = withoutRunner(own);
    return program === undefined ? [] : [[nameOf(program), ...args]];
  });

/** The heavy commands a line runs, each by its program's own name. */
export const heavyIn = (line: string): readonly string[] =>
  ranBy(asRead(line), 0)
    .filter(isHeavy)
    .map((words) => words.join(" ").replaceAll(QUOTED_BREAK, " "));

/** Whether a program outside the one that was started does the work, so what the command uses says nothing. */
export const worksElsewhere = (ran: string): boolean =>
  /(?:^|&& )(?:docker|gradlew?) /.test(ran);
