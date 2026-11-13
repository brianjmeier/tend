import { posix } from "node:path";

export type GitFiles = { read(path: string): Promise<string | null>; list(path: string): Promise<readonly string[] | null> };

type Entry = { file: string; section: string; subsection: string | null; name: string; value: string | null };
type Repo = { gitDir: string; commonDir: string; worktree: string | null };

const SYSTEM_CONFIGS: readonly string[] = [
	"/etc/gitconfig",
	"/opt/homebrew/etc/gitconfig",
	"/usr/local/etc/gitconfig",
	"/Applications/Xcode.app/Contents/Developer/usr/share/git-core/gitconfig",
	"/Library/Developer/CommandLineTools/usr/share/git-core/gitconfig",
];
const MAX_INCLUDE_DEPTH = 10;
const NO_CWD = "Read-only git with no working directory: Safety can't find the repo's git config.";

class Unresolved extends Error {}

const keyOf = (entry: Pick<Entry, "section" | "subsection" | "name">): string =>
	entry.subsection === null ? `${entry.section}.${entry.name}` : `${entry.section}.${entry.subsection}.${entry.name}`;

const pairOf = (entry: Entry): string => (entry.value === null ? keyOf(entry) : `${keyOf(entry)}=${entry.value}`);

const normalizedPair = (pair: string): string => {
	const equals = pair.indexOf("=");
	const key = equals < 0 ? pair : pair.slice(0, equals);
	const parts = key.split(".");
	if (parts.length < 2) return pair;
	const named = [parts[0]!.toLowerCase(), ...parts.slice(1, -1), parts.at(-1)!.toLowerCase()].join(".");
	return equals < 0 ? named : `${named}${pair.slice(equals)}`;
};

const runsAProgram = ({ section, subsection, name }: Entry): boolean => {
	if (section === "core") return subsection === null && ["fsmonitor", "pager", "hookspath"].includes(name);
	if (section === "diff") return subsection === null ? name === "external" : name === "textconv" || name === "command";
	if (section === "gpg") return name === "program";
	if (section === "log") return name === "showsignature";
	if (section === "filter") return name !== "required";
	return section === "pager";
};

const SECTION = /\[([A-Za-z0-9.-]+)(?:[ \t]+"((?:[^"\\\n]|\\.)*)")?[ \t]*\]/y;

const sectionAt = (text: string, at: number, file: string): { section: string; subsection: string | null; end: number } => {
	SECTION.lastIndex = at;
	const match = SECTION.exec(text);
	if (match === null) throw new Unresolved(`Safety couldn't parse the git config ${file}.`);
	const [whole, name, quoted] = match;
	if (quoted !== undefined) {
		if (name!.includes(".")) throw new Unresolved(`Safety couldn't parse the git config ${file}.`);
		return { section: name!.toLowerCase(), subsection: quoted.replace(/\\(.)/g, "$1"), end: at + whole.length };
	}
	const dot = name!.indexOf(".");
	if (dot < 0) return { section: name!.toLowerCase(), subsection: null, end: at + whole.length };
	return { section: name!.slice(0, dot).toLowerCase(), subsection: name!.slice(dot + 1).toLowerCase(), end: at + whole.length };
};

const ESCAPES: Readonly<Record<string, string>> = { n: "\n", t: "\t", b: "\b", "\\": "\\", '"': '"' };

const valueAt = (text: string, at: number, file: string): { value: string; end: number } => {
	let value = "";
	let quoted = false;
	let cursor = at;
	while (cursor < text.length) {
		const char = text[cursor]!;
		if (char === "\n") {
			if (quoted) throw new Unresolved(`Safety couldn't parse the git config ${file}.`);
			break;
		}
		if (!quoted && (char === "#" || char === ";")) {
			while (cursor < text.length && text[cursor] !== "\n") cursor += 1;
			break;
		}
		if (char === "\\") {
			const next = text.slice(cursor + 1, cursor + 3);
			if (next.startsWith("\n")) { cursor += 2; continue; }
			if (next === "\r\n") { cursor += 3; continue; }
			const escaped = ESCAPES[next[0] ?? ""];
			if (escaped === undefined) throw new Unresolved(`Safety couldn't parse the git config ${file}.`);
			value += escaped;
			cursor += 2;
			continue;
		}
		if (char === '"') quoted = !quoted;
		else value += char;
		cursor += 1;
	}
	if (quoted) throw new Unresolved(`Safety couldn't parse the git config ${file}.`);
	return { value: value.trim(), end: cursor };
};

const NAME = /[A-Za-z][A-Za-z0-9-]*/y;

const parse = (text: string, file: string): readonly Entry[] => {
	const entries: Entry[] = [];
	let header: { section: string; subsection: string | null } | null = null;
	let at = text.startsWith("﻿") ? 1 : 0;
	while (at < text.length) {
		const char = text[at]!;
		if (" \t\r\n".includes(char)) { at += 1; continue; }
		if (char === "#" || char === ";") {
			while (at < text.length && text[at] !== "\n") at += 1;
			continue;
		}
		if (char === "[") {
			const parsed = sectionAt(text, at, file);
			header = { section: parsed.section, subsection: parsed.subsection };
			at = parsed.end;
			continue;
		}
		NAME.lastIndex = at;
		const name = NAME.exec(text)?.[0];
		if (name === undefined || header === null) throw new Unresolved(`Safety couldn't parse the git config ${file}.`);
		at += name.length;
		while (text[at] === " " || text[at] === "\t") at += 1;
		if (text[at] === "=") {
			const parsed = valueAt(text, at + 1, file);
			entries.push({ file, ...header, name: name.toLowerCase(), value: parsed.value });
			at = parsed.end;
			continue;
		}
		if (at < text.length && !"\r\n#;".includes(text[at]!)) throw new Unresolved(`Safety couldn't parse the git config ${file}.`);
		entries.push({ file, ...header, name: name.toLowerCase(), value: null });
	}
	return entries;
};

const includeTargetOf = (path: string | null, from: string, home: string): string => {
	if (path === null || path === "" || path.startsWith("%(")) throw new Unresolved(`${from} includes ${String(path)}, which Safety can't follow.`);
	if (path === "~" || path.startsWith("~/")) return posix.join(home, path.slice(1));
	if (path.startsWith("~")) throw new Unresolved(`${from} includes ${path}, which Safety can't follow.`);
	return posix.resolve(posix.dirname(from), path);
};

const isInclude = (entry: Entry): boolean =>
	entry.name === "path" && ((entry.section === "include" && entry.subsection === null) || (entry.section === "includeif" && entry.subsection !== null));

const readConfig = async (files: GitFiles, file: string, home: string, required: boolean, depth: number): Promise<readonly Entry[]> => {
	if (depth > MAX_INCLUDE_DEPTH) throw new Unresolved(`${file} is included more than ${String(MAX_INCLUDE_DEPTH)} deep, which Safety can't follow.`);
	const text = await files.read(file);
	if (text === null && required) throw new Unresolved(`Safety couldn't find the git config ${file}.`);
	if (text === null) return [];
	const entries: Entry[] = [];
	for (const entry of parse(text, file)) {
		entries.push(entry);
		if (!isInclude(entry)) continue;
		const target = includeTargetOf(entry.value, file, home);
		entries.push(...(await readConfig(files, target, home, true, depth + 1)));
	}
	return entries;
};

const gitDirIn = async (files: GitFiles, gitDir: string, worktree: string | null): Promise<Repo> => {
	const common = await files.read(posix.join(gitDir, "commondir"));
	return { gitDir, commonDir: common === null ? gitDir : posix.resolve(gitDir, common.trim()), worktree };
};

const repoAt = async (files: GitFiles, cwd: string): Promise<Repo> => {
	if (!posix.isAbsolute(cwd)) throw new Unresolved(`Safety can't find the git repo for the working directory ${cwd}.`);
	for (let dir = posix.normalize(cwd); ; dir = posix.dirname(dir)) {
		const dotGit = posix.join(dir, ".git");
		if ((await files.list(dotGit)) !== null) return gitDirIn(files, dotGit, dir);
		const pointer = await files.read(dotGit);
		if (pointer !== null) {
			const target = /^gitdir:[ \t]*(.+)$/m.exec(pointer)?.[1]?.trim();
			if (target === undefined) throw new Unresolved(`Safety couldn't read the git pointer ${dotGit}.`);
			return gitDirIn(files, posix.resolve(dir, target), dir);
		}
		if ((await files.read(posix.join(dir, "HEAD"))) !== null) return gitDirIn(files, dir, null);
		if (dir === posix.dirname(dir)) throw new Unresolved(`Safety found no git repo at or above ${cwd}.`);
	}
};

const hooksDirOf = (repo: Repo, entries: readonly Entry[], home: string): string => {
	const set = entries.filter((entry) => entry.section === "core" && entry.subsection === null && entry.name === "hookspath").at(-1);
	if (set?.value === undefined || set.value === null) return posix.join(repo.commonDir, "hooks");
	if (set.value === "~" || set.value.startsWith("~/")) return posix.join(home, set.value.slice(1));
	return posix.resolve(repo.worktree ?? repo.gitDir, set.value);
};

const riskIn = async (files: GitFiles, cwd: string, home: string, trusted: ReadonlySet<string>): Promise<string | null> => {
	const repo = await repoAt(files, cwd);
	const configs = [
		...SYSTEM_CONFIGS.map((file) => ({ file, required: false })),
		{ file: posix.join(home, ".config", "git", "config"), required: false },
		{ file: posix.join(home, ".gitconfig"), required: false },
		{ file: posix.join(repo.commonDir, "config"), required: true },
		{ file: posix.join(repo.gitDir, "config.worktree"), required: false },
	];
	const entries: Entry[] = [];
	for (const config of configs) entries.push(...(await readConfig(files, config.file, home, config.required, 0)));
	const untrusted = entries.find((entry) => runsAProgram(entry) && !trusted.has(normalizedPair(pairOf(entry))));
	if (untrusted !== undefined) return `${pairOf(untrusted)} in ${untrusted.file} names a program git may run, and Safety's trusted git config does not list it.`;
	const hooksDir = hooksDirOf(repo, entries, home);
	const hook = ((await files.list(hooksDir)) ?? []).find((name) => !name.endsWith(".sample"));
	if (hook !== undefined) return `The git hook ${posix.join(hooksDir, hook)} may run during this command.`;
	const gitmodules = repo.worktree === null ? null : await files.read(posix.join(repo.worktree, ".gitmodules"));
	if (gitmodules !== null || (await files.list(posix.join(repo.commonDir, "modules"))) !== null) return "This repo has submodules, whose git config Safety does not read.";
	return null;
};

/** Why read-only git at `cwd` still needs review, or null when its git config and hooks run nothing untrusted. */
export const gitRepoRisk = async (files: GitFiles, cwd: string | null, home: string, trusted: readonly string[]): Promise<string | null> => {
	if (cwd === null) return NO_CWD;
	try {
		return await riskIn(files, cwd, home, new Set(trusted.map(normalizedPair)));
	} catch (error) {
		if (error instanceof Unresolved) return error.message;
		return `Safety couldn't read the repo's git config: ${error instanceof Error ? error.message : String(error)}.`;
	}
};

export const trustedGitConfigOf = (file: Readonly<Record<string, unknown>>): readonly string[] => {
	const list = file.gitConfigTrusted;
	return Array.isArray(list) && list.every((pair) => typeof pair === "string") ? (list as string[]) : [];
};
