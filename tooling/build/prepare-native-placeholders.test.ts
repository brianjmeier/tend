import { expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { nativePlaceholders, preparePlaceholders } from "./prepare-native-placeholders"

const config = {
  build: { frontendDist: "../../apps/desktop/dist" },
  bundle: {
    externalBin: ["binaries/tend-daemon", "binaries/tend"],
    resources: {
      "binaries/tend-bun-linux-x64.gz": "tend-bun-linux-x64.gz",
      "binaries/tend-daemon-linux-x64.mjs": "tend-daemon-linux-x64.mjs",
      "binaries/tend-linux-x64.artifact.json": "tend-linux-x64.artifact.json",
    },
  },
}

test("the placeholder set is read from the config: every external binary for the triple, every resource source, the frontend's index", () => {
  const shell = "/checkout/tend/native/tend-shell"
  expect(nativePlaceholders(config, "x86_64-unknown-linux-gnu", shell)).toEqual([
    { path: `${shell}/binaries/tend-daemon-x86_64-unknown-linux-gnu`, kind: "executable" },
    { path: `${shell}/binaries/tend-x86_64-unknown-linux-gnu`, kind: "executable" },
    { path: `${shell}/binaries/tend-bun-linux-x64.gz`, kind: "empty" },
    { path: `${shell}/binaries/tend-daemon-linux-x64.mjs`, kind: "empty" },
    { path: `${shell}/binaries/tend-linux-x64.artifact.json`, kind: "json" },
    { path: "/checkout/tend/apps/desktop/dist/index.html", kind: "html" },
  ])
})

test("resources given as a list, a frontend served by URL, and a config with neither", () => {
  const shell = "/checkout/tend/native/tend-shell"
  expect(
    nativePlaceholders(
      { build: { frontendDist: "http://localhost:5173" }, bundle: { resources: ["extra/one.json"] } },
      "aarch64-apple-darwin",
      shell,
    ),
  ).toEqual([{ path: `${shell}/extra/one.json`, kind: "json" }])
  expect(nativePlaceholders({}, "aarch64-apple-darwin", shell)).toEqual([])
})

test("a triple that is not one, and a config whose lists are not lists, are refused", () => {
  const shell = "/checkout/tend/native/tend-shell"
  expect(() => nativePlaceholders(config, "../elsewhere", shell)).toThrow("is not a triple")
  expect(() => nativePlaceholders({ bundle: { externalBin: "binaries/tend" } }, "x86_64-unknown-linux-gnu", shell)).toThrow(
    "bundle.externalBin",
  )
  expect(() => nativePlaceholders({ bundle: { resources: 7 } }, "x86_64-unknown-linux-gnu", shell)).toThrow(
    "bundle.resources",
  )
})

test("the placeholders are written once, a real artifact is kept, and an empty file is filled", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-native-placeholders-"))
  try {
    const shell = resolve(root, "native/tend-shell")
    await mkdir(join(shell, "binaries"), { recursive: true })
    const real = join(shell, "binaries/tend-daemon-x86_64-unknown-linux-gnu")
    await writeFile(real, "a real daemon\n")
    const empty = join(shell, "binaries/tend-bun-linux-x64.gz")
    await writeFile(empty, "")

    const placeholders = nativePlaceholders(config, "x86_64-unknown-linux-gnu", shell)
    const first = await preparePlaceholders(placeholders)
    expect(first.kept).toEqual([real])
    expect(first.created).toEqual(placeholders.map((entry) => entry.path).filter((path) => path !== real))

    expect(await readFile(real, "utf8")).toBe("a real daemon\n")
    const cli = join(shell, "binaries/tend-x86_64-unknown-linux-gnu")
    expect(await readFile(cli, "utf8")).toBe("#!/bin/sh\nexit 0\n")
    expect((await stat(cli)).mode & 0o111).toBe(0o111)
    expect((await stat(empty)).size).toBe(0)
    expect((await stat(join(shell, "binaries/tend-daemon-linux-x64.mjs"))).size).toBe(0)
    expect(JSON.parse(await readFile(join(shell, "binaries/tend-linux-x64.artifact.json"), "utf8"))).toEqual({})
    expect(await readFile(resolve(root, "apps/desktop/dist/index.html"), "utf8")).toContain("<!doctype html>")

    const second = await preparePlaceholders(placeholders)
    expect(second.kept).toEqual([
      real,
      cli,
      join(shell, "binaries/tend-linux-x64.artifact.json"),
      resolve(root, "apps/desktop/dist/index.html"),
    ])
    expect(second.created).toEqual([empty, join(shell, "binaries/tend-daemon-linux-x64.mjs")])
    expect(await readFile(cli, "utf8")).toBe("#!/bin/sh\nexit 0\n")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a resource named as a directory is prepared as a directory, and an old empty file in its place becomes one", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-native-placeholder-directory-"))
  try {
    const shell = resolve(root, "native/tend-shell")
    const placeholders = nativePlaceholders({ bundle: { resources: { "binaries/tend-station-sources/": "tend-station-sources" } } }, "aarch64-apple-darwin", shell)
    expect(placeholders).toEqual([{ path: `${shell}/binaries/tend-station-sources`, kind: "directory" }])
    await mkdir(join(shell, "binaries"), { recursive: true })
    await writeFile(join(shell, "binaries/tend-station-sources"), "")
    expect((await preparePlaceholders(placeholders)).created).toEqual([`${shell}/binaries/tend-station-sources`])
    expect((await stat(join(shell, "binaries/tend-station-sources"))).isDirectory()).toBe(true)
    await writeFile(join(shell, "binaries/tend-station-sources/manifest.json"), "{}")
    expect((await preparePlaceholders(placeholders)).kept).toEqual([`${shell}/binaries/tend-station-sources`])
    expect(await readFile(join(shell, "binaries/tend-station-sources/manifest.json"), "utf8")).toBe("{}")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
