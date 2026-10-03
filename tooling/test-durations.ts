
export type FileDuration = { file: string; seconds: number; tests: number; failed: number }

export const fileDurations = (xml: string): FileDuration[] => {
  const rows = new Map<string, FileDuration>()
  for (const [, attributes, body = ""] of xml.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const read = (name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(attributes!)?.[1]
    const file = read("file")
    if (file === undefined) continue
    const row = rows.get(file) ?? { file, seconds: 0, tests: 0, failed: 0 }
    row.seconds += Number(read("time") ?? 0)
    row.tests += 1
    if (/<(?:failure|error)\b/.test(body)) row.failed += 1
    rows.set(file, row)
  }
  return [...rows.values()].sort((a, b) => b.seconds - a.seconds)
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const report = args.find((argument) => !argument.startsWith("--"))
  if (report === undefined) {
    console.error("usage: bun run tooling/test-durations.ts <junit.xml> [--top N] [--json]")
    process.exit(2)
  }
  const topIndex = args.indexOf("--top")
  const top = topIndex === -1 ? 30 : Number(args[topIndex + 1])
  const asJson = args.includes("--json")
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
