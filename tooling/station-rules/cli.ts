import { writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { loadStationSources } from "./load"
import { analyzeClosureReads, analyzeReads, lintStationRules, type AnalysisInput } from "./reads"
import { generateReadsFile } from "./reads-file"

export const writeCommand = async (input: AnalysisInput, station: string, save: (path: string, text: string) => Promise<void>): Promise<"written" | "no-rules"> => {
  const findings = [...new Set(lintStationRules(input).map(({ finding }) => finding))]
  if (findings.length > 0) throw new Error(findings.join("\n"))
  const rules = analyzeClosureReads(input)
  if (rules.length === 0) return "no-rules"
  const text = generateReadsFile(rules)
  await save(join(station, "rules.reads.ts"), text)
  return "written"
}

export const readsCommand = async (root: string, station: string, write: (line: string) => void): Promise<number> => {
  const started = performance.now()
  const rules = analyzeReads(await loadStationSources(root, station))
  for (const rule of rules) {
    const fields = [rule.name, rule.reads.join(" ")]
    if (rule.problems.length > 0) fields.push(`[problems: ${rule.problems.join("; ")}]`)
    if (rule.impure.length > 0) fields.push(`[impure: ${rule.impure.join("; ")}]`)
    write(fields.join("  "))
  }
  write(`Analyzed ${rules.length} rules in ${(performance.now() - started).toFixed(1)} ms`)
  return rules.some(({ problems }) => problems.length > 0) ? 1 : 0
}

if (import.meta.main) {
  const [command, station, ...extra] = process.argv.slice(2)
  if ((command !== "reads" && command !== "write") || station === undefined || extra.length > 0) {
    console.error("Usage: bun run station-rules <reads|write> <station dir>")
    process.exitCode = 1
  } else {
    try {
      const root = resolve(import.meta.dir, "../..")
      const directory = resolve(station)
      if (command === "reads") process.exitCode = await readsCommand(root, directory, console.log)
      else {
        const result = await writeCommand(await loadStationSources(root, directory), directory, (path, text) => writeFile(path, text, "utf8"))
        if (result === "written") console.log(`Wrote ${join(station, "rules.reads.ts")}`)
        else console.log(`No rules in ${station}`)
      }
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error))
      process.exitCode = 1
    }
  }
}
