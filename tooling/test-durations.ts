/**
 * Which test files take the time (REL-02). Reads a Bun junit report and
 * prints one row per file, slowest first, summing every test case's own
 * time under its `file` attribute — the file-level suite's `time` is not
 * cumulative in Bun's report, the cases' are the truth.
 *
 *   bun test --reporter=junit --reporter-outfile=.cache/junit.xml
 *   bun run tooling/test-durations.ts .cache/junit.xml [--top 30] [--json]
 *
 * Reads the report only; writes nothing.
 */

const args = process.argv.slice(2)
const report = args.find((argument) => !argument.startsWith("--"))
if (report === undefined) {
  console.error("usage: bun run tooling/test-durations.ts <junit.xml> [--top N] [--json]")
  process.exit(2)
}
const topIndex = args.indexOf("--top")
const top = topIndex === -1 ? 30 : Number(args[topIndex + 1])
const asJson = args.includes("--json")

export type FileDuration = { file: string; seconds: number; tests: number; failed: number }

/** One row per file from the report's `<testcase …>` elements. Attribute
 *  order is Bun's, but each attribute is read by name so order is not
 *  load-bearing. */
export const fileDurations = (xml: string): FileDuration[] => {
  const rows = new Map<string, FileDuration>()
  for (const match of xml.matchAll(/<testcase\b([^>]*?)\/?>/g)) {
    const attributes = match[1]!
    const read = (name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(attributes)?.[1]
    const file = read("file")
    if (file === undefined) continue
    const row = rows.get(file) ?? { file, seconds: 0, tests: 0, failed: 0 }
    row.seconds += Number(read("time") ?? 0)
    row.tests += 1
    /* A failing case carries a <failure> child, so it is not self-closing;
       the element's own attributes say nothing about it. Counted below. */
    rows.set(file, row)
  }
  for (const match of xml.matchAll(/<testcase\b([^>]*?)>(?:(?!<\/testcase>)[\s\S])*?<(?:failure|error)\b/g)) {
    const file = /\bfile="([^"]*)"/.exec(match[1]!)?.[1]
    const row = file === undefined ? undefined : rows.get(file)
    if (row) row.failed += 1
  }
  return [...rows.values()].sort((a, b) => b.seconds - a.seconds)
}

if (import.meta.main) {
  const rows = fileDurations(await Bun.file(report).text())
  const total = rows.reduce((sum, row) => sum + row.seconds, 0)
  const shown = rows.slice(0, top)
  if (asJson) {
    console.log(JSON.stringify({ files: rows.length, totalSeconds: total, top: shown }, null, 2))
  } else {
    console.log(`${rows.length} files, ${total.toFixed(1)} s of test time; top ${shown.length} = ${((shown.reduce((s, r) => s + r.seconds, 0) / total) * 100).toFixed(1)} %`)
    console.log("")
    console.log("| # | file | s | tests | failed |")
    console.log("|---|---|---|---|---|")
    shown.forEach((row, index) => {
      console.log(`| ${index + 1} | \`${row.file}\` | ${row.seconds.toFixed(1)} | ${row.tests} | ${row.failed} |`)
    })
  }
}
