import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const proofRoot = await mkdtemp(join(tmpdir(), "tend-view-styles-binary-"))
const stationDirectory = join(proofRoot, "stations", "demo")
const cleanCwd = join(proofRoot, "clean-cwd")
const entryPath = join(proofRoot, "entry.ts")
const executablePath = join(proofRoot, "view-styles-proof")

try {
  await mkdir(stationDirectory, { recursive: true })
  await mkdir(cleanCwd, { recursive: true })
  await writeFile(
    join(stationDirectory, "tend.view.tsx"),
    `export default () => (
  <section className="mt-7 bg-paper type-stamp">Demo</section>
)
`,
  )

  const compilerPath = resolve(import.meta.dir, "../../apps/daemon/src/stations/station-view-styles.ts")
  await writeFile(
    entryPath,
    `import { buildStationViewStyles } from ${JSON.stringify(compilerPath)}

const { css } = await buildStationViewStyles(${JSON.stringify(stationDirectory)}, new Set())
const hasSpacing = css.includes(".mt-7")
const hasSharedToken = css.includes("var(--color-paper)")
console.log(\`mt-7=\${hasSpacing}\`)
console.log(\`color-paper=\${hasSharedToken}\`)
if (!hasSpacing || !hasSharedToken) process.exitCode = 1
`,
  )

  const build = await Bun.build({
    entrypoints: [entryPath],
    compile: { outfile: executablePath },
  })
  if (!build.success) {
    for (const log of build.logs) console.error(log)
    console.log("NO-GO")
    process.exitCode = 1
  } else {
    const builtExecutable = build.outputs[0]?.path ?? executablePath
    const run = Bun.spawnSync([builtExecutable], {
      cwd: cleanCwd,
      stderr: "pipe",
      stdout: "pipe",
    })
    const stdout = run.stdout.toString().trim()
    const stderr = run.stderr.toString().trim()
    if (stdout.length > 0) console.log(stdout)
    if (stderr.length > 0) console.error(stderr)

    const go =
      run.exitCode === 0 &&
      stdout.includes("mt-7=true") &&
      stdout.includes("color-paper=true")
    console.log(go ? "GO" : "NO-GO")
    if (!go) process.exitCode = 1
  }
} finally {
  await rm(proofRoot, { recursive: true, force: true })
}
