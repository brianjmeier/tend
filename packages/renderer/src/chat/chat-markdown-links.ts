
import type { MachineFileLinkTarget } from "../platform/machine-file-links"

const SAFE_HREF = /^(https?:|mailto:|#|\/|\.\/)/i
const POSITION_SUFFIX = /:\d+(?::\d+)?$/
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
] as const

export type ChatLinkMachine = {
  readonly id: string
  readonly sshHost?: string
}

export type ResolvedChatLink = {
  readonly href: string
  readonly file: MachineFileLinkTarget | null
}

const unwrapDestination = (href: string): string =>
  href.startsWith("<") && href.endsWith(">") ? href.slice(1, -1) : href

const safeHref = (href: string): string =>
  SAFE_HREF.test(href) ? href : "#"

const decodeHrefPart = (value: string): string => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

const looksLikePosixFile = (path: string): boolean =>
  path.startsWith("/") &&
  (POSIX_FILE_ROOTS.some((root) => path.startsWith(root)) ||
    POSITION_SUFFIX.test(path) ||
    /\.[A-Za-z0-9_-]+$/.test(path.slice(path.lastIndexOf("/") + 1)))

const fileTarget = (
  authoredHref: string,
  machine?: ChatLinkMachine,
): MachineFileLinkTarget | null => {
  if (machine === undefined) return null
  const normalized = unwrapDestination(authoredHref)
  let pathWithPosition = normalized
  let fragment = ""
  if (/^file:/i.test(normalized)) {
    try {
      const parsed = new URL(normalized)
      if (
        parsed.protocol !== "file:" ||
        (parsed.hostname !== "" && parsed.hostname !== "localhost")
      )
        return null
      pathWithPosition = decodeHrefPart(parsed.pathname)
      fragment = parsed.hash
    } catch {
      return null
    }
  } else {
    const hashAt = normalized.indexOf("#")
    if (hashAt >= 0) {
      pathWithPosition = decodeHrefPart(normalized.slice(0, hashAt))
      fragment = normalized.slice(hashAt)
    } else {
      pathWithPosition = decodeHrefPart(normalized)
    }
  }
  if (!looksLikePosixFile(pathWithPosition)) return null
  const suffix = /:(\d+)(?::(\d+))?$/.exec(pathWithPosition)
  const hash = /^#L(\d+)(?:C(\d+))?$/i.exec(fragment)
  const position = suffix ?? hash
  const path =
    suffix === null
      ? pathWithPosition
      : pathWithPosition.slice(0, suffix.index)
  return {
    machine: machine.id,
    ...(machine.sshHost === undefined ? {} : { sshHost: machine.sshHost }),
    path,
    ...(position?.[1] === undefined ? {} : { line: Number(position[1]) }),
    ...(position?.[2] === undefined ? {} : { column: Number(position[2]) }),
  }
}

export const resolveChatLink = (
  authoredHref: string,
  machine?: ChatLinkMachine,
): ResolvedChatLink => ({
  href: safeHref(unwrapDestination(authoredHref)),
  file: fileTarget(authoredHref, machine),
})


export const AUTOLINK_DEFAULT_SCHEME = "https://"

const AUTOLINK_BODY = "[^\\s<>\"'`*{}|\\\\^]"
const AUTOLINK_SCHEME = "[A-Za-z][A-Za-z0-9+.\\-]{0,31}"
const AUTOLINK_LIMIT = 2000

const AUTOLINK_SUFFIXES =
  "com|org|net|edu|gov|mil|int|info|biz|io|ai|dev|app|co|me|xyz|cloud|page|tech|design|blog|site|online|store|live|tv|gg|us|uk|ca|de|fr|jp|nl|eu|it|es|au|ch|se|no|fi|br|cn|ru"

export const AUTOLINK_PATTERN = [
  `<${AUTOLINK_SCHEME}:[^\\s<>]{1,${AUTOLINK_LIMIT}}>`,
  `${AUTOLINK_SCHEME}://${AUTOLINK_BODY}{1,${AUTOLINK_LIMIT}}`,
  `www\\.[A-Za-z0-9\\-]{1,63}(?:\\.[A-Za-z0-9\\-]{1,63}){1,4}${AUTOLINK_BODY}{0,${AUTOLINK_LIMIT}}`,
  `(?:[A-Za-z0-9][A-Za-z0-9\\-]{0,62}\\.){1,8}(?:${AUTOLINK_SUFFIXES})(?![A-Za-z0-9\\-])(?!\\.[A-Za-z0-9\\-])(?:[:/?#]${AUTOLINK_BODY}{0,${AUTOLINK_LIMIT}})?`,
].join("|")

const AUTOLINK_JOINER = /[A-Za-z0-9@._\-/]/

export const startsAutolink = (text: string, index: number, token: string): boolean => {
  if (token.startsWith("<")) return true
  if (index === 0) return true
  return !AUTOLINK_JOINER.test(text.slice(index - 1, index))
}

const TRAILING_PROSE = ".,;:!?'\"\u2019\u201d\u2026"
const AUTOLINK_BRACKETS: Readonly<Record<string, string>> = { ")": "(", "]": "[" }

const occurrences = (text: string, character: string): number => {
  let count = 0
  for (const each of text) if (each === character) count += 1
  return count
}

const trimProse = (raw: string): string => {
  let end = raw.length
  while (end > 0) {
    const character = raw[end - 1] ?? ""
    if (TRAILING_PROSE.includes(character)) {
      end -= 1
      continue
    }
    const opener = AUTOLINK_BRACKETS[character]
    if (opener !== undefined) {
      const kept = raw.slice(0, end)
      if (occurrences(kept, character) <= occurrences(kept, opener)) break
      end -= 1
      continue
    }
    break
  }
  return raw.slice(0, end)
}

const namesItsScheme = (text: string): boolean =>
  /^[A-Za-z][A-Za-z0-9+.\-]*:\/\//.test(text) || /^[A-Za-z][A-Za-z0-9+\-]*:/.test(text)

export type ChatAutolink = {
  readonly consumed: string
  readonly text: string
  readonly link: ResolvedChatLink
}

export const resolveAutolink = (
  raw: string,
  machine?: ChatLinkMachine,
): ChatAutolink | null => {
  const angled = raw.startsWith("<") && raw.endsWith(">")
  const consumed = angled ? raw : trimProse(raw)
  const text = angled ? consumed.slice(1, -1) : consumed
  if (text === "") return null
  const candidate = namesItsScheme(text) ? text : `${AUTOLINK_DEFAULT_SCHEME}${text}`
  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    return null
  }
  if (parsed.protocol === "file:") {
    const link = resolveChatLink(candidate, machine)
    return link.file === null ? null : { consumed, text, link }
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null
  if (parsed.hostname === "") return null
  return { consumed, text, link: { href: parsed.href, file: null } }
}
