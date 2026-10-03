import { runTendCliInProcess } from "./cli"

process.exitCode = await runTendCliInProcess(Bun.argv.slice(2))
