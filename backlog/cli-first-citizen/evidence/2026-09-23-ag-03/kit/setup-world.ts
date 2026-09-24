/**
 * Lay out an isolated Tend "installation" under $TEND_RUN the way the desktop
 * shell's first run does (native/tend-shell/src/desktop/initial-sources.rs),
 * without the shell and without touching any real ~/.config/tend:
 *
 *   $TEND_RUN/home/.config/tend/contexts/context-builder  initial copy, placeholders filled
 *   $TEND_RUN/home/.config/tend/examples/{shells,pr-babysitters}
 *   $TEND_RUN/bundle/native/workers                      the shipped native station (--native-stations-directory)
 *
 * plus what live checks need (all inside $TEND_RUN):
 *
 *   contexts/shells            the Shells example ACTIVATED (a zellij + bash -l session, no agent)
 *   contexts/workers           TEND_WORKERS=customized (default): Workers "Customized" before first boot,
 *                              settings.json = login tend-dev, repositories [tend-dev/sandbox].
 *                              TEND_WORKERS=native: leave the shipped native alone (it fails on main; see runbook)
 *   bin/pi                     deterministic pi (tests/acceptance/agents/fake-pi.ts), on the daemon's PATH only
 *   bin/git-ssh-mirror         GIT_SSH_COMMAND serving git@github.com:<o>/<n>.git from git-mirrors/
 *   git-mirrors/tend-dev/sandbox.git   an offline bare repo on main
 *   home/.config/zellij/config.kdl     so zellij skips its first-run wizard
 *
 *   TEND_RUN=<abs dir> TEND_REPO=<checkout> bun setup-world.ts
 */
import { chmod, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import { dirname, join } from "node:path"

const kit = dirname(Bun.fileURLToPath(import.meta.url))
const repo = process.env.TEND_REPO
if (!repo?.startsWith("/")) throw new Error("set TEND_REPO to the absolute path of a Tend checkout")
const run = process.env.TEND_RUN
if (!run?.startsWith("/")) throw new Error("set TEND_RUN to an absolute directory")
const sh = (argv: string[], cwd?: string) => {
  const r = Bun.spawnSync(argv, { cwd, stdout: "pipe", stderr: "pipe", env: { PATH: process.env.PATH!, HOME: join(run, "home") } })
  if (r.exitCode !== 0) throw new Error(`${argv.join(" ")}: ${r.stderr.toString()}`)
  return r.stdout.toString()
}

const { writeContextSourceBundle } = await import(join(repo, "tooling/build/context-source-bundle.ts"))

const config = join(run, "home/.config/tend")
const contexts = join(config, "contexts")
const bundleDir = join(run, "bundle")
for (const d of [contexts, join(config, "drafts"), join(run, "bin"), join(run, "state")]) await mkdir(d, { recursive: true })

/* 1. The app bundle's context sources + native tree, as build:sidecar writes them. */
await writeContextSourceBundle(repo, bundleDir)
const bundle = JSON.parse(await readFile(join(bundleDir, "manifest.json"), "utf8"))
const roots: Record<string, string> = { contexts, examples: join(config, "examples") }
const slotValue: Record<string, string> = { examplesRoot: join(config, "examples"), draftsRoot: join(config, "drafts") }

/* 2. First-run initial copies (context-builder active; shells/pr-babysitters as examples). */
for (const copy of bundle.initialCopies) {
  const destination = join(roots[copy.destination.root]!, copy.destination.path)
  if (existsSync(destination)) { console.log(`keep ${destination}`); continue }
  for (const file of bundle.files as { path: string; utf8: string }[]) {
    if (!file.path.startsWith(`${copy.sourcePrefix}/`)) continue
    let text = file.utf8
    if (file.path === bundle.configuration.path) {
      for (const slot of bundle.configuration.slots) {
        text = text.replace(JSON.stringify(slot.placeholder), JSON.stringify(slotValue[slot.value]))
      }
    }
    const target = join(destination, file.path.slice(copy.sourcePrefix.length + 1))
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, text)
  }
  console.log(`installed ${destination}`)
}

/* 3. Activate Shells (the no-agent live session). */
if (!existsSync(join(contexts, "shells"))) {
  await cp(join(config, "examples/shells"), join(contexts, "shells"), { recursive: true })
  console.log(`activated ${join(contexts, "shells")}`)
}

/* 4. Workers: Customize (copy the shipped native into the contexts root) and
      configure it BEFORE its first activation. On main a Configure'd native
      never sees its settings (the pinned build inlines the shipped
      settings.json), and a fresh native fails its loop without a login. */
const workersMode = process.env.TEND_WORKERS ?? "customized"
if (workersMode === "customized" && !existsSync(join(contexts, "workers"))) {
  await cp(join(bundleDir, "native/workers"), join(contexts, "workers"), { recursive: true })
  await writeFile(join(contexts, "workers/settings.json"), JSON.stringify({
    machine: process.env.TEND_WORKERS_MACHINE ?? "local", login: "tend-dev", repositories: ["tend-dev/sandbox"], gcloudAuth: false, tunnels: false,
  }, null, 2) + "\n")
  console.log(`customized ${join(contexts, "workers")} (login tend-dev, repo tend-dev/sandbox)`)
}

/* 5. Program stand-ins, only on the isolated daemon's PATH. */
for (const name of (process.env.TEND_PROGRAMS ?? "pi,claude,codex,opencode,git-ssh-mirror").split(",")) {
  const text = (await readFile(join(kit, name), "utf8")).replaceAll("@TEND_REPO@", repo)
  await writeFile(join(run, "bin", name), text)
  await chmod(join(run, "bin", name), 0o755)
}

/* 6. An offline "GitHub" repository for managed clones. */
const mirror = join(run, "git-mirrors/tend-dev/sandbox.git")
if (!existsSync(mirror)) {
  const src = join(run, "git-src")
  await rm(src, { recursive: true, force: true }); await mkdir(src, { recursive: true })
  sh(["git", "init", "-q", "-b", "main", "."], src)
  await writeFile(join(src, "README.md"), "# sandbox\n\nA local stand-in repository for Tend live checks.\n")
  sh(["git", "add", "."], src)
  sh(["git", "-c", "user.name=Tend", "-c", "user.email=tend@example.invalid", "commit", "-qm", "sandbox"], src)
  await mkdir(dirname(mirror), { recursive: true })
  sh(["git", "clone", "-q", "--bare", src, mirror])
  console.log(`mirror ${mirror}`)
}

/* 7. zellij without its first-run wizard. */
const zellijConfig = join(run, "home/.config/zellij/config.kdl")
if (!existsSync(zellijConfig)) {
  await mkdir(dirname(zellijConfig), { recursive: true })
  await writeFile(zellijConfig, sh(["zellij", "setup", "--dump-config"]) + "\nshow_startup_tips false\nshow_release_notes false\n")
}
console.log(`native stations: ${join(bundleDir, "native")}`)
