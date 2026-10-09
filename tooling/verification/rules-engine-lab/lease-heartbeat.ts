import { join } from "node:path"

const directory = import.meta.dir
const bun = process.env.TEND_FIXTURE_BUN!
const incarnation = process.env.TEND_FIXTURE_LEASE_CHILD_INCARNATION!
const release = process.env.TEND_FIXTURE_LEASE_CHILD_RELEASE!
if (!bun || !incarnation || !release || !process.env.TEND_FIXTURE_LEASE_HOME) throw new Error("The declared grandchild has no private lease.")
process.on("SIGTERM", () => {})
const child = Bun.spawn([bun, `--preload=${join(directory, "lease.ts")}`, join(directory, "lease-grandchild.ts")], {
  cwd: directory,
  env: { ...process.env, TEND_FIXTURE_LEASE_PARTICIPANT: "grandchild", TEND_FIXTURE_LEASE_INCARNATION: incarnation, TEND_FIXTURE_LEASE_RELEASE: release },
  stdin: "ignore", stdout: "ignore", stderr: "ignore",
})
const limit = setTimeout(() => process.exit(77), 12_000)
const code = await child.exited
clearTimeout(limit)
process.exitCode = code
