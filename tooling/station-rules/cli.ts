import { resolve } from "node:path"
import { loadStationSources } from "./load"
import { analyzeReads } from "./reads"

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
  if (command !== "reads" || station === undefined || extra.length > 0) {
    console.error("Usage: bun run station-rules reads <station dir>")
    process.exitCode = 1
  } else {
    try {
      process.exitCode = await readsCommand(resolve(import.meta.dir, "../.."), resolve(station), console.log)
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error))
      process.exitCode = 1
    }
  }
}
