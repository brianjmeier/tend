import { expect, test } from "bun:test"
import { mkdtemp, realpath, rename, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { fileSystemDirectoryWatch, googleCloudConfigDirectory, watchSignIn, type DirectoryWatch } from "./sign-in-watch"

const fakeWatch = () => {
  const watched: string[] = []
  let entry: (name: string | null) => void = () => {}
  let failure: (error: unknown) => void = () => {}
  let stopped = 0
  const watch: DirectoryWatch = (directory, onEntry, onError) => {
    watched.push(directory)
    entry = onEntry
    failure = onError
    return () => { stopped += 1 }
  }
  return { watch, watched, change: (name: string | null) => entry(name), fail: (error: unknown) => failure(error), stopped: () => stopped }
}

test("gcloud's configuration lives where CLOUDSDK_CONFIG says, else under the home's .config", () => {
  expect(googleCloudConfigDirectory({ CLOUDSDK_CONFIG: "/srv/gcloud" }, "/Users/brian")).toBe("/srv/gcloud")
  expect(googleCloudConfigDirectory({}, "/Users/brian")).toBe("/Users/brian/.config/gcloud")
})

test("a sign-in is heard when gcloud's stored credentials or active configuration change, never on a token refresh", () => {
  const fake = fakeWatch()
  let signIns = 0
  const stop = watchSignIn({ directory: "/Users/brian/.config/gcloud", watch: fake.watch, onSignIn: () => { signIns += 1 }, report: () => {} })
  expect(fake.watched).toEqual(["/Users/brian/.config/gcloud"])
  fake.change("access_tokens.db")
  fake.change("logs")
  expect(signIns).toBe(0)
  fake.change("credentials.db")
  fake.change("active_config")
  fake.change(null)
  expect(signIns).toBe(3)
  stop()
  expect(fake.stopped()).toBe(1)
})

test("a directory that cannot be watched is reported once and leaves the other re-arms working", () => {
  const lines: unknown[][] = []
  const stop = watchSignIn({
    directory: "/nowhere/gcloud",
    watch: () => { throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }) },
    onSignIn: () => {},
    report: (...line) => { lines.push(line) },
  })
  stop()
  expect(lines.map(line => line[0])).toEqual(["[tend] sign-ins under /nowhere/gcloud cannot be heard; Sign in, Retry and waking the computer still reconnect."])
})

test("a watch that fails later is reported and stopped", () => {
  const fake = fakeWatch()
  const lines: unknown[][] = []
  watchSignIn({ directory: "/Users/brian/.config/gcloud", watch: fake.watch, onSignIn: () => {}, report: (...line) => { lines.push(line) } })
  fake.fail(new Error("watcher closed"))
  expect(lines.map(line => line[0])).toEqual(["[tend] sign-ins under /Users/brian/.config/gcloud cannot be heard; Sign in, Retry and waking the computer still reconnect."])
  expect(fake.stopped()).toBe(1)
})

test("the file-system watch names the entry gcloud rewrote", async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "tend-sign-in-watch-")))
  const names: (string | null)[] = []
  const stop = fileSystemDirectoryWatch(directory, name => names.push(name), error => { throw error })
  try {
    for (let write = 0; !names.includes("credentials.db") && write < 100; write += 1) {
      await writeFile(join(directory, "credentials.db"), `signed in ${write}`)
      await Bun.sleep(20)
    }
    expect(names).toContain("credentials.db")
  } finally {
    stop()
    await rm(directory, { recursive: true, force: true })
  }
})

test("the file-system watch hears credentials that arrive by an atomic rename", async () => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "tend-sign-in-rename-")))
  const names: (string | null)[] = []
  const stop = fileSystemDirectoryWatch(directory, name => names.push(name), error => { throw error })
  try {
    for (let write = 0; !names.includes("credentials.db") && write < 100; write += 1) {
      await writeFile(join(directory, `credentials.db.${write}`), `signed in ${write}`)
      await rename(join(directory, `credentials.db.${write}`), join(directory, "credentials.db"))
      await Bun.sleep(20)
    }
    expect(names).toContain("credentials.db")
  } finally {
    stop()
    await rm(directory, { recursive: true, force: true })
  }
})
