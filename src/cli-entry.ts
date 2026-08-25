import { runTendCliInProcess } from "./cli"

/* A one-shot: exit as soon as the answer is written, so nothing a call
   left open (a stream, a socket) can hold the shell. */
process.exit(await runTendCliInProcess(Bun.argv.slice(2)))
