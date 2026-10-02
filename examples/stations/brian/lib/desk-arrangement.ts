/**
 * A desk's arrangement, written down (DK-08): a Worker's desk and a held
 * PR's desk both stand their regions in a kit `RegionRow` and remember it
 * beside a session in this one shape.
 *
 * Brian, 2026-09-10: "By default, only the chat should be visible… After
 * that if you open a board or you open a file and you go somewhere else,
 * that state should be saved on the daemon."
 *
 * This module is the *whole* of what knows the shape of that memory. The
 * daemon keeps it as an opaque string beside the session, the shell carries
 * it to the desk and back, and neither reads a field of it — the shape of a
 * desk belongs to the desk, not to Tend core (D-01). So the encoding, the
 * defaults, and every judgement about a remembered desk that cannot be
 * stood up again live here.
 *
 * **One value, not two.** DK-01 gave the row `{ sizes, tucked }` and DK-02
 * gave the desk an `opened` list; they were separate pieces of state, and
 * two lists that can be written down separately are two lists that can
 * disagree — a share for a region nobody opened, a tucked key that is not
 * on the desk. `DeskArrangement` is one value holding both, kept in one
 * state cell, written as one blob, and pruned on every settle.
 */

import { pruneLayout, type RegionLayout } from "tend/kit"

import { isRecord } from "./decode"

/** How a desk stands: which regions are on it and in what order, at what
 *  shares, which of them are on the rail, and the file the file region
 *  held. The one conversation fact kept here is the revision last seen
 *  when chat was tucked, so its activity dot survives closing the desk.
 *  The transcript, draft and model stay the session's own. */
export type DeskArrangement = {
  /** The regions on this desk, in the order they stand in the row. */
  readonly opened: readonly string[]
  /** The row's own value (DK-01). Its keys never leave `opened`. */
  readonly layout: RegionLayout
  /** Last seen conversation revision while chat is on the rail (DK-01). */
  readonly chatTuckedAt?: number
  /** The file the file region held, root-relative. The machine and the root
   *  are facts of the session as it stands *now* and are deliberately not
   *  remembered: a Worker whose clone moved should reopen the same path
   *  under its new root, not chase a stale one. */
  readonly file?: string
}

/** The share a region arrives at when nothing remembers one for it. Files
 *  carries a tree beside a code column, so it takes the largest; the board
 *  takes enough for a diagram and most of the shell's 500px tools bar; the
 *  conversation reads at the rest. (The preset table DK-01 deleted called
 *  this Even, at 6 · 4 · 3.) */
export const REGION_SHARE: Readonly<Record<string, number>> = {
  files: 6,
  board: 4,
  chat: 3,
}

const shareFor = (key: string): number => REGION_SHARE[key] ?? 1

/** A Worker nobody has opened anything in: the conversation, full width.
 *  Not "everything at a preset" — a desk is regions that were *opened*
 *  (DK-02), and on a new Worker nobody has opened one. */
export const FIRST_DESK: DeskArrangement = {
  opened: ["chat"],
  layout: { sizes: { chat: shareFor("chat") }, tucked: [] },
}

/** What this desk can actually stand up right now, region by region: `true`
 *  for one it can open, or the sentence saying why it cannot. A desk asks
 *  this of itself once, at mount, and a remembered region the answer does
 *  not admit is dropped with that sentence rather than opened dead. */
export type DeskCapacity = Readonly<Record<string, true | string>>

/** A remembered desk, stood up against what this one can hold. */
export type DeskRestoration = {
  readonly arrangement: DeskArrangement
  /** What the memory asked for and this desk could not give, in the words
   *  it prints. Empty means everything came back. */
  readonly dropped: readonly string[]
}

/** The desk's arrangement as bytes. Versioned because a desk that grows a
 *  region key or a new field must still be able to read what an older build
 *  wrote — and an older build reading a newer blob opens fresh and says so
 *  rather than standing up half a desk it does not understand. */
const VERSION = 2
const isRevision = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0

export const writeArrangement = (arrangement: DeskArrangement): string =>
  JSON.stringify({
    v: VERSION,
    opened: [...arrangement.opened],
    sizes: { ...arrangement.layout.sizes },
    tucked: [...arrangement.layout.tucked],
    ...(arrangement.layout.tucked.includes("chat") && isRevision(arrangement.chatTuckedAt)
      ? { chatTuckedAt: arrangement.chatTuckedAt }
      : {}),
    ...(arrangement.file === undefined ? {} : { file: arrangement.file }),
  })

const stringsOf = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []

const isShare = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0

const sizesOf = (value: unknown): Record<string, number> =>
  isRecord(value) ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, number] => isShare(entry[1]))) : {}

/** The bytes as a record, or null for bytes that are not one. */
const parsedDesk = (remembered: string): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(remembered)
    return isRecord(value) ? value : null
  } catch {
    return null
  }
}

/** The word a dropped region is named by. A key this build has never heard
 *  of is printed as itself — inventing a name for it would be pretending to
 *  know what it was. */
const REGION_NAME: Readonly<Record<string, string>> = {
  files: "The file region",
  board: "The board",
  chat: "The conversation",
}
const nameOf = (key: string): string => REGION_NAME[key] ?? `The "${key}" region`

/** Where a region stands in the row. The order is the desk's, not the
 *  memory's and not the hand's: the file region at the left edge, the board
 *  beside it, then any region this build does not rank in the order it
 *  arrived, and the conversation holding the right edge (Brian, 2026-09-11:
 *  "CodeMirror | Board | Chat"; backlog/desk/design.html draws the file
 *  region left of the board and the conversation a column on the right).
 *  A region no rank names stands between the board and the conversation. */
const RANK: Readonly<Record<string, number>> = { files: 0, board: 1, chat: 3 }
const rankOf = (key: string): number => RANK[key] ?? 2

/** The regions in the order the desk stands them. No build has let a person
 *  move a region, so an order that differs from this one is only what an
 *  earlier build appended — a board opened before a file, a conversation
 *  written first — never a choice to keep; running a remembered desk through
 *  the same rule repairs it on load without a migration. Regions of equal
 *  rank keep their arrival order (`sort` is stable). */
const standOrder = (opened: readonly string[]): readonly string[] =>
  [...opened].sort((a, b) => rankOf(a) - rankOf(b))

/** Put a region on the desk at its own share, keeping what is already
 *  there. Opening a region that is already open changes nothing — a door is
 *  not a duplicate. */
export const openInArrangement = (
  arrangement: DeskArrangement,
  key: string,
): DeskArrangement =>
  arrangement.opened.includes(key)
    ? arrangement
    : {
        ...arrangement,
        opened: standOrder([...arrangement.opened, key]),
        layout: {
          sizes: {
            ...arrangement.layout.sizes,
            [key]: arrangement.layout.sizes[key] ?? shareFor(key),
          },
          tucked: arrangement.layout.tucked,
        },
      }

/** The row settled on a new layout. The layout is pruned to what is open,
 *  so the one value can never carry a share or a rail entry for a region
 *  the desk does not hold. */
export const settleLayout = (
  arrangement: DeskArrangement,
  layout: RegionLayout,
): DeskArrangement => {
  const kept = pruneLayout(layout, arrangement.opened)
  if (kept.tucked.includes("chat")) return { ...arrangement, layout: kept }
  const { chatTuckedAt: _seen, ...rest } = arrangement
  return { ...rest, layout: kept }
}

/** The file region's file, remembered or forgotten. */
export const settleFile = (
  arrangement: DeskArrangement,
  file: string | null,
): DeskArrangement => {
  if (file === null) {
    const { file: _forgotten, ...rest } = arrangement
    return rest
  }
  return { ...arrangement, file }
}

/**
 * A remembered desk, stood up on the desk that is here now.
 *
 * The rule is the ticket's: **open on what you can, and say what you
 * dropped**. A desk never fails whole — not for bytes it cannot read, not
 * for a region this build does not have, not for a Worker whose workspace
 * is gone, not for a shell that lent no whiteboard. Each of those loses one
 * region and keeps the rest, and the sentence it lost it for comes back for
 * the desk to print.
 *
 * The one thing every desk can always hold is the conversation, which is
 * why a desk that loses everything is still a desk.
 */
export const restoreArrangement = (
  remembered: string | undefined,
  capacity: DeskCapacity,
  first: DeskArrangement,
): DeskRestoration => {
  if (remembered === undefined) return { arrangement: first, dropped: [] }

  const parsed = parsedDesk(remembered)
  if (parsed === null || (parsed.v !== 1 && parsed.v !== VERSION)) {
    return {
      arrangement: first,
      dropped: ["The desk you left could not be read, so this one opened fresh."],
    }
  }

  const isAdmitted = (key: string): boolean => capacity[key] === true
  const droppedReason = (key: string): string => {
    const admits = capacity[key]
    return admits === undefined ? `${nameOf(key)} is not a region this desk has.` : `${nameOf(key)} could not be opened — ${admits}`
  }

  /* Order is the desk's, not the memory's: the regions the memory names
     are stood in `standOrder`, so a desk an earlier build wrote as Board |
     Files | Chat opens as Files | Board | Chat. Duplicates go silently —
     they are not a desk anyone lost. */
  const named = [...new Set(stringsOf(parsed.opened))]
  const opened = named.filter(isAdmitted)
  const dropped = named.filter((key) => !isAdmitted(key)).map(droppedReason)

  /* A desk of nothing is not a desk: it falls back to the regions it opens
     on for the first time. */
  const standing = standOrder(opened.length === 0 ? first.opened : opened)
  const layout = pruneLayout(
    { sizes: sizesOf(parsed.sizes), tucked: stringsOf(parsed.tucked) },
    standing,
  )
  /* Every standing region has a share, so a remembered desk that lost one
     opens at the proportions it was designed at rather than at an even 1. */
  const unsized = standing.filter((key) => layout.sizes[key] === undefined)
  const sizes = { ...layout.sizes, ...Object.fromEntries(unsized.map((key) => [key, shareFor(key)])) }

  /* A remembered file with no file region is a file with nowhere to go: the
     region's own loss already said why, so the file goes quietly with it.
     Kept while the region stands — whether the file still *reads* is the
     machine's answer, and the editor is what says so. */
  const file =
    typeof parsed.file === "string" && parsed.file !== "" && standing.includes("files")
      ? parsed.file
      : undefined

  return {
    arrangement: {
      opened: standing,
      layout: { sizes, tucked: layout.tucked },
      ...(layout.tucked.includes("chat") && parsed.v === VERSION && isRevision(parsed.chatTuckedAt)
        ? { chatTuckedAt: parsed.chatTuckedAt }
        : {}),
      ...(file === undefined ? {} : { file }),
    },
    dropped,
  }
}
