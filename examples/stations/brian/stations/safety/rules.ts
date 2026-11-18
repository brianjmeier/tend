import { posix } from "node:path";

import type { GatedCall, GatedCallKind } from "tend";

import { TIERS, type TierName } from "./tiers";

export { TIERS, type TierName };
export type Tiers = Readonly<Record<TierName, readonly string[]>>;
export type Rules = Readonly<Record<GatedCallKind, Tiers>>;
export type Verdict = { tier: "allow" | "deny" | "check"; reason: string };
export type RulesFile = Readonly<Record<string, unknown>>;

const KINDS: readonly GatedCallKind[] = ["shell", "edit", "read", "mcp", "tend", "web", "other"];
const TEND_KINDS = KINDS.filter((kind) => kind !== "shell");
export const NO_TIERS: Tiers = { allow: [], deny: [], check: [], denyAbsolute: [] };
export const EMPTY_RULES: Rules = Object.fromEntries(KINDS.map((kind) => [kind, NO_TIERS])) as Rules;
const UNMATCHED = "No allow, deny or check rule matched.";
const UNVOUCHED = "Substitution, expansion or redirection: a pattern cannot vouch for it.";
const HARMLESS_REDIRECTIONS = /\s*(?:\d*>&\d+|&?\d*>\s*\/dev\/null)/g;
const UNSAFE = /\$\(|`|<\(|>\(|>/;
const PATH_KINDS: readonly GatedCallKind[] = ["edit", "read"];
const GIT_FILES: Verdict = { tier: "check", reason: "Git's own files: a pattern cannot vouch for a change to them." };
const GIT_DIRECTORY = /(?:^|[\s/=~{,])(?:\.git(?:\/|$|[\s,}])|\.?gitconfig(?:$|[\s,}])|git\/config(?:$|[\s,}]))/i;
const GLOBBED_DOTFILE = /(?:^|[\s/=~{,])\.[^\s/]*[*?[{]/;
const namesGitFiles = (text: string): boolean => {
	const shell = text.replace(/["'\\]/g, "");
	return GIT_DIRECTORY.test(shell) || GLOBBED_DOTFILE.test(shell);
};
const allowedOutsideGit = (verdict: Verdict, ...texts: readonly string[]): Verdict => verdict.tier === "allow" && texts.some(namesGitFiles) ? GIT_FILES : verdict;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const decodeTiers = (value: unknown, where: string): Tiers => {
	if (value === undefined) return NO_TIERS;
	if (!isRecord(value)) throw new Error(`${where} must be an object of pattern lists`);
	const stray = Object.keys(value).find((key) => !(TIERS as readonly string[]).includes(key));
	if (stray !== undefined) throw new Error(`${where} takes allow, deny, check and denyAbsolute, not "${stray}"`);
	const listOf = (tier: TierName): readonly string[] => {
		const list = value[tier];
		if (list === undefined) return [];
		if (!Array.isArray(list) || !list.every((pattern) => typeof pattern === "string" && pattern.trim() !== "")) throw new Error(`${where}.${tier} must be a list of patterns`);
		return list as string[];
	};
	return { allow: listOf("allow"), deny: listOf("deny"), check: listOf("check"), denyAbsolute: listOf("denyAbsolute") };
};

const decodeBash = (value: unknown): Tiers => {
	if (value === undefined) return NO_TIERS;
	if (!isRecord(value)) throw new Error("bash must be an object of pattern lists");
	const known = Object.fromEntries(TIERS.filter((tier) => Object.hasOwn(value, tier)).map((tier) => [tier, value[tier]]));
	return decodeTiers(known, "bash");
};

export const decodeRules = (file: unknown): Rules => {
	if (!isRecord(file)) throw new Error("The rules file must be a JSON object.");
	const tend = file.tend === undefined ? {} : file.tend;
	if (!isRecord(tend)) throw new Error("tend must be an object of kinds");
	const stray = Object.keys(tend).find((key) => !(TEND_KINDS as readonly string[]).includes(key));
	if (stray !== undefined) throw new Error(`tend names no kind "${stray}"`);
	return {
		shell: decodeBash(file.bash),
		...Object.fromEntries(TEND_KINDS.map((kind) => [kind, decodeTiers(tend[kind], `tend.${kind}`)])),
	} as Rules;
};

const globToRegex = (pattern: string): RegExp =>
	new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);

const specificity = (pattern: string): number => pattern.replace(/\*/g, "").length + (pattern.includes("*") ? 0 : 10000);

const STRICTNESS: Readonly<Record<"allow" | "deny" | "check", number>> = { deny: 3, check: 2, allow: 1 };

const expanded = (pattern: string, cwd: string | null, home: string): string | null => {
	if (pattern.includes("{cwd}") && cwd === null) return null;
	const rooted = pattern.startsWith("~/") ? `${home}${pattern.slice(1)}` : pattern;
	return cwd === null ? rooted : rooted.replaceAll("{cwd}", cwd);
};

const matches = (pattern: string, subject: string, cwd: string | null, home: string): boolean => {
	const concrete = expanded(pattern, cwd, home);
	return concrete !== null && globToRegex(concrete).test(subject);
};

const matchOf = (tiers: Tiers, subject: string, cwd: string | null, home: string): Verdict | null => {
	const absolute = tiers.denyAbsolute.find((pattern) => matches(pattern, subject, cwd, home));
	if (absolute !== undefined) return { tier: "deny", reason: `Matched absolute deny ${absolute}` };
	const matched = (["allow", "deny", "check"] as const).flatMap((tier) =>
		tiers[tier].filter((pattern) => matches(pattern, subject, cwd, home)).map((pattern) => ({ tier, pattern, score: specificity(pattern) })));
	const [best] = matched.sort((a, b) => b.score - a.score || STRICTNESS[b.tier] - STRICTNESS[a.tier]);
	return best === undefined ? null : { tier: best.tier, reason: `Matched ${best.pattern}` };
};

const classifyOne = (tiers: Tiers, subject: string, cwd: string | null, home: string): Verdict =>
	matchOf(tiers, subject, cwd, home) ?? { tier: "check", reason: UNMATCHED };

const stricter = (shared: Verdict | null, project: Verdict | null): Verdict | null => {
	if (project === null || project.tier === "allow") return shared;
	if (shared === null) return project;
	return STRICTNESS[project.tier] > STRICTNESS[shared.tier] ? project : shared;
};

const SEPARATORS = ["&&", "||", ";", "|", "&", "\r\n", "\n"] as const;
const LINE_BREAK = /^\\?[\r\n]/;

const unquotedPiecesOf = (command: string): readonly string[] | null => {
	const pieces: string[] = [];
	let piece = "";
	let quote: "'" | '"' | null = null;
	for (let at = 0; at < command.length; at += 1) {
		const char = command[at]!;
		if (quote !== null && LINE_BREAK.test(command.slice(at, at + 2))) return null;
		if (quote === null && command.startsWith("$'", at)) return null;
		if (quote === "'") {
			piece += char;
			if (char === "'") quote = null;
			continue;
		}
		if (char === "\\" && at + 1 < command.length) {
			piece += command.slice(at, at + 2);
			at += 1;
			continue;
		}
		if (quote === '"') {
			piece += char;
			if (char === '"') quote = null;
			continue;
		}
		if (char === "'" || char === '"') {
			quote = char;
			piece += char;
			continue;
		}
		const separator = SEPARATORS.find((candidate) => command.startsWith(candidate, at));
		if (separator === undefined) {
			piece += char;
			continue;
		}
		pieces.push(piece);
		piece = "";
		at += separator.length - 1;
	}
	if (quote !== null) return null;
	pieces.push(piece);
	return pieces;
};

const segmentsOf = (command: string): readonly string[] => {
	const bare = command.replace(HARMLESS_REDIRECTIONS, "");
	const segments = (unquotedPiecesOf(bare) ?? bare.split(/&&|\|\||;|\||&|\r?\n/))
		.map((segment) => segment.replace(/\s+/g, " ").trim())
		.filter(Boolean);
	return segments.length === 0 ? [""] : segments;
};

const GLOBS = "{}*?[]";

const startsOtherHome = (segment: string, at: number): boolean =>
	segment[at] === "~" && (at === 0 || segment[at - 1] === " ") && at + 1 < segment.length && !"/ ".includes(segment[at + 1]!);

const expandsAnywhere = (segment: string): boolean => {
	let quote: "'" | '"' | null = null;
	for (let at = 0; at < segment.length; at += 1) {
		const char = segment[at]!;
		if (quote === "'") {
			if (char === "'") quote = null;
			continue;
		}
		if (char === "\\") {
			at += 1;
			continue;
		}
		if (char === "$") return true;
		if (char === '"') quote = quote === null ? '"' : null;
		else if (quote === null && char === "'") quote = "'";
		else if (quote === null && (GLOBS.includes(char) || startsOtherHome(segment, at))) return true;
	}
	return false;
};

const segmentVerdict = (tiers: Tiers, project: Tiers, segment: string, cwd: string | null, home: string): Verdict => {
	const verdict = stricter(matchOf(tiers, segment, cwd, home), matchOf(project, segment, cwd, home)) ?? { tier: "check" as const, reason: UNMATCHED };
	const guarded = allowedOutsideGit(verdict, segment, cwd ?? "");
	return guarded.tier === "allow" && (UNSAFE.test(segment) || expandsAnywhere(segment)) ? { tier: "check", reason: UNVOUCHED } : guarded;
};

const READ_ONLY_GIT: Verdict = { tier: "allow", reason: "Read-only git: no review needed." };
const NEVER_READ_ONLY: readonly string[] = ["output", "ext-diff", "no-index", "contents", "upload-pack", "receive-pack", "exec", "update-head-ok", "refmap", "prune-tags"];
const EXACT_READS: readonly string[] = ["prune"];
const OUTSIDE_THE_TREE = /^(?:\/|~|\.\.(?:\/|$))|\/\.\.(?:\/|$)/;
const BRANCH_LISTING: ReadonlySet<string> = new Set(["--list", "-l", "-a", "--all", "-r", "--remotes", "--show-current", "-v", "-vv"]);
const LISTED = (rest: readonly string[]): boolean => rest.includes("--list") || rest.includes("-l");

const isNeverReadOnly = (word: string): boolean => {
	const name = word.startsWith("--") ? word.slice(2).split("=")[0]! : "";
	return name !== "" && !EXACT_READS.includes(name) && NEVER_READ_ONLY.some((option) => option.startsWith(name));
};

const positionalsOf = (rest: readonly string[]): readonly string[] => {
	const end = rest.indexOf("--");
	const options = end < 0 ? rest : rest.slice(0, end);
	return [...options.filter((word) => !word.startsWith("-")), ...(end < 0 ? [] : rest.slice(end + 1))];
};

const EXPANDS = /[{}*?[\]]|^~/;
const expandsInShell = (word: string): boolean => EXPANDS.test(word.replace(/'[^']*'|"[^"]*"/g, ""));

const READ_ONLY_SUBCOMMANDS: Readonly<Record<string, (rest: readonly string[]) => boolean>> = {
	log: () => true,
	show: () => true,
	diff: (rest) => positionalsOf(rest).length !== 2 && !rest.some((word) => OUTSIDE_THE_TREE.test(word)),
	status: () => true,
	"rev-parse": () => true,
	"ls-files": () => true,
	"cat-file": () => true,
	blame: () => true,
	"merge-base": () => true,
	describe: () => true,
	shortlog: () => true,
	branch: (rest) => rest.every((word) => BRANCH_LISTING.has(word) || (!word.startsWith("-") && LISTED(rest))),
	tag: (rest) => (rest[0] === "-l" || rest[0] === "--list") && rest.slice(1).every((word) => !word.startsWith("-")),
	remote: (rest) => rest.length === 0 || (rest.length === 1 && rest[0] === "-v"),
	worktree: (rest) => rest[0] === "list" && rest.slice(1).every((word) => word === "--porcelain" || word === "-v"),
	reflog: (rest) => rest[0] === "show",
};

const isReadOnlyGit = (segment: string): boolean => {
	if (UNSAFE.test(segment) || wordsOf(segment).some(expandsInShell)) return false;
	const words = wordsOf(segment).map((word) => word.replace(/["']/g, ""));
	if (words[0] !== "git" || words.some((word) => /[$`\\]/.test(word) || isNeverReadOnly(word))) return false;
	const [subcommand, ...rest] = words.slice(words[1] === "--no-pager" ? 2 : 1);
	const reads = subcommand === undefined || !Object.hasOwn(READ_ONLY_SUBCOMMANDS, subcommand) ? null : READ_ONLY_SUBCOMMANDS[subcommand]!;
	return reads !== null && reads(rest);
};

const landingOf = (subject: string, cwd: string | null): string =>
	posix.isAbsolute(subject) ? posix.normalize(subject) : cwd === null ? subject : posix.resolve(cwd, subject);

export const readsOnlyGit = (call: Pick<GatedCall, "kind" | "subject">): boolean => {
	if (call.kind !== "shell") return false;
	const segments = segmentsOf(call.subject);
	return segments.length === 1 && isReadOnlyGit(segments[0]!);
};

export const classify = (rules: Rules, project: Tiers, call: Pick<GatedCall, "kind" | "subject" | "cwd">, home: string, gitRisk: string | null): Verdict => {
	const tiers = rules[call.kind];
	if (call.kind === "edit") {
		const landing = landingOf(call.subject, call.cwd);
		return allowedOutsideGit(classifyOne(tiers, landing, call.cwd, home), landing);
	}
	if (PATH_KINDS.includes(call.kind)) return classifyOne(tiers, landingOf(call.subject, call.cwd), call.cwd, home);
	if (call.kind !== "shell") return classifyOne(tiers, call.subject, call.cwd, home);
	const segments = segmentsOf(call.subject);
	const verdicts = segments.map((segment) => ({ segment, verdict: segmentVerdict(tiers, project, segment, call.cwd, home) }));
	const denied = verdicts.find(({ verdict }) => verdict.tier === "deny");
	if (denied !== undefined) return segments.length > 1 ? { tier: "deny", reason: `${denied.verdict.reason} (segment: ${denied.segment})` } : denied.verdict;
	const checked = verdicts.find(({ verdict }) => verdict.tier === "check");
	if (checked !== undefined && checked.verdict.reason === UNMATCHED && segments.length === 1 && isReadOnlyGit(checked.segment)) return gitRisk === null ? READ_ONLY_GIT : { tier: "check", reason: gitRisk };
	if (checked !== undefined) return checked.verdict;
	return segments.length > 1 ? { tier: "allow", reason: "Every link of the chain is allowed." } : verdicts[0]!.verdict;
};

const listAt = (file: RulesFile, kind: GatedCallKind, tier: TierName): readonly string[] => {
	const holder = kind === "shell" ? file.bash : isRecord(file.tend) ? file.tend[kind] : undefined;
	const list = isRecord(holder) ? holder[tier] : undefined;
	return Array.isArray(list) ? (list as string[]) : [];
};

const withList = (file: RulesFile, kind: GatedCallKind, tier: TierName, list: readonly string[]): RulesFile => {
	if (kind === "shell") return { ...file, bash: { ...(isRecord(file.bash) ? file.bash : {}), [tier]: list } };
	const tend = isRecord(file.tend) ? file.tend : {};
	const holder = isRecord(tend[kind]) ? (tend[kind] as Record<string, unknown>) : {};
	return { ...file, tend: { ...tend, [kind]: { ...holder, [tier]: list } } };
};

export const withRule = (file: RulesFile, kind: GatedCallKind, tier: TierName, pattern: string): RulesFile => {
	const list = listAt(file, kind, tier);
	return list.includes(pattern) ? file : withList(file, kind, tier, [...list, pattern]);
};

export const withoutRule = (file: RulesFile, kind: GatedCallKind, tier: TierName, pattern: string): RulesFile =>
	withList(file, kind, tier, listAt(file, kind, tier).filter((candidate) => candidate !== pattern));

const bashOf = (file: RulesFile): Readonly<Record<string, unknown>> => (isRecord(file.bash) ? file.bash : {});

const listOf = (bash: Readonly<Record<string, unknown>>, tier: TierName): readonly string[] => {
	const list = bash[tier];
	return Array.isArray(list) ? (list as string[]) : [];
};

const branchesOf = (bash: Readonly<Record<string, unknown>>): readonly string[] | null =>
	Array.isArray(bash.pushAllowBranches) ? (bash.pushAllowBranches as string[]) : null;

export const narrowedBranches = (shared: readonly string[] | null, project: readonly string[] | null): readonly string[] | null => {
	if (shared === null) return project;
	if (project === null) return shared;
	return shared.filter((branch) => project.includes(branch));
};

const NARROWING: readonly TierName[] = ["deny", "denyAbsolute", "check"];

export type ProjectRules = { file: RulesFile; project: Tiers; pushAllowBranches: readonly string[] | null };

const isPatterns = (value: unknown): boolean => Array.isArray(value) && value.every((pattern) => typeof pattern === "string" && pattern.trim() !== "");

const wellFormed = (project: RulesFile): boolean => {
	if (project.bash !== undefined && !isRecord(project.bash)) return false;
	const own = bashOf(project);
	return [...TIERS, "pushAllowBranches"].every((key) => own[key] === undefined || isPatterns(own[key]));
};

export const withProject = (shared: RulesFile, project: RulesFile): ProjectRules | null => {
	if (!wellFormed(project)) return null;
	const base = bashOf(shared);
	const own = bashOf(project);
	return {
		file: shared,
		project: { ...NO_TIERS, ...Object.fromEntries(NARROWING.map((tier) => [tier, listOf(own, tier)])) },
		pushAllowBranches: narrowedBranches(branchesOf(base), branchesOf(own)),
	};
};

const VALUE_FLAGS: readonly string[] = ["-o", "--push-option", "--receive-pack", "--exec", "--repo", "--signed"];
const UNVERIFIABLE = "Push shape not statically verifiable: use an explicit `git push <remote> <branch>` or `HEAD:<branch>` form.";
const PUSH_WORD = /\b(?:push|send-pack)\b/;
const PUSH_COMMAND_WORD = /(?<![\w./:@~^-])(?:push|send-pack)(?![\w./:@~^-])/;
const RUNS_A_COMMAND_LONG: readonly string[] = ["--upload-pack", "--receive-pack", "--exec", "--open-files-in-pager"];
const RUNS_A_COMMAND_SHORT = /^-[^-]*[Ou]/;
const runsACommand = (quoted: string): boolean => {
	const word = quoted.replace(/["'\\]/g, "");
	const name = word.split("=")[0]!;
	return /[$`]/.test(word) || RUNS_A_COMMAND_SHORT.test(word) || (name.length > 2 && RUNS_A_COMMAND_LONG.some((option) => option.startsWith(name)));
};
const NEVER_PUSHES: ReadonlySet<string> = new Set([
	"add", "blame", "branch", "cat-file", "checkout", "cherry", "commit", "count-objects", "describe", "diff", "fetch", "for-each-ref", "grep", "log",
	"ls-files", "ls-remote", "ls-tree", "merge", "merge-base", "merge-tree", "mv", "name-rev", "notes", "patch-id", "pull", "range-diff", "reset", "restore", "rev-list", "rev-parse",
	"rm", "shortlog", "show", "show-branch", "show-ref", "stash", "status", "switch", "tag", "verify-commit", "verify-tag", "worktree",
]);
const GIT_ANYWHERE = /(?:^|[\s"'`(])(?:\S*\/)?git(?:\s|$)/;
const ALIAS = /alias\./i;
const GIT_COMMANDS: ReadonlySet<string> = new Set([
	"add", "am", "annotate", "apply", "archive", "bisect", "blame", "branch", "bundle", "cat-file", "check-attr", "check-ignore", "check-mailmap",
	"check-ref-format", "checkout", "checkout-index", "cherry", "cherry-pick", "clean", "clone", "column", "commit", "commit-graph", "commit-tree",
	"config", "count-objects", "credential", "describe", "diff", "diff-files", "diff-index", "diff-tree", "difftool", "fetch", "for-each-ref",
	"format-patch", "fsck", "gc", "grep", "hash-object", "help", "init", "interpret-trailers", "log", "ls-files", "ls-remote", "ls-tree", "maintenance",
	"merge", "merge-base", "merge-file", "merge-tree", "mktree", "mv", "name-rev", "notes", "patch-id", "prune", "pull", "push", "range-diff", "read-tree",
	"rebase", "reflog", "remote", "repack", "replace", "rerere", "reset", "restore", "rev-list", "rev-parse", "revert", "rm", "send-pack", "shortlog",
	"show", "show-branch", "show-ref", "sparse-checkout", "stash", "status", "stripspace", "submodule", "subtree", "switch", "symbolic-ref", "tag",
	"update-index", "update-ref", "var", "verify-commit", "verify-tag", "version", "whatchanged", "worktree", "write-tree",
]);
export type UnreadablePush = { token: string; why: string };

const WRAPPED = "a wrapper Safety does not see through";
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
type Wrapper = { flags: readonly string[]; valued: readonly string[]; long: readonly string[]; operands: number; assignments: boolean };
const WRAPPERS: Readonly<Record<string, Wrapper>> = {
	timeout: { flags: ["--preserve-status", "--foreground", "-v", "--verbose"], valued: ["-k", "-s"], long: ["--kill-after=", "--signal="], operands: 1, assignments: false },
	env: { flags: ["-i", "--ignore-environment", "-"], valued: ["-u"], long: ["--unset="], operands: 0, assignments: true },
	nice: { flags: [], valued: ["-n"], long: ["--adjustment="], operands: 0, assignments: false },
	command: { flags: ["-p"], valued: [], long: [], operands: 0, assignments: false },
	nohup: { flags: [], valued: [], long: [], operands: 0, assignments: false },
	time: { flags: ["-p"], valued: [], long: [], operands: 0, assignments: false },
	stdbuf: { flags: [], valued: ["-i", "-o", "-e"], long: ["--input=", "--output=", "--error="], operands: 0, assignments: false },
};

const wordsOf = (segment: string): readonly string[] => {
	const words: string[] = [];
	let word = "";
	let quote: "'" | '"' | null = null;
	for (let at = 0; at < segment.length; at += 1) {
		const char = segment[at]!;
		if (quote === null && char === " ") {
			if (word !== "") words.push(word);
			word = "";
			continue;
		}
		if (char === "\\" && quote !== "'" && at + 1 < segment.length) {
			word += segment.slice(at, at + 2);
			at += 1;
			continue;
		}
		if (quote === null && (char === "'" || char === '"')) quote = char;
		else if (char === quote) quote = null;
		word += char;
	}
	if (quote !== null) return segment.split(" ");
	if (word !== "") words.push(word);
	return words;
};

const afterWrapper = (words: readonly string[], at: number, wrapper: Wrapper): number | null => {
	let next = at + 1;
	while (next < words.length && words[next]!.startsWith("-") && words[next] !== "--") {
		const option = words[next]!;
		if (wrapper.flags.includes(option)) next += 1;
		else if (wrapper.valued.includes(option)) next += 2;
		else if (wrapper.valued.some((flag) => option.startsWith(flag)) || wrapper.long.some((flag) => option.startsWith(flag))) next += 1;
		else return null;
	}
	if (words[next] === "--") next += 1;
	while (wrapper.assignments && next < words.length && ASSIGNMENT.test(words[next]!)) next += 1;
	return next + wrapper.operands;
};

const commandAt = (words: readonly string[]): { at: number; aliased: string | null } | null => {
	let at = 0;
	let aliased: string | null = null;
	while (at < words.length) {
		const word = words[at]!;
		if (ASSIGNMENT.test(word)) {
			if (ALIAS.test(word)) aliased = word;
			at += 1;
			continue;
		}
		const wrapper = Object.hasOwn(WRAPPERS, word) ? WRAPPERS[word]! : null;
		if (wrapper === null) return { at, aliased };
		const next = afterWrapper(words, at, wrapper);
		if (next === null) return null;
		for (const assigned of words.slice(at + 1, next)) if (ALIAS.test(assigned)) aliased = assigned;
		at = next;
	}
	return { at, aliased };
};

type GitCall = { subcommand: string | null; prefix: readonly string[]; globals: readonly string[]; rest: readonly string[]; aliased: string | null; prefixed: boolean; globalOptions: boolean };

const gitCallOf = (segment: string): GitCall | null => {
	const words = wordsOf(segment);
	const command = commandAt(words);
	if (command === null || words[command.at] !== "git") return null;
	let at = command.at + 1;
	let aliased = command.aliased;
	while (at < words.length && words[at]!.startsWith("-")) {
		const option = words[at]!;
		const value = option === "-C" || option === "-c" ? words[at + 1] ?? "" : option;
		if (ALIAS.test(value)) aliased = value;
		at += option === "-C" || option === "-c" ? 2 : 1;
	}
	return { subcommand: words[at] ?? null, prefix: words.slice(0, command.at), globals: words.slice(command.at + 1, at), rest: words.slice(at + 1), aliased, prefixed: command.at > 0, globalOptions: at > command.at + 1 };
};

const mayPush = (git: GitCall): boolean => {
	const readOnly = !git.prefixed && NEVER_PUSHES.has(git.subcommand ?? "") && !git.rest.some(runsACommand);
	const words = readOnly ? git.globals : [...git.prefix, git.subcommand ?? "", ...git.globals, ...git.rest];
	return words.some((word) => PUSH_COMMAND_WORD.test(word));
};

const isUnreadable = (value: unknown): value is UnreadablePush => typeof value === "object" && value !== null && "why" in value;

const plainOf = (word: string): string | UnreadablePush => {
	if (/[$`]/.test(word)) return { token: word, why: "a variable" };
	const plain = /^"([^"\\]*)"$/.exec(word)?.[1] ?? /^'([^']*)'$/.exec(word)?.[1] ?? word;
	return /["'\\]/.test(plain) ? { token: word, why: "quoting Safety does not undo" } : plain;
};

const pushWordsOf = (rest: readonly string[]): { options: readonly string[]; remote: string | null; refspecs: readonly string[] } | UnreadablePush => {
	const options: string[] = [];
	const positional: string[] = [];
	for (const word of rest) {
		const plain = plainOf(word);
		const own = !word.startsWith("-") || word.startsWith("--force-with-lease=");
		if (isUnreadable(plain) && own) return plain;
		const read = isUnreadable(plain) ? word : plain;
		if (VALUE_FLAGS.includes(read)) return { token: read, why: "an option Safety does not follow" };
		if (read.startsWith("-")) options.push(read);
		else positional.push(read);
	}
	return { options, remote: positional[0] ?? null, refspecs: positional.slice(1) };
};

const destinationOf = (refspec: string): string => {
	const target = refspec.replace(/^\+/, "");
	const colon = target.indexOf(":");
	return (colon >= 0 ? target.slice(colon + 1) : target).replace(/^refs\/heads\//, "");
};

const pushDestinationsOf = (rest: readonly string[]): readonly string[] | "unparseable" => {
	const words = pushWordsOf(rest);
	if (isUnreadable(words) || words.refspecs.length === 0) return "unparseable";
	return words.refspecs.map(destinationOf);
};

const destinationsOf = (segment: string): readonly string[] | "unparseable" | null => {
	const git = gitCallOf(segment);
	if (git === null) return GIT_ANYWHERE.test(segment) || PUSH_WORD.test(segment) ? "unparseable" : null;
	if (git.aliased !== null) return "unparseable";
	if (git.subcommand === null) return null;
	if (git.subcommand === "push") return pushDestinationsOf(git.rest);
	if (!GIT_COMMANDS.has(git.subcommand) || mayPush(git)) return "unparseable";
	return null;
};

export const pushRefusal = (branches: readonly string[], subject: string): string | null => {
	const refusals = segmentsOf(subject).flatMap((segment) => {
		const destinations = destinationsOf(segment);
		if (destinations === "unparseable") return [UNVERIFIABLE];
		const bad = destinations === null ? [] : destinations.filter((destination) => !branches.includes(destination));
		return bad.length === 0 ? [] : [`Push destination '${bad.join("', '")}' is not this task's branch (${branches.length > 0 ? branches.join(", ") : "none: this child may not push"}).`];
	});
	return refusals[0] ?? null;
};

const EVERY_BRANCH: readonly string[] = ["--all", "--mirror", "--branches"];
const IMPLICIT: readonly string[] = ["HEAD", "@"];
const PLAIN_BRANCH = /^(?!.*(?:\.\.|@\{|\/\/))[A-Za-z0-9._][A-Za-z0-9._\/-]*$/;
const pushTargetsIn = (segment: string, rest: readonly string[]): readonly string[] | UnreadablePush => {
	const words = pushWordsOf(rest);
	if (isUnreadable(words)) return words;
	const every = words.options.find((option) => EVERY_BRANCH.includes(option));
	if (every !== undefined) return { token: every, why: "every branch" };
	if (words.refspecs.length === 0) return { token: segment, why: "no branch named" };
	const destinations: string[] = [];
	for (const refspec of words.refspecs) {
		const destination = destinationOf(refspec);
		if (IMPLICIT.includes(destination)) return { token: refspec, why: `${destination}, not a branch name` };
		if (!PLAIN_BRANCH.test(destination) || /^(?:refs|heads)\//.test(destination)) return { token: refspec, why: "not a plain branch name" };
		destinations.push(destination);
	}
	return destinations;
};

const FAST_FORWARD_OPTIONS: ReadonlySet<string> = new Set(["-u", "--set-upstream", "-q", "--quiet", "-v", "--verbose", "--no-verify", "--atomic"]);
const FAST_FORWARD_REFSPEC = /^[^+:]+(?::[^+:]+)?$/;
/** Whether a shell command is one `git push` alone (no other command beside it) that only moves branches forward on `origin`: `git` first (no assignment or wrapper before it), no git option before `push`, known-safe options alone, and refspecs that name a source and never force (`+`) or delete (`:branch`). */
export const isFastForwardPush = (subject: string): boolean => {
	const segments = segmentsOf(subject);
	if (segments.length !== 1) return false;
	const git = gitCallOf(segments[0]!);
	if (git === null || git.subcommand !== "push") return false;
	const words = pushWordsOf(git.rest);
	return !git.prefixed && !git.globalOptions && git.aliased === null && !isUnreadable(words) && words.remote === "origin" && words.options.every((option) => FAST_FORWARD_OPTIONS.has(option)) && words.refspecs.every((refspec) => FAST_FORWARD_REFSPEC.test(refspec));
};

/** The branches a shell command pushes to by name, or the part that keeps it from naming them plainly. */
export const pushTargetsOf = (subject: string): readonly string[] | UnreadablePush => {
	const targets: string[] = [];
	for (const segment of segmentsOf(subject)) {
		const git = gitCallOf(segment);
		if (git === null) {
			if (GIT_ANYWHERE.test(segment) && PUSH_WORD.test(segment)) return { token: segment, why: WRAPPED };
			continue;
		}
		if (git.aliased !== null) return { token: git.aliased, why: "an alias" };
		if (git.subcommand === null) continue;
		if (git.subcommand !== "push") {
			if (!GIT_COMMANDS.has(git.subcommand)) return { token: git.subcommand, why: "an alias" };
			if (mayPush(git)) return { token: segment, why: "a git command that may push" };
			continue;
		}
		const found = pushTargetsIn(segment, git.rest);
		if (isUnreadable(found)) return found;
		targets.push(...found);
	}
	return targets;
};

const GH_VALUED: ReadonlySet<string> = new Set(["-X", "--method", "-f", "--raw-field", "-F", "--field", "-H", "--header", "--input", "-q", "--jq", "-t", "--template", "-p", "--preview", "--hostname", "-R", "--repo", "--cache", "-b", "--branch", "-s", "--source"]);
const GH_FIELDS: readonly string[] = ["-f", "--raw-field", "-F", "--field", "--input"];
const GH_WRITES: readonly (readonly [string, string])[] = [["pr", "merge"], ["pr", "update-branch"], ["repo", "sync"]];
const SCRIPTED_GIT = /(?:^|[^\w.-])git(?:[^\w-]|$)/;
const textOf = (word: string): string => {
	const plain = plainOf(word);
	return isUnreadable(plain) ? word : plain;
};
type GhCall = { positional: readonly string[]; method: string | null; hasFields: boolean };
const ghCallOf = (segment: string): GhCall | null => {
	const words = wordsOf(segment);
	const command = commandAt(words);
	if (command === null || !/(?:^|\/)gh$/.test(words[command.at] ?? "")) return null;
	const positional: string[] = [];
	let method: string | null = null;
	let hasFields = false;
	for (let at = command.at + 1; at < words.length; at += 1) {
		const word = textOf(words[at]!);
		if (!word.startsWith("-")) {
			positional.push(word);
			continue;
		}
		const isLong = word.startsWith("--");
		const flag = isLong ? word.split("=")[0]! : word.slice(0, 2);
		const inline = isLong ? (word.includes("=") ? word.slice(word.indexOf("=") + 1) : null) : word.length > 2 ? word.slice(2) : null;
		const value = inline ?? (GH_VALUED.has(flag) ? textOf(words[at + 1] ?? "") : null);
		if (inline === null && GH_VALUED.has(flag)) at += 1;
		if ((flag === "-X" || flag === "--method") && value !== null) method = value.toUpperCase();
		if (GH_FIELDS.includes(flag)) hasFields = true;
	}
	return { positional, method, hasFields };
};
const isGhWrite = (segment: string, gh: GhCall): boolean => {
	const [sub, verb] = gh.positional;
	if (GH_WRITES.some(([group, action]) => group === sub && action === verb)) return true;
	if (sub !== "api") return false;
	if (verb === "graphql") return /\bmutation\b/i.test(segment);
	return (gh.method ?? (gh.hasFields ? "POST" : "GET")) !== "GET";
};

/** The part of a shell command that writes to GitHub around `git push`, or that a script may push with, or null when it does neither. */
export const githubWriteOf = (subject: string): string | null => {
	for (const segment of segmentsOf(subject)) {
		const gh = ghCallOf(segment);
		if (gh !== null && isGhWrite(segment, gh)) return segment;
		if (gh === null && gitCallOf(segment) === null && SCRIPTED_GIT.test(segment) && PUSH_WORD.test(segment)) return segment;
	}
	return null;
};
