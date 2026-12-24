import { links, unquoted } from "./shell";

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

const GIT_DIRECTORY =
  /(?:^|[\s/=~{,])(?:\.git(?:\/|$|[\s,}])|\.?gitconfig(?:$|[\s,}])|git\/config(?:$|[\s,}]))/i;
const GLOBBED_DOTFILE = /(?:^|[\s/=~{,])\.[^\s/]*[*?[{]/;

export const namesGitFiles = (text: string): boolean => {
  const shell = text.replace(/["'\\]/g, "");
  return GIT_DIRECTORY.test(shell) || GLOBBED_DOTFILE.test(shell);
};

type GitCall = {
  readonly named: string;
  readonly before: readonly string[];
  readonly global: readonly string[];
  readonly subcommand: string | null;
  readonly rest: readonly string[];
};

const plainWords = (link: string): readonly string[] =>
  wordsOf(link).map((word) => word.replace(/["']/g, ""));

const isGit = (word: string): boolean => /(?:^|\/)git$/.test(word);

const gitCallOf = (link: string): GitCall | null => {
  const words = plainWords(link);
  const command = commandAt(words);
  if (command === null || !isGit(words[command] ?? "")) return null;
  let at = command + 1;
  while (at < words.length && words[at]!.startsWith("-"))
    at += [
      "-c",
      "-C",
      "--config-env",
      "--git-dir",
      "--work-tree",
      "--namespace",
      "--exec-path",
    ].includes(words[at]!)
      ? 2
      : 1;
  return {
    named: words[command]!,
    before: words.slice(0, command),
    global: words.slice(command + 1, at),
    subcommand: words[at] ?? null,
    rest: words.slice(at + 1),
  };
};

const PROGRAM_OPTIONS: readonly string[] = [
  "upload-pack",
  "receive-pack",
  "exec",
];
const NEVER_READ_ONLY: readonly string[] = [
  ...PROGRAM_OPTIONS,
  "output",
  "ext-diff",
  "no-index",
  "contents",
  "update-head-ok",
  "refmap",
  "prune-tags",
  "textconv",
];
const EXACT: readonly string[] = ["prune"];

const abbreviates = (word: string, options: readonly string[]): boolean => {
  const name = word.startsWith("--") ? word.slice(2).split("=")[0]! : "";
  return (
    name !== "" &&
    !EXACT.includes(name) &&
    options.some((option) => option.startsWith(name))
  );
};

const PROGRAM_KEY =
  /(?:^|[\s.=])(?:core\.(?:sshcommand|fsmonitor|hookspath|pager|editor|askpass|gitproxy|alternaterefscommand)|alias\.|diff\.(?:[^=\s]*\.)?(?:external|textconv|command)|filter\.|gpg\.(?:[^=\s]*\.)?program|credential\.|pager\.|sequence\.editor|uploadpack\.|receivepack\.|merge\.[^=\s]*\.driver|protocol\.ext)/i;

const PACK_PROGRAM_SHORT: readonly string[] = [
  "clone",
  "fetch",
  "ls-remote",
  "archive",
  "pull",
];

export const PLANTED =
  "Git told to run a program the call chose (a config, alias, hooks path or pack program): a pattern cannot vouch for it.";

export const plantsProgram = (link: string): boolean => {
  const words = plainWords(link);
  if (!words.some(isGit)) return false;
  if (
    words.some(
      (word) =>
        /^GIT_[A-Za-z0-9_]*=/.test(word) ||
        /^--(?:config-env|exec-path)(?:=|$)/.test(word) ||
        abbreviates(word, PROGRAM_OPTIONS) ||
        PROGRAM_KEY.test(word),
    )
  )
    return true;
  if (
    words.some(
      (word, at) => word === "-c" && (words[at + 1] ?? "").includes("="),
    )
  )
    return true;
  const git = gitCallOf(link);
  return (
    git !== null &&
    git.subcommand !== null &&
    PACK_PROGRAM_SHORT.includes(git.subcommand) &&
    git.rest.some((word) => word === "-u" || /^-[A-Za-z]*u/.test(word))
  );
};

const OUTSIDE_THE_TREE = /^(?:\/|~|\.\.(?:\/|$))|\/\.\.(?:\/|$)/;
const BRANCH_LISTING: ReadonlySet<string> = new Set([
  "--list",
  "-l",
  "-a",
  "--all",
  "-r",
  "--remotes",
  "--show-current",
  "-v",
  "-vv",
]);
const listed = (rest: readonly string[]): boolean =>
  rest.includes("--list") || rest.includes("-l");

const positionalsOf = (rest: readonly string[]): readonly string[] => {
  const end = rest.indexOf("--");
  const options = end < 0 ? rest : rest.slice(0, end);
  return [
    ...options.filter((word) => !word.startsWith("-")),
    ...(end < 0 ? [] : rest.slice(end + 1)),
  ];
};

const runsNoProgram = (rest: readonly string[]): boolean =>
  !rest.some((word) => /^-[A-Za-z]*[uO]/.test(word));

const READS: Readonly<Record<string, (rest: readonly string[]) => boolean>> = {
  log: () => true,
  show: () => true,
  diff: (rest) =>
    positionalsOf(rest).length !== 2 &&
    !rest.some((word) => OUTSIDE_THE_TREE.test(word)),
  status: () => true,
  "rev-parse": () => true,
  "ls-files": () => true,
  "cat-file": () => true,
  blame: () => true,
  "merge-base": runsNoProgram,
  describe: () => true,
  shortlog: () => true,
  branch: (rest) =>
    rest.every(
      (word) =>
        BRANCH_LISTING.has(word) || (!word.startsWith("-") && listed(rest)),
    ),
  tag: (rest) =>
    (rest[0] === "-l" || rest[0] === "--list") &&
    rest.slice(1).every((word) => !word.startsWith("-")),
  remote: (rest) =>
    rest.length === 0 || (rest.length === 1 && rest[0] === "-v"),
  worktree: (rest) =>
    rest[0] === "list" &&
    rest.slice(1).every((word) => word === "--porcelain" || word === "-v"),
  reflog: (rest) => rest[0] === "show",
  "rev-list": runsNoProgram,
  "for-each-ref": runsNoProgram,
  "show-ref": runsNoProgram,
  "ls-tree": runsNoProgram,
  "name-rev": runsNoProgram,
  cherry: runsNoProgram,
  "range-diff": runsNoProgram,
  "count-objects": runsNoProgram,
  "verify-commit": runsNoProgram,
  "verify-tag": runsNoProgram,
};

const EXPANDS = /[{}*?[\]]|^~/;
const UNSAFE = /\$|`|<|>|\\/;

export const isReadOnlyGit = (link: string): boolean => {
  if (UNSAFE.test(link) || namesGitFiles(link) || plantsProgram(link))
    return false;
  if (
    wordsOf(link).some((word) =>
      EXPANDS.test(word.replace(/'[^']*'|"[^"]*"/g, "")),
    )
  )
    return false;
  const git = gitCallOf(link);
  if (
    git === null ||
    git.named !== "git" ||
    git.before.length > 0 ||
    git.global.some((option) => option !== "--no-pager") ||
    git.subcommand === null
  )
    return false;
  if (git.rest.some((word) => abbreviates(word, NEVER_READ_ONLY))) return false;
  const reads = Object.hasOwn(READS, git.subcommand)
    ? READS[git.subcommand]!
    : null;
  return reads !== null && reads(git.rest);
};
