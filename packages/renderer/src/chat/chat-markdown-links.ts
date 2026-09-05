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
