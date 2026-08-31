import { runTendCliInProcess } from "./cli"

/* A one-shot, after the pipe has drained. A hard exit truncates large JSON
   answers at the pipe buffer boundary. */
process.exitCode = await runTendCliInProcess(Bun.argv.slice(2))
