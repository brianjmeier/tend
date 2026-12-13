export const VERDICTS = ["approve", "ask for changes"] as const

export type Verdict = (typeof VERDICTS)[number]

export type Patch = { readonly path: string; readonly patch: string }

export type Finding = { readonly words: string; readonly path: string; readonly line: number; readonly lines: string }

export type Wrong = { readonly kind: "uncited" } | { readonly kind: "unchanged path"; readonly path: string } | { readonly kind: "unchanged line"; readonly path: string; readonly line: number }

export type Split = { readonly kind: "split"; readonly opening: string; readonly findings: readonly Finding[] } | { readonly kind: "wrong"; readonly words: string; readonly wrong: Wrong }

type Row = { readonly mark: "+" | "-" | " "; readonly line: number | null; readonly text: string }

type Hunk = { readonly first: number; readonly last: number; readonly rows: readonly Row[] }

type Cited = { readonly path: string; readonly line: number }

const HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/

const CITATION = /(?:^|[\s`'"([])([^\s`'"()[\]:]+):(\d+)/g

// Six rows each side of the cited one show what it says and what changed around it, without the rest of a long hunk.
const AROUND = 6

const markOf = (raw: string): Row["mark"] | null => {
  const first = raw.charAt(0)
  if (first === "+" || first === "-" || first === " ") return first
  return null
}

const hunkFrom = (header: RegExpExecArray, body: readonly string[]): Hunk => {
  const first = Number(header[1])
  const count = header[2] === undefined ? 1 : Number(header[2])
  const next = { line: first }
  const rows = body.flatMap((raw): Row[] => {
    const mark = markOf(raw)
    if (mark === null) return []
    if (mark === "-") return [{ mark, line: null, text: raw.slice(1) }]
    const row = { mark, line: next.line, text: raw.slice(1) }
    next.line += 1
    return [row]
  })
  return { first, last: first + Math.max(count, 1) - 1, rows }
}

export const hunksOf = (patch: string): readonly Hunk[] => {
  const lines = patch.split("\n")
  const starts = lines.flatMap((line, at) => (HEADER.test(line) ? [at] : []))
  return starts.map((start, at) => hunkFrom(HEADER.exec(lines[start]!)!, lines.slice(start + 1, starts[at + 1] ?? lines.length)))
}

const isInside = (hunk: Hunk, line: number): boolean => line >= hunk.first && line <= hunk.last

const numbered = (row: Row, width: number, cited: number): string => `${row.line === cited && row.mark !== "-" ? ">" : " "} ${(row.line === null ? "" : String(row.line)).padStart(width)} ${row.mark} ${row.text}`

const cutFrom = (hunk: Hunk, cited: Cited): string => {
  const at = Math.max(
    hunk.rows.findIndex((row) => row.line === cited.line && row.mark !== "-"),
    0,
  )
  const rows = hunk.rows.slice(Math.max(at - AROUND, 0), at + AROUND + 1)
  const width = String(hunk.last).length
  return [`${cited.path}, line ${cited.line}:`, ...rows.map((row) => numbered(row, width, cited.line))].join("\n")
}

const citationsIn = (words: string): readonly Cited[] => [...words.matchAll(CITATION)].map((found) => ({ path: found[1]!.replace(/^\.\//, ""), line: Number(found[2]) }))

const findingOf = (words: string, patches: ReadonlyMap<string, readonly Hunk[]>): Finding | Wrong => {
  const cited = citationsIn(words)
  const first = cited[0]
  if (first === undefined) return { kind: "uncited" }
  const changed = cited.find((one) => patches.has(one.path)) ?? null
  if (changed === null) return { kind: "unchanged path", path: first.path }
  const hunk = (patches.get(changed.path) ?? []).find((one) => isInside(one, changed.line)) ?? null
  if (hunk === null) return { kind: "unchanged line", path: changed.path, line: changed.line }
  return { words, path: changed.path, line: changed.line, lines: cutFrom(hunk, changed) }
}

const isFinding = (one: Finding | Wrong): one is Finding => "words" in one

const patchesOf = (patches: readonly Patch[]): ReadonlyMap<string, readonly Hunk[]> => {
  const joined = new Map<string, string>()
  for (const one of patches) joined.set(one.path, `${joined.get(one.path) ?? ""}${one.patch}`)
  return new Map([...joined].map(([path, patch]) => [path, hunksOf(patch)]))
}

export const linesOf = (words: string): readonly string[] => words.split("\n").filter((line) => line.trim() !== "")

// The first line names the commit read, and with approve what was checked; each line after it is one finding. A finding cites a line of the change, so a citation off the diff is refused by code and never reaches a reader.
export const splitReview = (words: string, patches: readonly Patch[]): Split => {
  const lines = linesOf(words).map((line) => line.trimEnd())
  const hunks = patchesOf(patches)
  const findings: Finding[] = []
  for (const line of lines.slice(1)) {
    const one = findingOf(line, hunks)
    if (!isFinding(one)) return { kind: "wrong", words: line, wrong: one }
    findings.push(one)
  }
  return { kind: "split", opening: lines.slice(0, 1).join(""), findings }
}

export const wordsWith = (opening: string, findings: readonly { readonly words: string }[]): string => [opening, ...findings.map((one) => one.words)].join("\n")
