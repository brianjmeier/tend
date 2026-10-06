import assert from "node:assert/strict"
import { cp, lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import { dirname, join, relative, resolve } from "node:path"

export async function prepareHostSnapshot(evidence: string, repo: string) {
  const root = join(evidence, "host-source-" + crypto.randomUUID())
  await mkdir(root, { mode: 0o700 })
  for (const name of ["renderer", "kit", "protocol", "boards", "tend"]) {
    const target = join(root, "packages", name, "src")
    await mkdir(target, { recursive: true })
    await cp(join(repo, "packages", name, "src"), target, { recursive: true, dereference: true, filter: path => !/\.(test|gate|spec)\.[cm]?[jt]sx?$/.test(path) })
  }
  await cp(join(repo, "packages/kit/motion"), join(root, "packages/kit/motion"), { recursive: true, dereference: true, filter: path => !/\.(test|gate|spec)\.[cm]?[jt]sx?$/.test(path) })
  await copyCssSourceInventory(root, repo)
  return fingerprintHostSnapshot(root)
}

async function copyCssSourceInventory(root: string, repo: string) {
  const cssFile = join(repo, "packages/kit/src/design-system.css")
  const css = await readFile(cssFile, "utf8")
  const sources = [...css.matchAll(/^@source\s+"([^"]+)";/gm)].map(match => {
    const directory = resolve(dirname(cssFile), match[1]!)
    const path = relative(repo, directory)
    assert.ok(!path.startsWith("..") && !path.startsWith("/"), "CSS source inventory must remain inside the checkout")
    return { directive: match[1]!, path, files: [] as string[] }
  })
  assert.ok(sources.length > 0, "The production stylesheet declares no source inventory")
  const child = Bun.spawn(["/usr/bin/git", "ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", ...sources.map(source => source.path)], { cwd: repo, env: { PATH: "/usr/bin:/bin", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" }, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  assert.equal(exitCode, 0, stderr)
  const files = [...new Set(stdout.split("\0").filter(Boolean))].sort()
  for (const path of files) {
    let info
    try { info = await lstat(join(repo, path)) }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") continue; throw error }
    if (!info.isFile()) continue
    const target = join(root, path)
    await mkdir(dirname(target), { recursive: true })
    await cp(join(repo, path), target)
    for (const source of sources) if (path.startsWith(source.path + "/")) source.files.push(path)
  }
  for (const source of sources) {
    assert.ok(source.files.length > 0, `The CSS source directory ${source.path} is empty`)
    assert.ok((await lstat(join(root, source.path))).isDirectory())
  }
  await writeFile(join(root, "css-source-inventory.json"), JSON.stringify({ stylesheet: "packages/kit/src/design-system.css", sources, boundary: "Copied existing tracked and nonignored checkout files only; no deleted machinery, ambient credentials or dependency installation." }, null, 2) + "\n")
}

export async function fingerprintHostSnapshot(root: string) {
  const files: Array<{ path: string; sha256: string }> = []
  const collect = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) await collect(path)
      else if (relative(root, path) !== "source-manifest.json") files.push({ path: relative(root, path), sha256: new Bun.CryptoHasher("sha256").update(await readFile(path)).digest("hex") })
    }
  }
  await collect(root)
  files.sort((a, b) => a.path.localeCompare(b.path))
  const digest = new Bun.CryptoHasher("sha256").update(JSON.stringify(files)).digest("hex")
  await writeFile(join(root, "source-manifest.json"), JSON.stringify({ root, digest, files, immutable: "Written once; later activations receive a new physical source root" }, null, 2) + "\n")
  return { root, digest, files: files.length }
}
