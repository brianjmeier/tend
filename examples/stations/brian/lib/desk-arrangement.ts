
import { pruneLayout, type RegionLayout } from "tend/kit"

import { isRecord } from "./decode"

export type DeskArrangement = {
  readonly opened: readonly string[]
  readonly layout: RegionLayout
  readonly chatTuckedAt?: number
  readonly file?: string
}

export const REGION_SHARE: Readonly<Record<string, number>> = {
  files: 6,
  board: 4,
  chat: 3,
}

const shareFor = (key: string): number => REGION_SHARE[key] ?? 1

export const FIRST_DESK: DeskArrangement = {
  opened: ["chat"],
  layout: { sizes: { chat: shareFor("chat") }, tucked: [] },
}

export type DeskCapacity = Readonly<Record<string, true | string>>

export type DeskRestoration = {
  readonly arrangement: DeskArrangement
  readonly dropped: readonly string[]
}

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

const parsedDesk = (remembered: string): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(remembered)
    return isRecord(value) ? value : null
  } catch {
    return null
  }
}

const REGION_NAME: Readonly<Record<string, string>> = {
  files: "The file region",
  board: "The board",
  chat: "The conversation",
}
const nameOf = (key: string): string => REGION_NAME[key] ?? `The "${key}" region`

const RANK: Readonly<Record<string, number>> = { files: 0, board: 1, chat: 3 }
const rankOf = (key: string): number => RANK[key] ?? 2

const standOrder = (opened: readonly string[]): readonly string[] =>
  [...opened].sort((a, b) => rankOf(a) - rankOf(b))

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

export const settleLayout = (
  arrangement: DeskArrangement,
  layout: RegionLayout,
): DeskArrangement => {
  const kept = pruneLayout(layout, arrangement.opened)
  if (kept.tucked.includes("chat")) return { ...arrangement, layout: kept }
  const { chatTuckedAt: _seen, ...rest } = arrangement
  return { ...rest, layout: kept }
}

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

  const named = [...new Set(stringsOf(parsed.opened))]
  const opened = named.filter(isAdmitted)
  const dropped = named.filter((key) => !isAdmitted(key)).map(droppedReason)

  const standing = standOrder(opened.length === 0 ? first.opened : opened)
  const layout = pruneLayout(
    { sizes: sizesOf(parsed.sizes), tucked: stringsOf(parsed.tucked) },
    standing,
  )
  const unsized = standing.filter((key) => layout.sizes[key] === undefined)
  const sizes = { ...layout.sizes, ...Object.fromEntries(unsized.map((key) => [key, shareFor(key)])) }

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
