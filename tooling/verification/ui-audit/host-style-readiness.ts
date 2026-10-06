import assert from "node:assert/strict"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { AuditManifest } from "./serve"

const [file, root] = Bun.argv.slice(2)
assert.ok(file && root, "Usage: host-style-readiness.ts owned-launch.json immutable-host-root")
const manifest: AuditManifest = JSON.parse(await readFile(file, "utf8"))
const inventory = JSON.parse(await readFile(join(root, "css-source-inventory.json"), "utf8"))
const path = "/@fs" + join(root, "packages/kit/src/design-system.css") + "?direct"
const response = await fetch(new URL(path, manifest.url))
assert.equal(response.status, 200)
assert.ok(response.headers.get("content-type")?.includes("text/css"))
const css = await response.text()
const required = [".phone\\:ml-0", ".basis-full", ".min-h-11"]
const rules = required.map(selector => {
  const at = css.indexOf(selector)
  assert.ok(at >= 0, `The actual compiled CSS lacks ${selector}`)
  return { selector, compiled: css.slice(at, css.indexOf("}\n", at) + 1) }
})
assert.ok(rules[0]!.compiled.includes(":root[data-phone]") && /margin-left:\s*0px;/.test(rules[0]!.compiled), "Phone margin must bind the actual platform marker and zero spacing")
assert.ok(rules[1]!.compiled.includes("flex-basis: 100%"))
assert.ok(rules[2]!.compiled.includes("min-height: calc(var(--spacing) * 11)"))
const proof = { root, path, compiledCssSha256: new Bun.CryptoHasher("sha256").update(css).digest("hex"), cssBytes: css.length, sources: inventory.sources.map((source: { directive: string; path: string; files: string[] }) => ({ directive: source.directive, path: source.path, files: source.files.length })), rules, allRequiredRulesPresent: true, boundary: "Direct owned Vite stylesheet compilation proof. Actual viewport geometry remains the browser owner's check; no state or UI mutation." }
await writeFile(join(manifest.evidence, "host-style-readiness.json"), JSON.stringify(proof, null, 2) + "\n")
console.log(JSON.stringify(proof, null, 2))
