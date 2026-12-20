import {
  DIALING_MACHINE,
  type SshHosts,
} from "../../../../packages/protocol/src/index";
import { hostRefusal } from "../../../../packages/pipe/src/ssh";
import {
  FileError,
  folderOf,
  nameOf,
  parseMachineId,
  type Env,
  type Files,
} from "../../../../packages/world/src/index";

export const SSH_CONFIG_BYTES = 256 * 1024;
export const SSH_INCLUDE_DEPTH = 8;
export const SSH_CONFIG_FILES = 32;
export const SSH_HOSTS = 64;

const CONFIG = "~/.ssh/config";
const INCLUDED = `A file ${CONFIG} includes`;

export const NO_HOME =
  "This machine's daemon was started with no HOME, so no ssh hosts are offered.";
export const CONFIG_MISSING = `${CONFIG} is not there, so no ssh hosts are offered.`;
export const CONFIG_UNREADABLE = `${CONFIG} could not be read, so no ssh hosts are offered.`;
export const CONFIG_TOO_BIG = `${CONFIG} is larger than ${SSH_CONFIG_BYTES / 1024} KB, so no ssh hosts are offered.`;
export const INCLUDED_MISSING = `${INCLUDED} is not there, so no hosts are read from it.`;
export const INCLUDED_UNREADABLE = `${INCLUDED} could not be read, so no hosts are read from it.`;
export const INCLUDED_TOO_BIG = `${INCLUDED} is larger than ${SSH_CONFIG_BYTES / 1024} KB, so no hosts are read from it.`;
export const TOO_DEEP = `${CONFIG} includes files more than ${SSH_INCLUDE_DEPTH} deep, so those are not read.`;
export const TOO_MANY_FILES = `${CONFIG} includes more than ${SSH_CONFIG_FILES} files, so the rest are not read.`;
export const TOO_MANY_HOSTS = `${CONFIG} names more than ${SSH_HOSTS} ssh hosts, so only the first ${SSH_HOSTS} are offered.`;
export const PATTERN_FOLDER = `${CONFIG} includes files by a pattern in a folder's name, which Tend does not follow, so those are not read.`;

type Reading = {
  readonly home: string;
  readonly files: Pick<Files, "read" | "list">;
  readonly hosts: string[];
  readonly notes: string[];
  read: number;
};

const PATTERN = /[*?]/;

const tokensOf = (line: string): readonly string[] => {
  const keyword = /^([^\s=]*)\s*=?\s*/.exec(line)!;
  const tokens: string[] = [keyword[1]!];
  const found = line.slice(keyword[0].length).matchAll(/"([^"]*)"|([^\s"]+)/g);
  for (const [, quoted, plain] of found) {
    if (quoted === undefined && plain!.startsWith("#")) return tokens;
    tokens.push(quoted ?? plain!);
  }
  return tokens;
};

const isPlainAlias = (alias: string): boolean => {
  if (alias === DIALING_MACHINE) return false;
  const machine = parseMachineId(alias);
  return typeof machine === "string" && hostRefusal(machine, alias) === null;
};

const note = (reading: Reading, words: string): void => {
  if (!reading.notes.includes(words)) reading.notes.push(words);
};

const offer = (reading: Reading, alias: string): void => {
  if (!isPlainAlias(alias) || reading.hosts.includes(alias)) return;
  if (reading.hosts.length >= SSH_HOSTS) note(reading, TOO_MANY_HOSTS);
  else reading.hosts.push(alias);
};

const pathOf = (home: string, named: string): string => {
  if (named.startsWith("~/")) return `${home}/${named.slice(2)}`;
  return named.startsWith("/") ? named : `${home}/.ssh/${named}`;
};

const matcherOf = (pattern: string): RegExp =>
  new RegExp(
    `^${pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replaceAll("*", "[^/]*")
      .replaceAll("?", "[^/]")}$`,
  );

const namedBy = async (
  reading: Reading,
  named: string,
): Promise<readonly string[]> => {
  const path = pathOf(reading.home, named);
  const folder = folderOf(path);
  const last = nameOf(path);
  if (PATTERN.test(folder)) {
    note(reading, PATTERN_FOLDER);
    return [];
  }
  if (!PATTERN.test(last)) return [path];
  const listed = await reading.files
    .list(folder)
    .catch((): readonly string[] => []);
  const matches = matcherOf(last);
  return listed.filter((listedPath) => matches.test(nameOf(listedPath))).sort();
};

const textOf = async (
  reading: Reading,
  path: string,
  main: boolean,
): Promise<string | null> => {
  const bytes = await reading.files.read(path).catch((error: unknown) => {
    const missing = error instanceof FileError && error.kind === "missing";
    if (main) note(reading, missing ? CONFIG_MISSING : CONFIG_UNREADABLE);
    else note(reading, missing ? INCLUDED_MISSING : INCLUDED_UNREADABLE);
    return null;
  });
  if (bytes === null) return null;
  if (bytes.length <= SSH_CONFIG_BYTES) return new TextDecoder().decode(bytes);
  note(reading, main ? CONFIG_TOO_BIG : INCLUDED_TOO_BIG);
  return null;
};

const readFile = async (
  reading: Reading,
  path: string,
  depth: number,
): Promise<void> => {
  if (reading.read >= SSH_CONFIG_FILES) {
    note(reading, TOO_MANY_FILES);
    return;
  }
  reading.read += 1;
  const text = await textOf(reading, path, depth === 0);
  if (text === null) return;
  for (const line of text.split(/\r?\n/)) {
    const [keyword = "", ...values] = tokensOf(line.trim());
    const said = keyword.toLowerCase();
    if (said === "host") values.forEach((alias) => offer(reading, alias));
    if (said === "include") await includeAll(reading, values, depth + 1);
  }
};

const includeAll = async (
  reading: Reading,
  named: readonly string[],
  depth: number,
): Promise<void> => {
  if (depth > SSH_INCLUDE_DEPTH) {
    note(reading, TOO_DEEP);
    return;
  }
  for (const one of named) {
    for (const path of await namedBy(reading, one))
      await readFile(reading, path, depth);
  }
};

export const sshHostsOf = async (world: {
  readonly files: Pick<Files, "read" | "list">;
  readonly env: Pick<Env, "var">;
}): Promise<SshHosts> => {
  const home = world.env.var("HOME");
  if (home === null || !home.startsWith("/"))
    return { hosts: [], notes: [NO_HOME] };
  const reading: Reading = {
    home: home.replace(/\/+$/, ""),
    files: world.files,
    hosts: [],
    notes: [],
    read: 0,
  };
  await readFile(reading, `${reading.home}/.ssh/config`, 0);
  return { hosts: reading.hosts, notes: reading.notes };
};
