import { expect, test } from "bun:test"
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { preparePatchedWry, WRY_PATCH, wrapMainFrameScript } from "./prepare-wry-android"

const repositoryRoot = resolve(import.meta.dir, "../..")
const withCache = async (work: (cacheRoot: string) => Promise<void>) => {
  const cacheRoot = await mkdtemp(join(tmpdir(), "tend-wry-source-"))
  try { await work(cacheRoot) } finally { await rm(cacheRoot, { recursive: true, force: true }) }
}

test("locked Wry preparation extracts the verified upstream archive, applies only reviewed changes, and is idempotent", async () => {
  await withCache(async cacheRoot => {
    const first = await preparePatchedWry({ repositoryRoot, cacheRoot })
    expect(first.receipt.archiveSha256).toBe(WRY_PATCH.archiveSha256)
    expect(first.receipt.files).toHaveLength(2)
    expect(await readFile(join(first.sourceDirectory, "LICENSE-MIT"), "utf8")).toContain("Permission is hereby granted")
    expect(await readFile(join(first.sourceDirectory, "src/android/main_pipe.rs"), "utf8")).toContain("init_script.for_main_frame_only")
    expect(await readFile(join(first.sourceDirectory, "src/inject_initialization_scripts.rs"), "utf8")).toContain("init_script.for_main_frame_only")
    const again = await preparePatchedWry({ repositoryRoot, cacheRoot })
    expect(again).toEqual(first)
  })
})

test("changed upstream archive fails before source publication", async () => {
  await withCache(async cacheRoot => {
    const archive = join(cacheRoot, "wrong.crate")
    await writeFile(archive, "not the pinned source")
    await expect(preparePatchedWry({ repositoryRoot, cacheRoot, archive })).rejects.toThrow("upstream archive")
  })
})

test("a changed reviewed patch is refused before extraction", async () => {
  await withCache(async project => {
    const patches = join(project, "tooling/build/patches")
    await mkdir(join(patches, "upstream"), { recursive: true })
    await copyFile(join(repositoryRoot, "tooling/build/patches/upstream/wry-0.55.1.crate"), join(patches, "upstream/wry-0.55.1.crate"))
    await writeFile(join(patches, "wry-0.55.1-android-main-frame.patch"), "unreviewed patch")
    await expect(preparePatchedWry({ repositoryRoot: project })).rejects.toThrow("reviewed patch")
  })
})

test.each(["src/android/main_pipe.rs", "src/lib.rs"])("repeat preparation refuses a tampered source without overwriting it: %s", async file => {
  await withCache(async cacheRoot => {
    const prepared = await preparePatchedWry({ repositoryRoot, cacheRoot })
    const path = join(prepared.sourceDirectory, file)
    await writeFile(path, "tampered source")
    await expect(preparePatchedWry({ repositoryRoot, cacheRoot })).rejects.toThrow("source")
    expect(await readFile(path, "utf8")).toBe("tampered source")
  })
})

test("repeat preparation rejects receipt tampering and unknown generated files inside source", async () => {
  await withCache(async cacheRoot => {
    const prepared = await preparePatchedWry({ repositoryRoot, cacheRoot })
    await writeFile(join(prepared.sourceDirectory, "unexpected-generated.kt"), "unexpected")
    await expect(preparePatchedWry({ repositoryRoot, cacheRoot })).rejects.toThrow("source")
  })
  await withCache(async cacheRoot => {
    const prepared = await preparePatchedWry({ repositoryRoot, cacheRoot })
    await writeFile(prepared.receiptPath, "{}")
    await expect(preparePatchedWry({ repositoryRoot, cacheRoot })).rejects.toThrow("receipt")
  })
})

test("build outputs outside source survive revalidation, while symlinked source is refused", async () => {
  await withCache(async cacheRoot => {
    const prepared = await preparePatchedWry({ repositoryRoot, cacheRoot })
    const generated = join(cacheRoot, "android-kotlin-output")
    await mkdir(generated)
    await writeFile(join(generated, "RustWebView.kt"), "generated Kotlin outside source")
    expect(await preparePatchedWry({ repositoryRoot, cacheRoot })).toEqual(prepared)
    const path = join(prepared.sourceDirectory, "src/lib.rs")
    await rm(path)
    await symlink(join(generated, "RustWebView.kt"), path)
    await expect(preparePatchedWry({ repositoryRoot, cacheRoot })).rejects.toThrow("symlink")
    expect(await readFile(join(generated, "RustWebView.kt"), "utf8")).toBe("generated Kotlin outside source")
  })
})

test("unflagged scripts stay byte-identical and flagged actual IIFE/property writes keep their top-frame program", () => {
  const script = ';(function () { "use strict"; Object.defineProperty(window, "nativeMarker", { value: 1 }); })()'
  expect(wrapMainFrameScript(script, false)).toBe(script)
  expect(wrapMainFrameScript(script, true)).toBe(`if (window === window.top) {\n${script}\n}`)
})
