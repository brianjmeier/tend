import { expect, test } from "bun:test"
import { chmod, copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const repositoryRoot = resolve(import.meta.dir, "../..")

test.each(["desktop", "apple"])("%s native CLI prepares pinned sources before Cargo/CLI and refuses preparation failure", async entry => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tend-native-source-hook-")))
  try {
    const native = join(root, "native/tend-shell"), apple = join(native, "gen/apple"), bin = join(root, "bin"), cli = join(root, "node_modules/@tauri-apps/cli")
    await Promise.all([mkdir(apple, { recursive: true }), mkdir(bin), mkdir(cli, { recursive: true })])
    await writeFile(join(root, "package.json"), '{"type":"module"}')
    await copyFile(join(repositoryRoot, "native/tend-shell/tauri"), join(native, "tauri"))
    // Exercise the real generated Apple entry, then its delegation to the
    // shared native CLI shim. Existing project patches still apply normally.
    if (entry === "apple") {
      await mkdir(join(apple, "Sources/tend-native"), { recursive: true })
      await writeFile(join(apple, "project.yml"), 'name: tend-native\noptions:\n  bundleIdPrefix: dev.michiadas\ntargets:\n  tend-native_iOS:\n    sources:\n      - path: Externals\n    info:\n      properties:\n        CFBundleVersion: 1\n')
      await writeFile(join(apple, "Sources/tend-native/main.swift"), 'import UIKit\nimport Tauri\nUIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(AppDelegate.self))\n')
      const generated = Bun.spawn([process.execPath, join(repositoryRoot, "tooling/build/mobile-project.ts"), "apple", apple], { stdout: "pipe", stderr: "pipe" })
      const [code, error] = await Promise.all([generated.exited, new Response(generated.stderr).text()])
      expect(error).toBe("")
      expect(code).toBe(0)
    }
    const log = join(root, "calls")
    await writeFile(join(bin, "bun"), '#!/bin/sh\nprintf "prepare:%s\\n" "$1" >> "$TEST_LOG"\nexit "$TEST_PREP_EXIT"\n')
    await chmod(join(bin, "bun"), 0o755)
    await writeFile(join(cli, "tauri.js"), 'import { appendFileSync } from "node:fs"; appendFileSync(process.env.TEST_LOG, `cli:${process.cwd()}:${process.argv.slice(2).join(",")}\\n`);')
    for (const fail of [false, true]) {
      await writeFile(log, "")
      const child = Bun.spawn(["node", entry === "apple" ? join(apple, "tauri") : join(native, "tauri"), "--version"], {
        cwd: root, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, TEST_LOG: log, TEST_PREP_EXIT: fail ? "17" : "0" }, stdout: "pipe", stderr: "pipe",
      })
      const [code, error] = await Promise.all([child.exited, new Response(child.stderr).text()])
      expect(error).toBe("")
      expect(code).toBe(fail ? 17 : 0)
      expect(await readFile(log, "utf8")).toBe(`prepare:${root}/tooling/build/prepare-wry-android.ts\n${fail ? "" : `cli:${native}:--version\n`}`)
    }
  } finally { await rm(root, { recursive: true, force: true }) }
})
