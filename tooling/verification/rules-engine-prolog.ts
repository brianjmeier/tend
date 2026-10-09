import { join } from "node:path"
import { realTimers } from "../../packages/protocol/src/timers"
import { explainCaptured } from "./rules-engine-prolog/index"
import { createStandaloneRunner } from "./rules-engine-prolog/process"

const usage = "Usage: bun tooling/verification/rules-engine-prolog.ts --input <captured-evidence.json> --query why|alternatives"

const main = async (args: readonly string[]): Promise<void> => {
  if (args.length !== 4) throw new Error(usage)
  if (args[0] !== "--input" || args[2] !== "--query" || !["why", "alternatives"].includes(args[3]!)) throw new Error(usage)
  const file = Bun.file(args[1]!)
  if (file.size > 65_536) throw new Error("Invalid or overbound explanation evidence")
  const raw = await file.text()
  const run = createStandaloneRunner({
    bun: process.execPath,
    worker: join(import.meta.dir, "rules-engine-prolog/worker.ts"),
    runtimePackage: join(import.meta.dir, "rules-engine-prolog/runtime/node_modules/swipl-wasm"),
    timers: realTimers,
    budgetMs: 10_000,
  })
  const result = await explainCaptured(raw, run)
  process.stdout.write(`${JSON.stringify(args[3] === "why" ? result.why : result.alternatives, null, 2)}\n`)
}

try { await main(process.argv.slice(2)) } catch (error) {
  process.stderr.write(`${error instanceof Error && (error.message === usage || error.message === "Invalid or overbound explanation evidence") ? error.message : "Explanation unavailable"}\n`)
  process.exitCode = 1
}
