import { writeFile } from "node:fs/promises"
import { join } from "node:path"

const [file] = Bun.argv.slice(2)
if (!file) throw new Error("Usage: inspect-imports.ts /absolute/owned-manifest.json")
const manifest = await Bun.file(file).json()
const html = await (await fetch(new URL("/@fs/Users/brianmeier/.codex/worktrees/2c4b/tend/.cache/verification/ui-audit/run-wrXerK9t/audit.html", manifest.url))).text()
const entry = html.match(/<script[^>]+src="([^"]+)"/)?.[1]
if (!entry) throw new Error("The owned bootstrap entry is absent")
const pending = [entry]
const seen = new Set<string>()
const responses: object[] = []
const failures: object[] = []
while (pending.length && seen.size < 600) {
  const batch = pending.splice(0, 12).filter(path => !seen.has(path))
  for (const path of batch) seen.add(path)
  await Promise.all(batch.map(async path => {
    const response = await fetch(new URL(path, manifest.url), { signal: AbortSignal.timeout(10000) })
    const body = await response.text()
    const type = response.headers.get("content-type")
    responses.push({ path, status: response.status, type })
    if (!response.ok || type?.includes("text/html")) { failures.push({ path, status: response.status, type, body: body.slice(0, 700) }); return }
    if (!type?.includes("javascript")) return
    for (const match of body.matchAll(/(?:\bfrom\s*|\bimport\s*)["']([^"']+)["']/g)) {
      if (match[1]!.startsWith("/") && !seen.has(match[1]!)) pending.push(match[1]!)
    }
  }))
}
await writeFile(join(manifest.evidence, "bootstrap-import-graph.json"), JSON.stringify({ entry, responses, failures, boundedAt: seen.size, remaining: pending.length }, null, 2) + "\n")
console.log(JSON.stringify({ fetched: responses.length, failures, remaining: pending.length }, null, 2))
