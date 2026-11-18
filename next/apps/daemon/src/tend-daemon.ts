import { itselfOf, modeOf, versionOf } from "./itself"

declare const TEND_BUILT_AS: string | undefined

const itself = itselfOf({ execPath: process.execPath, main: Bun.main, built: typeof TEND_BUILT_AS === "string" ? TEND_BUILT_AS : null })
if (typeof itself === "string") {
  process.stderr.write(`${itself}\n`)
  process.exit(2)
}

const mode = modeOf(process.argv.slice(2))

if (mode.kind === "isolate") {
  const { runIsolateChild } = await import("./isolate/child")
  await runIsolateChild(Bun.stdin.stream(), (line) => {
    process.stdout.write(line)
  })
  process.exit(0)
} else if (mode.kind === "helper") {
  const { runHelper } = await import("../../helper/src/main")
  await runHelper(mode.args)
} else if (mode.kind === "version") {
  const named = versionOf(itself, mode.args)
  if (named.kind === "refused") {
    process.stderr.write(`${named.why}\n`)
    process.exit(2)
  }
  process.stdout.write(`${named.build}\n`)
  process.exit(0)
} else {
  const { runDaemon } = await import("./main")
  await runDaemon(mode.args, itself)
}
