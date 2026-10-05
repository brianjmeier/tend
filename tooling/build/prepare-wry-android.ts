/** Offline, reproducible preparation for the locked Android frame-flag repair.
 * Run before Cargo metadata/build/test: bun tooling/build/prepare-wry-android.ts.
 * Original crate licenses remain in the extracted source. Wry writes Kotlin
 * to WRY_ANDROID_KOTLIN_FILES_OUT_DIR and Cargo writes to target-dir; neither
 * is source, so repeat verification ignores no unknown source-tree output. */
import { createHash } from "node:crypto"
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises"
import { dirname, join, relative, resolve } from "node:path"
import { gunzipSync } from "node:zlib"

export const WRY_PATCH = {
  name: "wry", version: "0.55.1",
  archiveSha256: "186f9871daa55fd9c016578b810d149de58367113db7fb72b462d2323ce19514",
  patchSha256: "65d30424381d8c4e8d8f71bb8cbdc778bb559295521ce3787364948f2e4169e6",
  files: [
    { path: "src/android/main_pipe.rs", before: "65d757482028ba36fdcc8c8fe288e771988c7142549abd29e004b0bdebabd8ea", after: "e2c316b2e168eab6fdbd2e722ace02a83f172a3f21bc53e9be943810d1fbd3d7" },
    { path: "src/inject_initialization_scripts.rs", before: "eff563eee5ff7b1f57fbf84268f8bc4a5853391ab64ed200a9ad60ca537b2f4b", after: "3b1aa6849de91d68088c6fc83f070f5606a08eea753908c7a36a08094ebb6bdc" },
  ],
} as const

type SourceFile = { path: string; bytes: Buffer; mode: number }
export type WrySourceReceipt = {
  version: 1; name: "wry"; packageVersion: "0.55.1"; archiveSha256: string; patchSha256: string;
  upstreamTreeSha256: string; treeSha256: string; sourceFiles: number;
  files: readonly { path: string; before: string; after: string }[]
}
const sha = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex")
const refused = (detail: string): Error => new Error(`The pinned Wry ${detail} was refused. Run bun tooling/build/prepare-wry-android.ts before Cargo; a changed source needs review, not an automatic repair.`)
const text = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: true }).decode(bytes)
const field = (bytes: Buffer, start: number, length: number) => text(bytes.subarray(start, start + length)).split("\0")[0]!.trim()
const octal = (value: string) => { if (!/^[0-7]+$/.test(value)) throw refused("archive field"); return Number.parseInt(value, 8) }

const archiveFiles = (archive: Buffer): SourceFile[] => {
  const tar = gunzipSync(archive, { maxOutputLength: 8 * 1024 * 1024 })
  const files: SourceFile[] = [], seen = new Set<string>()
  for (let offset = 0; offset + 512 <= tar.length;) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every(byte => byte === 0)) break
    const expected = octal(field(header, 148, 8))
    const actual = [...header].reduce((sum, byte, index) => sum + (index >= 148 && index < 156 ? 32 : byte), 0)
    if (actual !== expected) throw refused("archive header")
    const prefix = field(header, 345, 155), name = field(header, 0, 100)
    const path = prefix ? `${prefix}/${name}` : name
    if (!path.startsWith(`wry-${WRY_PATCH.version}/`)) throw refused("archive path")
    const local = path.slice(`wry-${WRY_PATCH.version}/`.length)
    const kind = header[156]!, size = octal(field(header, 124, 12))
    const start = offset + 512, end = start + size
    if (end > tar.length || !Number.isSafeInteger(size) || size < 0 || size > 8 * 1024 * 1024) throw refused("archive size")
    offset = start + Math.ceil(size / 512) * 512
    if (kind === 53) continue
    if ((kind !== 48 && kind !== 0) || !local || local.includes("\\") || local.split("/").some(part => !part || part === "." || part === "..") || seen.has(local)) throw refused("archive entry")
    seen.add(local)
    files.push({ path: local, bytes: Buffer.from(tar.subarray(start, end)), mode: octal(field(header, 100, 8)) & 0o777 })
  }
  if (!files.length || !seen.has("LICENSE-MIT") || !seen.has("LICENSE-APACHE")) throw refused("archive licenses")
  return files
}

/** This conditional preserves the project's actual flagged IIFEs and window
 * property writes. It makes no general claim about top-level lexical scripts. */
export const wrapMainFrameScript = (script: string, flagged: boolean): string => flagged ? `if (window === window.top) {\n${script}\n}` : script

const applyPatch = (files: SourceFile[], patch: string): SourceFile[] => {
  const originals = new Map(files.map(file => [file.path, file]))
  const replacements = new Map<string, Buffer>()
  const lines = patch.split("\n")
  for (let index = 0; index < lines.length;) {
    if (lines[index] === "" && index === lines.length - 1) break
    const name = lines[index++]!.replace(/^--- a\//, "")
    if (lines[index++] !== `+++ b/${name}` || replacements.has(name)) throw refused("patch header")
    const spec = WRY_PATCH.files.find(file => file.path === name), original = originals.get(name)
    if (!spec || !original || sha(original.bytes) !== spec.before) throw refused("patch preimage")
    const input = text(original.bytes).split("\n"), output: string[] = []
    let cursor = 0
    while (index < lines.length && !lines[index]!.startsWith("--- a/") && lines[index] !== "") {
      const hunk = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/.exec(lines[index++]!)
      if (!hunk) throw refused("patch hunk")
      // A zero-line insertion follows its named old line; other hunks start
      // at that line. This is the standard zero-context unified diff offset.
      const start = Number(hunk[1]) - (hunk[2] === "0" ? 0 : 1)
      if (start < cursor || start >= input.length) throw refused("patch position")
      output.push(...input.slice(cursor, start)); cursor = start
      while (index < lines.length && !lines[index]!.startsWith("@@ ") && !lines[index]!.startsWith("--- a/") && lines[index] !== "") {
        const line = lines[index++]!, prefix = line[0], value = line.slice(1)
        if (prefix === " " || prefix === "-") { if (input[cursor++] !== value) throw refused("patch context") }
        if (prefix === " " || prefix === "+") output.push(value)
        if (![" ", "+", "-"].includes(prefix!)) throw refused("patch line")
      }
    }
    output.push(...input.slice(cursor))
    const bytes = Buffer.from(output.join("\n"))
    if (sha(bytes) !== spec.after) throw refused("patch postimage")
    replacements.set(name, bytes)
  }
  if (replacements.size !== WRY_PATCH.files.length) throw refused("patch files")
  return files.map(file => ({ ...file, bytes: replacements.get(file.path) ?? file.bytes }))
}

const treeSha = (files: readonly Pick<SourceFile, "path" | "bytes">[]): string => {
  const hash = createHash("sha256")
  for (const file of [...files].sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0)) hash.update(`${file.path}\0${file.bytes.length}\0`).update(file.bytes)
  return hash.digest("hex")
}
const readTree = async (root: string): Promise<SourceFile[]> => {
  const files: SourceFile[] = []
  const walk = async (at: string) => {
    const metadata = await lstat(at)
    if (metadata.isSymbolicLink() || !metadata.isDirectory()) throw refused("source directory")
    for (const entry of await readdir(at, { withFileTypes: true })) {
      const path = join(at, entry.name)
      if (entry.isSymbolicLink()) throw refused("source symlink")
      if (entry.isDirectory()) await walk(path)
      else if (entry.isFile()) files.push({ path: relative(root, path).replaceAll("\\", "/"), bytes: await readFile(path), mode: (await lstat(path)).mode & 0o777 })
      else throw refused("source entry")
    }
  }
  await walk(root)
  return files
}
const makeDirectory = async (path: string): Promise<void> => {
  try { const entry = await lstat(path); if (entry.isSymbolicLink() || !entry.isDirectory()) throw refused("cache directory") }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    await makeDirectory(dirname(path)); await mkdir(path, { mode: 0o700 })
  }
}

export const preparePatchedWry = async (options: { repositoryRoot: string; cacheRoot?: string; archive?: string }) => {
  const repositoryRoot = resolve(options.repositoryRoot)
  const cacheRoot = resolve(options.cacheRoot ?? join(repositoryRoot, ".cache/native-sources"))
  const sourceDirectory = join(cacheRoot, `wry-${WRY_PATCH.version}`), receiptPath = join(cacheRoot, `wry-${WRY_PATCH.version}.receipt.json`)
  const archive = await readFile(options.archive ?? join(repositoryRoot, `tooling/build/patches/upstream/wry-${WRY_PATCH.version}.crate`))
  if (archive.length > 1024 * 1024 || sha(archive) !== WRY_PATCH.archiveSha256) throw refused("upstream archive")
  const patch = await readFile(join(repositoryRoot, `tooling/build/patches/wry-${WRY_PATCH.version}-android-main-frame.patch`), "utf8")
  if (sha(patch) !== WRY_PATCH.patchSha256) throw refused("reviewed patch")
  const upstream = archiveFiles(archive), patched = applyPatch(upstream, patch)
  const receipt: WrySourceReceipt = { version: 1, name: "wry", packageVersion: WRY_PATCH.version, archiveSha256: WRY_PATCH.archiveSha256,
    patchSha256: WRY_PATCH.patchSha256, upstreamTreeSha256: treeSha(upstream), treeSha256: treeSha(patched), sourceFiles: patched.length, files: WRY_PATCH.files }
  const encoded = `${JSON.stringify(receipt, null, 2)}\n`
  try {
    await lstat(sourceDirectory)
    if (await readFile(receiptPath, "utf8").catch(() => "") !== encoded) throw refused("source receipt")
    const held = await readTree(sourceDirectory)
    if (held.length !== patched.length || treeSha(held) !== receipt.treeSha256) throw refused("source tree")
    return { sourceDirectory, receiptPath, receipt }
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error }
  await makeDirectory(cacheRoot)
  const stage = await mkdtemp(join(cacheRoot, ".wry-"))
  try {
    for (const file of patched) { const path = join(stage, file.path); await mkdir(dirname(path), { recursive: true, mode: 0o700 }); await writeFile(path, file.bytes, { mode: file.mode }) }
    if (treeSha(await readTree(stage)) !== receipt.treeSha256) throw refused("staged source tree")
    await rename(stage, sourceDirectory)
    await writeFile(receiptPath, encoded, { flag: "wx", mode: 0o600 })
  } finally { await rm(stage, { recursive: true, force: true }) }
  return { sourceDirectory, receiptPath, receipt }
}

if (import.meta.main) {
  const prepared = await preparePatchedWry({ repositoryRoot: resolve(import.meta.dir, "../..") })
  console.log(`Verified patched Wry ${WRY_PATCH.version}: ${prepared.sourceDirectory}`)
  console.log(`Source receipt: ${prepared.receiptPath} (${prepared.receipt.treeSha256})`)
}
