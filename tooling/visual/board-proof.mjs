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
 * Chromium, and the ffmpeg that writes the video, are the ones Playwright
 * downloaded under /opt/pw-browsers (PLAYWRIGHT_BROWSERS_PATH, which the
 * script sets to that when the shell did not), or TEND_CHROMIUM for the
 * browser; the script installs none, and it never touches ~/.config/tend/.
 * The last completed run's output stands until this run has completed.
 */
import { readdir, rename, rm } from "node:fs/promises"
import { findChromium, parseArgs, profileNamed } from "./board-proof/args.ts"
import { runScenario } from "./board-proof/proof.ts"
import { scenarioOf } from "./board-proof/scenario.ts"
import { serveDev, serveGiven, serveProd } from "./board-proof/serve.ts"

/* Playwright reads the variable when it loads, for its ffmpeg as much as
   for the browser; so the default goes first and Playwright comes after. */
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
const profiles = (args.profiles === "all" ? scenario.profiles : args.profiles).map((name) => profileNamed(name))
for (const profile of profiles) {
  if (profile !== undefined && !scenario.profiles.includes(profile.name)) {
    console.error(`${scenario.name} does not play on ${profile.name}; it lists ${scenario.profiles.join(", ")}`)
    process.exit(2)
  }
}

const executablePath = process.env.TEND_CHROMIUM || findChromium(browsersRoot, await readdir(browsersRoot).catch(() => []))
if (executablePath === null) {
  console.error(`no Chromium under ${browsersRoot}; this script installs none (point TEND_CHROMIUM at one)`)
  process.exit(2)
}

/* The run is written to a fresh folder beside the scenario's, and takes the
   scenario's place once every profile has played: a run that dies on the
   way (a browser that will not start, an ffmpeg that is not there) leaves
   the last completed run's video, shots and facts where they were. */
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
    if (profile === undefined) continue
    outcomes.push(await runScenario(browser, scenario, profile, served.base, runDir, (line) => console.log(line)))
  }
  completed = true
} finally {
  await browser.close()
  await served.close()
  await rm(`${runDir}/video-tmp`, { recursive: true, force: true })
  /* The error itself follows, uncaught, and exits 1. */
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
