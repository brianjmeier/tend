const SAFE_HREF = /^(https?:|mailto:|#|\/|\.\/)/i;
const POSITION_SUFFIX = /:(\d+)(?::(\d+))?$/;
const POSITION_FRAGMENT = /^#L(\d+)(?:C(\d+))?$/i;
const EXTENSION = /\.[A-Za-z0-9_-]+$/;
const POSIX_FILE_ROOTS = [
  "/Users/",
  "/home/",
  "/tmp/",
  "/var/",
  "/etc/",
  "/opt/",
  "/mnt/",
  "/Volumes/",
  "/private/",
  "/root/",
  "/usr/",
  "/bin/",
  "/sbin/",
  "/lib/",
  "/lib64/",
  "/srv/",
  "/workspace/",
  "/workspaces/",
] as const;

const unwrapDestination = (href: string): string =>
  href.startsWith("<") && href.endsWith(">") ? href.slice(1, -1) : href;

export const opensAt = (authoredHref: string): boolean =>
  SAFE_HREF.test(unwrapDestination(authoredHref));

export const hrefOf = (authoredHref: string): string =>
  opensAt(authoredHref) ? unwrapDestination(authoredHref) : "#";

export type Position =
  | { readonly kind: "none" }
  | { readonly kind: "line"; readonly line: number }
  | { readonly kind: "column"; readonly line: number; readonly column: number };

export type FileLink = { readonly path: string; readonly position: Position };

const decoded = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const looksLikePosixFile = (path: string): boolean =>
  path.startsWith("/") &&
  (POSIX_FILE_ROOTS.some((root) => path.startsWith(root)) ||
    POSITION_SUFFIX.test(path) ||
    EXTENSION.test(path.slice(path.lastIndexOf("/") + 1)));

type Spelled = { readonly path: string; readonly fragment: string };

const fileUrlOf = (destination: string): Spelled | null => {
  const url = parsed(destination);
  if (url === null || url.protocol !== "file:") return null;
  if (url.hostname !== "" && url.hostname !== "localhost") return null;
  return { path: decoded(url.pathname), fragment: url.hash };
};

const spelledOf = (destination: string): Spelled | null => {
  if (/^file:/i.test(destination)) return fileUrlOf(destination);
  const hashAt = destination.indexOf("#");
  if (hashAt < 0) return { path: decoded(destination), fragment: "" };
  return {
    path: decoded(destination.slice(0, hashAt)),
    fragment: destination.slice(hashAt),
  };
};

const positionOf = (found: RegExpExecArray | null): Position => {
  if (found === null || found[1] === undefined) return { kind: "none" };
  if (found[2] === undefined) return { kind: "line", line: Number(found[1]) };
  return { kind: "column", line: Number(found[1]), column: Number(found[2]) };
};

export const fileOf = (authoredHref: string): FileLink | null => {
  const spelled = spelledOf(unwrapDestination(authoredHref));
  if (spelled === null || !looksLikePosixFile(spelled.path)) return null;
  const suffix = POSITION_SUFFIX.exec(spelled.path);
  if (suffix !== null)
    return {
      path: spelled.path.slice(0, suffix.index),
      position: positionOf(suffix),
    };
  return {
    path: spelled.path,
    position: positionOf(POSITION_FRAGMENT.exec(spelled.fragment)),
  };
};

const AUTOLINK_BODY = "[^\\s<>\"'`*{}|\\\\^]";
const AUTOLINK_SCHEME = "[A-Za-z][A-Za-z0-9+.\\-]{0,31}";
const AUTOLINK_LIMIT = 2000;

export const AUTOLINK_PATTERN = [
  `<${AUTOLINK_SCHEME}:[^\\s<>]{1,${AUTOLINK_LIMIT}}>`,
  `${AUTOLINK_SCHEME}://${AUTOLINK_BODY}{1,${AUTOLINK_LIMIT}}`,
].join("|");

const AUTOLINK = new RegExp(AUTOLINK_PATTERN);

/** Whether these words may draw a link, so what holds them is not a button. */
export const mayHoldLink = (text: string): boolean => AUTOLINK.test(text);

const AUTOLINK_JOINER = /[A-Za-z0-9@._\-/]/;

export const startsAutolink = (
  text: string,
  index: number,
  token: string,
): boolean => {
  if (token.startsWith("<")) return true;
  if (index === 0) return true;
  return !AUTOLINK_JOINER.test(text.slice(index - 1, index));
};

const TRAILING_PROSE = ".,;:!?'\"’”…";
const AUTOLINK_BRACKETS: Readonly<Record<string, string>> = {
  ")": "(",
  "]": "[",
};

const occurrences = (text: string, character: string): number =>
  [...text].filter((each) => each === character).length;

const keepsCloser = (
  raw: string,
  end: number,
  closer: string,
  opener: string,
): boolean => {
  const kept = raw.slice(0, end);
  return occurrences(kept, closer) <= occurrences(kept, opener);
};

const trimProse = (raw: string): string => {
  let end = raw.length;
  let trimming = true;
  while (end > 0 && trimming) {
    const character = raw[end - 1] ?? "";
    const opener = AUTOLINK_BRACKETS[character];
    if (TRAILING_PROSE.includes(character)) end -= 1;
    else if (opener !== undefined && !keepsCloser(raw, end, character, opener))
      end -= 1;
    else trimming = false;
  }
  return raw.slice(0, end);
};

export type Autolink = {
  readonly consumed: string;
  readonly text: string;
  readonly href: string;
  readonly file: FileLink | null;
};

const parsed = (candidate: string): URL | null => {
  try {
    return new URL(candidate);
  } catch {
    return null;
  }
};

const GITHUB_NUMBERED = /^\/([^/]+)\/([^/]+)\/(?:pull|issues)\/(\d+)\/?$/;

const githubPartOf = (hash: string): string => {
  if (/^#(issuecomment|discussion_r)/.test(hash)) return " (comment)";
  if (hash.startsWith("#pullrequestreview")) return " (review)";
  return "";
};

const githubWordsOf = (url: URL): string | null => {
  if (url.hostname !== "github.com" || url.search !== "") return null;
  const numbered = GITHUB_NUMBERED.exec(url.pathname);
  if (numbered === null) return null;
  const [, owner, repo, number] = numbered;
  return `${owner}/${repo}#${number}${githubPartOf(url.hash)}`;
};

export const resolveAutolink = (raw: string): Autolink | null => {
  const angled = raw.startsWith("<") && raw.endsWith(">");
  const consumed = angled ? raw : trimProse(raw);
  const text = angled ? consumed.slice(1, -1) : consumed;
  if (text === "") return null;
  const url = parsed(text);
  if (url === null) return null;
  if (url.protocol === "file:") {
    const file = fileOf(text);
    return file === null ? null : { consumed, text, href: hrefOf(text), file };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.hostname === "") return null;
  return {
    consumed,
    text: githubWordsOf(url) ?? text,
    href: url.href,
    file: null,
  };
};
