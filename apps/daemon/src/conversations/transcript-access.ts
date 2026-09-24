/**
 * The common transcript authority: the additional directories a program
 * declared for its resting transcript, captured once at a trusted spawn or
 * revive, canonicalized then, and persisted on the record. A resting read
 * never asks the program for its roots again and never resolves the declared
 * alias a second time — it reconstructs the intended paths from the stored
 * grant, and admits a file only inside the state directory or one captured
 * subtree. Owned descendants are relative to the state directory the daemon
 * owns and follow it; external descendants are pinned to a canonical anchor
 * by device and inode, and a replaced anchor refuses.
 *
 * Like the state directory's own read, this is a resolve-then-open, not an
 * `openat` confinement: a same-user writer of the anchor can still race the
 * walk between the check and the open. The final component is opened
 * `O_NOFOLLOW` and its descriptor's device and inode are compared to the
 * observed regular file, and the anchor and containment are revalidated
 * before a byte is consumed.
 */

import { lstat, realpath, stat } from "node:fs/promises"
import { basename, dirname, isAbsolute, join, normalize, parse, relative, resolve, sep } from "node:path"

import {
  TRANSCRIPT_ROOTS_MAX,
  TRANSCRIPT_ROOT_MAX_BYTES,
  type TranscriptAccessRecord,
} from "../state/state-document"
import { speakably } from "../../../../packages/protocol/src/errors"

/** One external root as a read uses it: the pinned anchor identity beside
 *  the canonical intended directory it was captured as. */
export type GrantedExternalRoot = {
  readonly anchor: string
  readonly device: string
  readonly inode: string
  readonly intended: string
}

const isInside = (path: string, root: string): boolean => path.startsWith(`${root}${sep}`)

const under = (path: string, root: string): boolean =>
  path !== root && path.startsWith(root.endsWith(sep) ? root : `${root}${sep}`)

const rooted = (base: string, descendant: string): string =>
  descendant === "" ? base : join(base, descendant)

/** Whether a path carries a lexical `.` or `..` segment. The kernel resolves
 *  such a segment through any symbolic link before it, so a lexically
 *  canonicalized check and a raw open could name different files; a path
 *  that does is refused before any filesystem call. An ordinary name such as
 *  `..history.jsonl` is one segment, not a parent traversal. */
export const carriesLexicalDotSegment = (path: string): boolean =>
  path.split(sep).some((segment) => segment === "." || segment === "..")

const realpathIfExists = async (path: string): Promise<string | undefined> => {
  try {
    return await realpath(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined
    speakably(`The transcript root "${path}" could not be resolved.`)
  }
}

/** The declared roots, validated before anything is written or spawned: at
 *  most eight normalized absolute paths, each bounded, no NUL, no duplicate,
 *  never the filesystem root itself. */
export const expectTranscriptRootPaths = (declared: unknown, where: string): readonly string[] => {
  if (!Array.isArray(declared)) {
    speakably(`${where} transcriptRoots must return an array of directory paths.`)
  }
  if (declared.length > TRANSCRIPT_ROOTS_MAX) {
    speakably(`${where} transcriptRoots declares at most ${TRANSCRIPT_ROOTS_MAX} directories.`)
  }
  const seen = new Set<string>()
  return declared.map((value: unknown) => {
    if (typeof value !== "string" || value === "") {
      speakably(`${where} transcriptRoots needs non-empty path strings.`)
    }
    if (value.includes("\u0000")) {
      speakably(`${where} transcriptRoots path carries a NUL byte.`)
    }
    if (Buffer.byteLength(value) > TRANSCRIPT_ROOT_MAX_BYTES) {
      speakably(`${where} transcriptRoots path is longer than ${TRANSCRIPT_ROOT_MAX_BYTES} UTF-8 bytes.`)
    }
    if (!isAbsolute(value)) {
      speakably(`${where} transcriptRoots path "${value}" is not absolute.`)
    }
    if (normalize(value) !== value) {
      speakably(`${where} transcriptRoots path "${value}" is not normalized.`)
    }
    if (value === parse(value).root) {
      speakably(`${where} transcriptRoots refuses the filesystem root itself.`)
    }
    if (seen.has(value)) {
      speakably(`${where} transcriptRoots repeats "${value}".`)
    }
    seen.add(value)
    return value
  })
}

/** Capture one declared root against the canonical state directory. An
 *  existing root is resolved through its aliases and pinned at its canonical
 *  target; a missing one climbs to the nearest existing directory and keeps
 *  only the validated descendant. A root inside the state directory becomes
 *  an owned relative descriptor; anything else is external. */
const captureRoot = async (
  root: string,
  canonicalStateDir: string,
): Promise<{ readonly descriptor: TranscriptAccessRecord["roots"][number]; readonly intended: string }> => {
  let candidate = root
  const tail: string[] = []
  for (;;) {
    const canonical = await realpathIfExists(candidate)
    if (canonical !== undefined) {
      const standing = await stat(canonical, { bigint: true }).catch(() => {
        speakably(`The transcript root "${root}" could not be examined.`)
      })
      if (!standing.isDirectory()) {
        speakably(`The transcript root "${root}" is not a directory.`)
      }
      const descendant = tail.join("/")
      const intended = rooted(canonical, descendant)
      if (intended === parse(intended).root) {
        speakably(`The transcript root "${root}" is the filesystem root itself.`)
      }
      if (canonical === canonicalStateDir || isInside(canonical, canonicalStateDir)) {
        const base = canonical === canonicalStateDir ? "" : relative(canonicalStateDir, canonical)
        const relativeDescendant = [base, descendant].filter((part) => part !== "").join("/")
        return { descriptor: { kind: "owned", relative: relativeDescendant }, intended }
      }
      return {
        descriptor: {
          kind: "external",
          anchor: canonical,
          device: String(standing.dev),
          inode: String(standing.ino),
          relative: descendant,
        },
        intended,
      }
    }
    const parent = dirname(candidate)
    if (parent === candidate) {
      speakably(`The transcript root "${root}" has no existing directory to anchor.`)
    }
    tail.unshift(basename(candidate))
    candidate = parent
  }
}

/** Capture a validated declaration into the durable grant, binding it to the
 *  incarnation epoch. Duplicate canonical targets refuse: the declared list
 *  and its order are the program's, but one subtree is one subtree. */
export const captureTranscriptAccess = async (input: {
  readonly stateDir: string
  readonly roots: readonly string[]
  readonly epoch: number
}): Promise<TranscriptAccessRecord> => {
  const canonicalStateDir = await realpath(input.stateDir).catch(() => {
    speakably(`The conversation's state directory could not be resolved.`)
  })
  const roots: TranscriptAccessRecord["roots"][number][] = []
  const seen = new Set<string>()
  for (const root of input.roots) {
    const { descriptor } = await captureRoot(root, canonicalStateDir)
    const key =
      descriptor.kind === "owned"
        ? `owned\u0000${descriptor.relative}`
        : `external\u0000${descriptor.anchor}\u0000${descriptor.device}\u0000${descriptor.inode}\u0000${descriptor.relative}`
    if (seen.has(key)) speakably(`The transcript root "${root}" repeats another declared root.`)
    seen.add(key)
    roots.push(descriptor)
  }
  return { epoch: input.epoch, roots }
}

/** The canonical intended directories, in declared order, rebuilt against
 *  the current state directory for owned descriptors. */
export const intendedTranscriptRoots = (
  access: TranscriptAccessRecord,
  stateDir: string,
): readonly string[] =>
  access.roots.map((root) =>
    root.kind === "owned" ? rooted(stateDir, root.relative) : rooted(root.anchor, root.relative),
  )

/** The external grant a returned file belongs to, matched in declared order
 *  by the canonical intended directory. */
export const grantedExternalRootOf = (
  file: string,
  access: TranscriptAccessRecord,
  stateDir: string,
): GrantedExternalRoot | undefined => {
  const target = resolve(file)
  for (const root of access.roots) {
    if (root.kind !== "external") continue
    const intended = resolve(rooted(root.anchor, root.relative))
    if (under(target, intended)) {
      return { anchor: root.anchor, device: root.device, inode: root.inode, intended }
    }
  }
  return undefined
}

/** Prove the pinned anchor still stands at its canonical path: not a
 *  symbolic link, a directory, the same device and inode, and the path
 *  itself still canonical. A later symlink substitution anywhere on the
 *  canonical anchor refuses. */
export const verifyGrantedAnchor = async (granted: GrantedExternalRoot): Promise<void> => {
  const standing = await lstat(granted.anchor, { bigint: true }).catch(() => {
    speakably(`The transcript root "${granted.anchor}" is not available.`)
  })
  if (
    standing.isSymbolicLink() ||
    !standing.isDirectory() ||
    String(standing.dev) !== granted.device ||
    String(standing.ino) !== granted.inode
  ) {
    speakably(`The transcript root "${granted.anchor}" was replaced.`)
  }
  const canonical = await realpath(granted.anchor).catch(() => {
    speakably(`The transcript root "${granted.anchor}" is not available.`)
  })
  if (canonical !== granted.anchor) {
    speakably(`The transcript root "${granted.anchor}" was replaced.`)
  }
}

/** Walk from the pinned anchor to the file one segment at a time, refusing a
 *  symbolic link anywhere on the way and admitting only a regular file under
 *  the intended subtree. A missing intended directory or file is absent
 *  data; a replaced anchor, a symlink, a permission failure or an I/O failure
 *  refuses. */
export const verifyGrantedFile = async (
  file: string,
  granted: GrantedExternalRoot,
): Promise<"absent" | "present"> => {
  if (carriesLexicalDotSegment(file)) {
    speakably("Conversation history resolves through a lexical . or .. path segment.")
  }
  await verifyGrantedAnchor(granted)
  const target = resolve(file)
  const rel = relative(granted.anchor, target)
  if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    speakably("Conversation history resolves outside its granted root.")
  }
  const segments = rel.split(sep)
  let current = granted.anchor
  for (let index = 0; index < segments.length; index += 1) {
    current = join(current, segments[index]!)
    let standing
    try {
      standing = await lstat(current)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return "absent"
      speakably("Conversation history could not be examined.")
    }
    if (standing.isSymbolicLink()) {
      speakably(`Conversation history's granted root "${granted.intended}" resolves through a symbolic link.`)
    }
    if (index < segments.length - 1) {
      if (!standing.isDirectory()) speakably("Conversation history is not inside its granted root.")
      continue
    }
    if (!standing.isFile()) speakably("Conversation history is not a regular file.")
  }
  return "present"
}
