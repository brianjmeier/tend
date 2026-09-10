/** Classification and safety policy for model-authored Markdown links. */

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

/** Absolute chat destinations should look like files, not app routes. This
 * mirrors T3 Code's distinction: familiar filesystem roots are enough;
 * elsewhere a source position or filename extension makes the intent clear. */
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

/* ————— autolinking: prose that is already an address —————
 *
 * A model writes `https://linear.app/…/THE-5077` in a sentence far more often
 * than it authors `[THE-5077](…)`, and a person pastes one. Recognition is
 * generic — a scheme, a `www.`, a host under a known public suffix — and the
 * URL parser is the judge: whatever it refuses stays prose. What survives is
 * handed to the SAME doors an authored link uses, so nothing new can be
 * opened by writing prose:
 *
 *   http:, https:  → the shell's external opener (`native_open_external`)
 *   file:          → the machine file port, and only with a machine in hand
 *
 * Everything else — `mailto:`, `javascript:`, `data:`, `vbscript:`, an app
 * route, a bare POSIX path — is left as literal prose. `mailto:` is a gap of
 * capability, not policy: the desktop shell opens web addresses and nothing
 * else, so an autolinked mail address would be a click that does nothing.
 * An authored `[mail](mailto:…)` keeps working exactly as it did.
 */

/** What a scheme-less address is assumed to be. A host alone cannot say. */
export const AUTOLINK_DEFAULT_SCHEME = "https://"

/* The body of an address as it appears in prose: anything that is not
   whitespace, not a Markdown delimiter, and not a quote. `*` is excluded so
   emphasis can never be eaten by a path (and a path with a `*` in it can
   still be written `<…>`); brackets stay in — an IPv6 host needs them — and
   are balanced against the sentence below. */
const AUTOLINK_BODY = "[^\\s<>\"'`*{}|\\\\^]"
const AUTOLINK_SCHEME = "[A-Za-z][A-Za-z0-9+.\\-]{0,31}"
/* An address may be long; it may not be a payload. */
const AUTOLINK_LIMIT = 2000

/* A scheme-less host only reads as an address under a suffix people actually
   browse. Deliberately absent: `.sh`, `.ts`, `.rs`, `.py`, `.md`, `.pl` and
   friends — real TLDs that are far more often the end of a filename. */
const AUTOLINK_SUFFIXES =
  "com|org|net|edu|gov|mil|int|info|biz|io|ai|dev|app|co|me|xyz|cloud|page|tech|design|blog|site|online|store|live|tv|gg|us|uk|ca|de|fr|jp|nl|eu|it|es|au|ch|se|no|fi|br|cn|ru"

/** The shapes prose can carry an address in. Ordered so an angle-delimited
 *  destination wins over the bare scan that would trim its punctuation.
 *
 *  The host shape must reach the END of the hostname before a suffix counts:
 *  without that, `example.com.ar/status` would backtrack onto the interior
 *  `.com` and send the press to a shorter, unrelated host. A suffix we do
 *  not browse leaves the whole address prose, which is the honest answer.
 *  A sentence's final dot is not a label, so `example.com.` still links. */
export const AUTOLINK_PATTERN = [
  `<${AUTOLINK_SCHEME}:[^\\s<>]{1,${AUTOLINK_LIMIT}}>`,
  `${AUTOLINK_SCHEME}://${AUTOLINK_BODY}{1,${AUTOLINK_LIMIT}}`,
  `www\\.[A-Za-z0-9\\-]{1,63}(?:\\.[A-Za-z0-9\\-]{1,63}){1,4}${AUTOLINK_BODY}{0,${AUTOLINK_LIMIT}}`,
  `(?:[A-Za-z0-9][A-Za-z0-9\\-]{0,62}\\.){1,8}(?:${AUTOLINK_SUFFIXES})(?![A-Za-z0-9\\-])(?!\\.[A-Za-z0-9\\-])(?:[:/?#]${AUTOLINK_BODY}{0,${AUTOLINK_LIMIT}})?`,
].join("|")

/* An address must start a word: `brian@example.com` is a mailbox, not a
   host; `sub.example.com` is one host, not a host inside another; and the
   `https://…` inside `xhttps://…` is a typo, not a destination. */
const AUTOLINK_JOINER = /[A-Za-z0-9@._\-/]/

/** Whether the candidate at `index` is its own word. An angle-delimited
 *  destination is exempt: the brackets are the author saying where it starts. */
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

/** Where the address ends and the sentence resumes. A closing bracket is the
 *  prose's unless something inside the address opened it, which keeps
 *  `…/Foo_(bar)` whole while `(…/b)` gives its paren back to the sentence. */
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

/** Whether the destination names its own scheme. The colon alone cannot say:
 *  `example.com:8443` is a host and a port, and reading it as the protocol
 *  `example.com:` left a real address as dead text. A scheme is either
 *  followed by `//`, or is a name with no dots in it. */
const namesItsScheme = (text: string): boolean =>
  /^[A-Za-z][A-Za-z0-9+.\-]*:\/\//.test(text) || /^[A-Za-z][A-Za-z0-9+\-]*:/.test(text)

/** An address recognised in prose: the text it occupies there, the words it
 *  shows, and the destination it resolves to under the authored-link policy. */
export type ChatAutolink = {
  readonly consumed: string
  readonly text: string
  readonly link: ResolvedChatLink
}

/**
 * Judges one candidate the scan found. `null` is "this is prose": an unknown
 * or unsafe scheme, a host the URL parser refuses, a `file:` address with no
 * machine to open it on.
 */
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
