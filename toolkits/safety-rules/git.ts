import { commandAt, wordsOf } from "./shell";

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
