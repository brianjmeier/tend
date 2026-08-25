import { runTendCli } from "./cli"

process.exitCode = await runTendCli(Bun.argv.slice(2), {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  env: process.env,
  tty: process.stdout.isTTY === true,
})
