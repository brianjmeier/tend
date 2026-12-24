import type { Gated } from "tend";

import {
  chainLands,
  commandAt,
  commandWords,
  innerOf,
  landing,
  links,
  readings,
  substitutions,
  unquoted,
} from "./shell";

export const WHOLE_ENVIRONMENT =
  "A whole environment holds the keys and tokens of the session it came from, and every server started from it inherits them, so no Tendy prints one, and no rule or decision changes that: ask for one variable by its name, as printenv HOME, and learn what a local server is from its port, with lsof -i :<port> and ps -o pid,lstart,command -p <pid>, or from servers.held for one you leased";

const ENVIRON_FILE = /^\/proc\/[^/]+(?:\/task\/[^/]+)?\/environ$/;

const PART = "(?:\\$\\([^)]*\\)|`[^`]*`|[^\\s/]+)";

const ENVIRON_NAMED = new RegExp(
  `/proc/${PART}(?:/task/${PART})?/environ(?![A-Za-z0-9_.\\-])`,
);

const SHELLS: readonly string[] = ["sh", "bash", "zsh", "dash", "ksh"];

const SCRIPT = /^-[A-Za-z]*c[A-Za-z]*$/;

const PS_DASHED_VALUED = "oOptUuGgCkqs";

const PS_BSD_VALUED = "oOptUk";

const PS_LONG_FLAGS: readonly string[] = [
  "--forest",
  "--headers",
  "--no-headers",
  "--deselect",
  "--cumulative",
  "--help",
  "--info",
  "--version",
];

const named = (word: string): string =>
  word.includes("=") ? word : word.slice(word.lastIndexOf("/") + 1);

const operands = (rest: readonly string[]): readonly string[] =>
  rest.filter((word) => !word.startsWith("-") && !word.startsWith("+"));

type Cluster = "environment" | "valued" | "plain";

const clusterOf = (letters: string, shows: string, valued: string): Cluster => {
  for (const [at, letter] of [...letters].entries()) {
    if (letter === shows) return "environment";
    if (valued.includes(letter))
      return at === letters.length - 1 ? "valued" : "plain";
  }
  return "plain";
};

const psShowsEnvironment = (rest: readonly string[]): boolean => {
  for (let at = 0; at < rest.length; at += 1) {
    const word = rest[at]!;
    const cluster = ((): Cluster => {
      if (word.startsWith("--"))
        return word.includes("=") || PS_LONG_FLAGS.includes(word)
          ? "plain"
          : "valued";
      if (word.startsWith("-"))
        return clusterOf(word.slice(1), "E", PS_DASHED_VALUED);
      return /^[A-Za-z]+$/.test(word)
        ? clusterOf(word, "e", PS_BSD_VALUED)
        : "plain";
    })();
    if (cluster === "environment") return true;
    if (cluster === "valued") at += 1;
  }
  return false;
};

const declaresAll = (rest: readonly string[]): boolean => {
  const flags = rest.join("").replace(/[-+]/g, "");
  return operands(rest).length === 0 && !/^[fF]+$/.test(flags);
};

const PRINTS: Readonly<Record<string, (rest: readonly string[]) => boolean>> = {
  env: () => true,
  printenv: (rest) => operands(rest).length === 0,
  set: (rest) => rest.length === 0,
  export: (rest) => operands(rest).length === 0,
  readonly: (rest) => operands(rest).length === 0,
  declare: declaresAll,
  typeset: declaresAll,
  ps: psShowsEnvironment,
  launchctl: (rest) => rest[0] === "print" || rest[0] === "export",
};

const scriptOf = (rest: readonly string[]): string | null => {
  for (let at = 0; at < rest.length && rest[at]!.startsWith("-"); at += 1)
    if (SCRIPT.test(rest[at]!)) return rest[at + 1] ?? null;
  return null;
};

const printsAll = (link: string): boolean => {
  const bare = commandWords(link);
  const words = bare.map(unquoted);
  const at = commandAt(words.map(named));
  if (at === null || at >= words.length) return false;
  const program = named(words[at]!);
  const rest = words.slice(at + 1);
  if (Object.hasOwn(PRINTS, program) && PRINTS[program]!(rest)) return true;
  const script = SHELLS.includes(program) ? scriptOf(rest) : null;
  if (script !== null && links(script).some(printsAll)) return true;
  const inner = innerOf(bare.join(" "));
  return inner.kind === "inner" && inner.links.some(printsAll);
};

const environFile = (path: string, cwd: string, home: string): boolean =>
  ENVIRON_FILE.test(landing(path, cwd, home) ?? "");

const linesIn = (line: string): readonly string[] => [
  line,
  ...substitutions(line).flatMap(linesIn),
];

const linePrints = (line: string, cwd: string, home: string): boolean =>
  ENVIRON_NAMED.test(unquoted(line)) ||
  readings(line).some(
    (chain) =>
      chain.some(printsAll) ||
      chainLands(chain, cwd, home, (path, here) =>
        environFile(path, here, home),
      ),
  );

export const printsEnvironment = (gated: Gated, home: string): boolean => {
  if (gated.kind === "command")
    return linesIn(gated.line).some((line) =>
      linePrints(line, gated.cwd, home),
    );
  return (
    gated.kind === "program" &&
    gated.subject !== null &&
    environFile(gated.subject, gated.cwd, home)
  );
};
