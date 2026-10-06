import assert from "node:assert/strict"
import { cp, lstat, realpath } from "node:fs/promises"
import { dirname, resolve } from "node:path"

const args = Bun.argv.slice(2)
const source = args[args.indexOf("--source") + 1]
const output = args[args.indexOf("--output") + 1]
assert.ok(args.includes("--source") && args.includes("--output") && source && output)
const path = await realpath(source)
const parent = await realpath(dirname(resolve(output)))
const permitted = (candidate: string) => candidate.startsWith("/private/tmp/tend-") || candidate.includes("/.cache/verification/ui-audit/")
assert.ok(permitted(path) && permitted(parent), "This preparation script copies only owned QA fixtures inside their existing private parents")
assert.equal(await lstat(output).then(() => true, error => { if (error.code === "ENOENT") return false; throw error }), false, "The output directory must be new")
await cp(path, output, { recursive: true, dereference: true, errorOnExist: true })
console.log("Prepared owned QA source; no native installer, dependency installation or provider was run.")
