#!/usr/bin/env bun
/**
 * One script proves a board change with a mouse, a finger and a Pencil (BD-02).
 *
 *   bun tooling/visual/board-proof.mjs --scenario <name> [--profile desk|ipad-land|ipad-port]... [--prod] [--base <url>]
 *
 * It serves the visual harness (the desktop dev server; `--prod` builds it
 * and serves the build; `--base` uses a server already up), opens
 * visual.html?state=whiteboard on each profile, plays the scenario from
 * tooling/visual/board-scenarios/<name>.ts with a mouse, a finger (CDP
 * touch) or a pen (CDP mouse with pointerType pen, force and tilt), and
 * writes a video, step screenshots and facts.json into
 * .cache/board-proof/<name>/. It prints the facts the scenario asserts and
 * exits non-zero when a check fails or the page errs.
 *
 * Chromium is the one Playwright downloaded under /opt/pw-browsers
 * (PLAYWRIGHT_BROWSERS_PATH), or TEND_CHROMIUM; the script installs none,
 * and it never touches ~/.config/tend/.
 */
import { readdir, rm } from "node:fs/promises"
import { chromium } from "playwright"
import { findChromium, parseArgs, profileNamed } from "./board-proof/args.ts"
import { runScenario } from "./board-proof/proof.ts"
import { scenarioOf } from "./board-proof/scenario.ts"
import { serveDev, serveGiven, serveProd } from "./board-proof/serve.ts"

const repoRoot = new URL("../../", import.meta.url).pathname.replace(/\/$/, "")
const scenariosDir = `${repoRoot}/tooling/visual/board-scenarios`

const args = parseArgs(process.argv.slice(2))
if ("error" in args) {
  console.error(args.error)
  process.exit(2)
}

const scenarioNames = (await readdir(scenariosDir)).filter((entry) => entry.endsWith(".ts")).map((entry) => entry.slice(0, -".ts".length))
if (!scenarioNames.includes(args.scenario)) {
  console.error(`no scenario named ${args.scenario} under tooling/visual/board-scenarios/; there are: ${scenarioNames.join(", ")}`)
  process.exit(2)
}
const scenario = scenarioOf(args.scenario, await import(`${scenariosDir}/${args.scenario}.ts`))
if ("error" in scenario) {
  console.error(scenario.error)
  process.exit(2)
}
const profiles = (args.profiles === "all" ? scenario.profiles : args.profiles).map((name) => profileNamed(name))
for (const profile of profiles) {
  if (profile !== undefined && !scenario.profiles.includes(profile.name)) {
    console.error(`${scenario.name} does not play on ${profile.name}; it lists ${scenario.profiles.join(", ")}`)
    process.exit(2)
  }
}

const browsersRoot = process.env.PLAYWRIGHT_BROWSERS_PATH ?? "/opt/pw-browsers"
const executablePath = process.env.TEND_CHROMIUM || findChromium(browsersRoot, await readdir(browsersRoot).catch(() => []))
if (executablePath === null) {
  console.error(`no Chromium under ${browsersRoot}; this script installs none (point TEND_CHROMIUM at one)`)
  process.exit(2)
}

const outDir = `${repoRoot}/.cache/board-proof/${scenario.name}`
await rm(outDir, { recursive: true, force: true })
const served = args.base !== undefined ? serveGiven(args.base) : args.prod ? await serveProd(repoRoot, `${repoRoot}/.cache/board-proof/dist`) : await serveDev(repoRoot)
console.log(`harness ${served.base} (${args.base !== undefined ? "given" : args.prod ? "vite build + preview" : "vite dev"})`)
console.log(`${scenario.name}: ${scenario.about}`)

const browser = await chromium.launch({ executablePath })
const outcomes = []
try {
  for (const profile of profiles) {
    if (profile === undefined) continue
    outcomes.push(await runScenario(browser, scenario, profile, served.base, outDir, (line) => console.log(line)))
  }
} finally {
  await browser.close()
  await served.close()
  await rm(`${outDir}/video-tmp`, { recursive: true, force: true })
}

console.log("")
for (const outcome of outcomes) {
  console.log(`${outcome.ok ? "PASS" : "FAIL"} ${scenario.name} on ${outcome.profile}: ${outcome.video === null ? "no video" : `${outDir}/${outcome.video}`}, ${outcome.shots.length} screenshots`)
  for (const failure of outcome.failures) console.log(`  - ${failure}`)
}
console.log(`output: ${outDir}`)
process.exit(outcomes.every((outcome) => outcome.ok) ? 0 : 1)
