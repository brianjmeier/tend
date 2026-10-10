import { access, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { loadStationSources } from "./load"
import { rulesReading } from "./reading"
import { analyzeClosureReads, analyzeReads, lintStationRules, type AnalysisInput } from "./reads"
import { generateReadsFile } from "./reads-file"

const usage = "Usage: bun run station-rules <reads|write> <station dir> or bun run station-rules reading <station dir> <path>"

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
  const validCommand = (command === "reading" && extra.length === 1 && extra[0]!.trim() !== "") || ((command === "reads" || command === "write") && extra.length === 0)
  if (!validCommand || station === undefined || station.trim() === "") {
    console.error(usage)
    process.exitCode = 1
  } else {
    try {
      const root = resolve(import.meta.dir, "../..")
      const directory = resolve(station)
      if (command === "reading") {
        const file = join(directory, "rules.reads.ts")
        try {
          await access(file)
        } catch (error) {
          if (error instanceof Error && "code" in error && (error.code === "ENOENT" || error.code === "ENOTDIR")) throw new Error(`${usage}; ${station}: missing rules.reads.ts`)
          throw error
        }
        const { READS } = await import(pathToFileURL(file).href)
        const rules = rulesReading(READS, extra[0]!)
        for (const rule of rules) console.log(`${rule.name}  ${rule.reads.join(" ")}`)
        if (rules.length === 0) console.log(`No rules read ${extra[0]}.`)
      } else if (command === "reads") process.exitCode = await readsCommand(root, directory, console.log)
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
