#!/usr/bin/env bun
import { readdir, rename, rm } from "node:fs/promises"
import { findChromium, parseArgs, profileNamed } from "./board-proof/args.ts"
import { runScenario } from "./board-proof/proof.ts"
import { scenarioOf } from "./board-proof/scenario.ts"
import { serveDev, serveGiven, serveProd } from "./board-proof/serve.ts"

const browsersRoot = process.env.PLAYWRIGHT_BROWSERS_PATH ?? "/opt/pw-browsers"
process.env.PLAYWRIGHT_BROWSERS_PATH = browsersRoot
const { chromium } = await import("playwright")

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
const profiles = (args.profiles === "all" ? scenario.profiles : args.profiles).map((name) => profileNamed(name)).filter((profile) => profile !== undefined)
for (const profile of profiles) {
  if (!scenario.profiles.includes(profile.name)) {
    console.error(`${scenario.name} does not play on ${profile.name}; it lists ${scenario.profiles.join(", ")}`)
    process.exit(2)
  }
}

const executablePath = process.env.TEND_CHROMIUM || findChromium(browsersRoot, await readdir(browsersRoot).catch(() => []))
if (executablePath === null) {
  console.error(`no Chromium under ${browsersRoot}; this script installs none (point TEND_CHROMIUM at one)`)
  process.exit(2)
}

const outDir = `${repoRoot}/.cache/board-proof/${scenario.name}`
const runDir = `${outDir}.run`
await rm(runDir, { recursive: true, force: true })
const served = args.base !== undefined ? serveGiven(args.base) : args.prod ? await serveProd(repoRoot, `${repoRoot}/.cache/board-proof/dist`) : await serveDev(repoRoot)
console.log(`harness ${served.base} (${args.base !== undefined ? "given" : args.prod ? "vite build + preview" : "vite dev"})`)
console.log(`${scenario.name}: ${scenario.about}`)

const browser = await chromium.launch({ executablePath })
const outcomes = []
let completed = false
try {
  for (const profile of profiles) {
    outcomes.push(await runScenario(browser, scenario, profile, served.base, runDir, (line) => console.log(line)))
  }
  completed = true
} finally {
  await browser.close()
  await served.close()
  await rm(`${runDir}/video-tmp`, { recursive: true, force: true })
  if (!completed) console.error(`the run did not complete; what it left is in ${runDir}, and the last completed run stands in ${outDir}`)
}
await rm(outDir, { recursive: true, force: true })
await rename(runDir, outDir)

console.log("")
for (const outcome of outcomes) {
  console.log(`${outcome.ok ? "PASS" : "FAIL"} ${scenario.name} on ${outcome.profile}: ${outcome.video === null ? "no video" : `${outDir}/${outcome.video}`}, ${outcome.shots.length} screenshots`)
  for (const failure of outcome.failures) console.log(`  - ${failure}`)
}
console.log(`output: ${outDir}`)
process.exit(outcomes.every((outcome) => outcome.ok) ? 0 : 1)
