import { expect, test } from "bun:test"
import { mkdir, realpath, rename, rm, writeFile } from "node:fs/promises"
import { basename, dirname, join } from "node:path"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { fileSystemDirectoryWatch, fileSystemFingerprint, GOOGLE_CLOUD_SIGN_IN_ENTRIES, googleCloudConfigDirectory, SIGN_IN_CHECK_INTERVAL_MS, watchSignIn, type DirectoryWatch } from "./sign-in-watch"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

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

const unchecked = () => ({ timers: testClock({ startsAt: 0 }).timers, fingerprint: () => null })

const fingerprints = (entries: Readonly<Record<string, string>>) => {
  const current = new Map(Object.entries(entries))
  return { fingerprint: (path: string) => current.get(path) ?? null, rewrite: (path: string, fingerprint: string) => { current.set(path, fingerprint) } }
}

const missing = (path: string) => Object.assign(new Error(`ENOENT: no such file or directory, watch '${path}'`), { code: "ENOENT" })

const fakeTree = (present: readonly string[]) => {
  const directories = new Set(present)
  const watchers = new Map<string, (name: string | null) => void>()
  const watch: DirectoryWatch = (directory, onEntry) => {
    if (!directories.has(directory)) throw missing(directory)
    watchers.set(directory, onEntry)
    return () => { watchers.delete(directory) }
  }
  return {
    watch,
    watching: () => [...watchers.keys()],
    create: (path: string) => {
      directories.add(path)
      watchers.get(dirname(path))?.(basename(path))
    },
    appear: (path: string) => { directories.add(path) },
    change: (directory: string, name: string) => watchers.get(directory)?.(name),
  }
}

test("a configuration folder that does not exist yet is waited for in its parent, then watched, and its arrival heard as a sign-in", () => {
  const tree = fakeTree(["/Users/brian/.config"])
  let signIns = 0
  const lines: unknown[][] = []
  const files = fingerprints({})
  const stop = watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, ...unchecked(), fingerprint: files.fingerprint, directory: "/Users/brian/.config/gcloud", watch: tree.watch, onSignIn: () => { signIns += 1 }, report: (...line) => { lines.push(line) } })
  expect(tree.watching()).toEqual(["/Users/brian/.config"])
  tree.create("/Users/brian/.config/zed")
  expect(tree.watching()).toEqual(["/Users/brian/.config"])
  expect(signIns).toBe(0)
  tree.create("/Users/brian/.config/gcloud")
  expect(tree.watching()).toEqual(["/Users/brian/.config/gcloud"])
  expect(signIns).toBe(1)
  files.rewrite("/Users/brian/.config/gcloud/credentials.db", "1:10:100")
  tree.change("/Users/brian/.config/gcloud", "credentials.db")
  expect(signIns).toBe(2)
  expect(lines).toEqual([])
  stop("ordinary")
  expect(tree.watching()).toEqual([])
})

test("each missing folder on the way is waited for in turn", () => {
  const tree = fakeTree(["/", "/Users", "/Users/brian"])
  let signIns = 0
  const stop = watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, ...unchecked(), directory: "/Users/brian/.config/gcloud", watch: tree.watch, onSignIn: () => { signIns += 1 }, report: () => {} })
  expect(tree.watching()).toEqual(["/Users/brian"])
  tree.create("/Users/brian/.config")
  expect(tree.watching()).toEqual(["/Users/brian/.config"])
  tree.create("/Users/brian/.config/gcloud")
  expect(tree.watching()).toEqual(["/Users/brian/.config/gcloud"])
  expect(signIns).toBe(1)
  stop("ordinary")
  expect(tree.watching()).toEqual([])
})

test("a folder whose arrival went unheard is found by the next change in the folder above", () => {
  const tree = fakeTree(["/Users/brian/.config"])
  let signIns = 0
  const stop = watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, ...unchecked(), directory: "/Users/brian/.config/gcloud", watch: tree.watch, onSignIn: () => { signIns += 1 }, report: () => {} })
  tree.appear("/Users/brian/.config/gcloud")
  expect(tree.watching()).toEqual(["/Users/brian/.config"])
  tree.change("/Users/brian/.config", "zed")
  expect(tree.watching()).toEqual(["/Users/brian/.config/gcloud"])
  expect(signIns).toBe(1)
  stop("ordinary")
})

test("a folder made while the folder above was being watched is found without waiting for a change", () => {
  const tree = fakeTree(["/Users/brian", "/Users/brian/.config"])
  const watch: DirectoryWatch = (directory, onEntry, onError) => {
    const stop = tree.watch(directory, onEntry, onError)
    if (directory === "/Users/brian/.config") tree.appear("/Users/brian/.config/gcloud")
    return stop
  }
  let signIns = 0
  const stop = watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, ...unchecked(), directory: "/Users/brian/.config/gcloud", watch, onSignIn: () => { signIns += 1 }, report: () => {} })
  expect(tree.watching()).toEqual(["/Users/brian/.config/gcloud"])
  expect(signIns).toBe(1)
  stop("ordinary")
  expect(tree.watching()).toEqual([])
})

test("a change heard above after the watch stopped watches nothing", () => {
  const tree = fakeTree(["/Users/brian/.config"])
  const heard: ((name: string | null) => void)[] = []
  const watch: DirectoryWatch = (directory, onEntry, onError) => {
    heard.push(onEntry)
    return tree.watch(directory, onEntry, onError)
  }
  const stop = watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, ...unchecked(), directory: "/Users/brian/.config/gcloud", watch, onSignIn: () => {}, report: () => {} })
  stop("ordinary")
  tree.appear("/Users/brian/.config/gcloud")
  heard[0]!("gcloud")
  expect(tree.watching()).toEqual([])
})

test("waiting for the folder stops with the watch", () => {
  const tree = fakeTree(["/Users/brian/.config"])
  const stop = watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, ...unchecked(), directory: "/Users/brian/.config/gcloud", watch: tree.watch, onSignIn: () => {}, report: () => {} })
  stop("ordinary")
  expect(tree.watching()).toEqual([])
})

test("credentials gcloud rewrote without an event being heard are reported by the next check", async () => {
  const clock = testClock({ startsAt: 0 })
  const files = fingerprints({ "/Users/brian/.config/gcloud/credentials.db": "1:10:100", "/Users/brian/.config/gcloud/active_config": "2:7:100" })
  let signIns = 0
  const stop = watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, timers: clock.timers, fingerprint: files.fingerprint, directory: "/Users/brian/.config/gcloud", watch: fakeWatch().watch, onSignIn: () => { signIns += 1 }, report: () => {} })
  files.rewrite("/Users/brian/.config/gcloud/credentials.db", "1:12:200")
  await clock.advance(SIGN_IN_CHECK_INTERVAL_MS - 1)
  expect(signIns).toBe(0)
  await clock.advance(1)
  expect(signIns).toBe(1)
  await clock.advance(SIGN_IN_CHECK_INTERVAL_MS)
  expect(signIns).toBe(1)
  stop("ordinary")
})

test("nothing is reported by the checks while gcloud's sign-in files stay the same", async () => {
  const clock = testClock({ startsAt: 0 })
  const files = fingerprints({ "/Users/brian/.config/gcloud/credentials.db": "1:10:100" })
  let signIns = 0
  const stop = watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, timers: clock.timers, fingerprint: files.fingerprint, directory: "/Users/brian/.config/gcloud", watch: fakeWatch().watch, onSignIn: () => { signIns += 1 }, report: () => {} })
  files.rewrite("/Users/brian/.config/gcloud/access_tokens.db", "3:1:300")
  await clock.advance(3 * SIGN_IN_CHECK_INTERVAL_MS)
  expect(signIns).toBe(0)
  stop("ordinary")
})

test("a rewrite the watch already heard is not reported again by the check", async () => {
  const clock = testClock({ startsAt: 0 })
  const fake = fakeWatch()
  const files = fingerprints({ "/Users/brian/.config/gcloud/credentials.db": "1:10:100" })
  let signIns = 0
  const stop = watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, timers: clock.timers, fingerprint: files.fingerprint, directory: "/Users/brian/.config/gcloud", watch: fake.watch, onSignIn: () => { signIns += 1 }, report: () => {} })
  files.rewrite("/Users/brian/.config/gcloud/credentials.db", "1:12:200")
  fake.change("credentials.db")
  await clock.advance(SIGN_IN_CHECK_INTERVAL_MS)
  expect(signIns).toBe(1)
  stop("ordinary")
})

test("a gcloud folder that arrives unheard is reported by the check once its credentials are written", async () => {
  const clock = testClock({ startsAt: 0 })
  const tree = fakeTree(["/Users/brian/.config"])
  const files = fingerprints({})
  let signIns = 0
  const stop = watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, timers: clock.timers, fingerprint: files.fingerprint, directory: "/Users/brian/.config/gcloud", watch: tree.watch, onSignIn: () => { signIns += 1 }, report: () => {} })
  tree.appear("/Users/brian/.config/gcloud")
  files.rewrite("/Users/brian/.config/gcloud/credentials.db", "1:10:100")
  await clock.advance(SIGN_IN_CHECK_INTERVAL_MS)
  expect(signIns).toBe(1)
  stop("ordinary")
})

test("a watch stopped because the daemon is exiting leaves its handle to the OS, ends its checks and hears nothing more", () => {
  const clock = testClock({ startsAt: 0 })
  const watch = fakeWatch()
  let signIns = 0
  const stop = watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, timers: clock.timers, fingerprint: () => null, directory: "/Users/brian/.config/gcloud", watch: watch.watch, onSignIn: () => { signIns += 1 }, report: () => {} })
  stop("shutdown")
  watch.change(null)
  expect(watch.stopped()).toBe(0)
  expect(clock.armed()).toBe(0)
  expect(signIns).toBe(0)
})

test("a watch stopped for any other reason closes its handle", () => {
  const watch = fakeWatch()
  const stop = watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, ...unchecked(), directory: "/Users/brian/.config/gcloud", watch: watch.watch, onSignIn: () => {}, report: () => {} })
  stop("ordinary")
  expect(watch.stopped()).toBe(1)
})

test("a folder still awaited when the daemon exits is left to the OS and arms nothing when it arrives", () => {
  const tree = fakeTree(["/Users/brian/.config"])
  const stop = watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, ...unchecked(), directory: "/Users/brian/.config/gcloud", watch: tree.watch, onSignIn: () => {}, report: () => {} })
  stop("shutdown")
  tree.create("/Users/brian/.config/gcloud")
  expect(tree.watching()).toEqual(["/Users/brian/.config"])
})

test("the checks stop with the watch", () => {
  const clock = testClock({ startsAt: 0 })
  const stop = watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, timers: clock.timers, fingerprint: () => null, directory: "/Users/brian/.config/gcloud", watch: fakeWatch().watch, onSignIn: () => {}, report: () => {} })
  expect(clock.armed()).toBe(1)
  stop("ordinary")
  expect(clock.armed()).toBe(0)
})

test("a sign-in file that cannot be read is reported once and the checks stop", async () => {
  const clock = testClock({ startsAt: 0 })
  const fake = fakeWatch()
  let readable = true
  const lines: unknown[][] = []
  watchSignIn({
    entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES,
    timers: clock.timers,
    fingerprint: () => { if (readable) return null; throw Object.assign(new Error("EACCES"), { code: "EACCES" }) },
    directory: "/Users/brian/.config/gcloud",
    watch: fake.watch,
    onSignIn: () => {},
    report: (...line) => { lines.push(line) },
  })
  readable = false
  await clock.advance(2 * SIGN_IN_CHECK_INTERVAL_MS)
  expect(lines.map(line => line[0])).toEqual(["[tend] sign-ins under /Users/brian/.config/gcloud cannot be heard; Sign in, Retry and waking the computer still reconnect."])
  expect(fake.stopped()).toBe(1)
  expect(clock.armed()).toBe(0)
})

test("the file-system fingerprint changes when a file is rewritten and is null while it is missing", async () => {
  const directory = await realpath(await temporary.create("tend-sign-in-fingerprint-"))
  try {
    const path = join(directory, "credentials.db")
    expect(fileSystemFingerprint(path)).toBeNull()
    await writeFile(path, "signed in")
    const first = fileSystemFingerprint(path)
    await writeFile(join(directory, "credentials.db.next"), "signed in again")
    await rename(join(directory, "credentials.db.next"), path)
    expect(first).not.toBeNull()
    expect(fileSystemFingerprint(path)).not.toBe(first)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("gcloud's configuration lives where CLOUDSDK_CONFIG says, else under the home's .config", () => {
  expect(googleCloudConfigDirectory({ CLOUDSDK_CONFIG: "/srv/gcloud" }, "/Users/brian")).toBe("/srv/gcloud")
  expect(googleCloudConfigDirectory({}, "/Users/brian")).toBe("/Users/brian/.config/gcloud")
})

test("a sign-in is heard when gcloud's stored credentials or active configuration change, never on a token refresh", () => {
  const fake = fakeWatch()
  const files = fingerprints({})
  let signIns = 0
  const stop = watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, ...unchecked(), fingerprint: files.fingerprint, directory: "/Users/brian/.config/gcloud", watch: fake.watch, onSignIn: () => { signIns += 1 }, report: () => {} })
  expect(fake.watched).toEqual(["/Users/brian/.config/gcloud"])
  fake.change("access_tokens.db")
  fake.change("logs")
  expect(signIns).toBe(0)
  files.rewrite("/Users/brian/.config/gcloud/credentials.db", "1:10:100")
  fake.change("credentials.db")
  files.rewrite("/Users/brian/.config/gcloud/active_config", "2:7:100")
  fake.change("active_config")
  fake.change(null)
  expect(signIns).toBe(3)
  stop("ordinary")
  expect(fake.stopped()).toBe(1)
})

test("an event naming a sign-in file whose fingerprint is unchanged is not a sign-in", () => {
  const fake = fakeWatch()
  const files = fingerprints({ "/Users/brian/.config/gcloud/credentials.db": "1:10:100" })
  let signIns = 0
  const stop = watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, ...unchecked(), fingerprint: files.fingerprint, directory: "/Users/brian/.config/gcloud", watch: fake.watch, onSignIn: () => { signIns += 1 }, report: () => {} })
  fake.change("credentials.db")
  fake.change("credentials.db")
  expect(signIns).toBe(0)
  files.rewrite("/Users/brian/.config/gcloud/credentials.db", "1:12:200")
  fake.change("credentials.db")
  expect(signIns).toBe(1)
  fake.change("credentials.db")
  expect(signIns).toBe(1)
  stop("ordinary")
})

test("a directory that cannot be watched is reported once and leaves the other re-arms working", () => {
  const lines: unknown[][] = []
  const stop = watchSignIn({
    entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES,
    ...unchecked(),
    directory: "/nowhere/gcloud",
    watch: () => { throw Object.assign(new Error("EACCES"), { code: "EACCES" }) },
    onSignIn: () => {},
    report: (...line) => { lines.push(line) },
  })
  stop("ordinary")
  expect(lines.map(line => line[0])).toEqual(["[tend] sign-ins under /nowhere/gcloud cannot be heard; Sign in, Retry and waking the computer still reconnect."])
})

test("a watch that fails later is reported and stopped", () => {
  const fake = fakeWatch()
  const lines: unknown[][] = []
  watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, ...unchecked(), directory: "/Users/brian/.config/gcloud", watch: fake.watch, onSignIn: () => {}, report: (...line) => { lines.push(line) } })
  fake.fail(new Error("watcher closed"))
  expect(lines.map(line => line[0])).toEqual(["[tend] sign-ins under /Users/brian/.config/gcloud cannot be heard; Sign in, Retry and waking the computer still reconnect."])
  expect(fake.stopped()).toBe(1)
})

test("a folder with nothing above it to watch is reported once", () => {
  const lines: unknown[][] = []
  watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, ...unchecked(), directory: "/nowhere/gcloud", watch: fakeTree([]).watch, onSignIn: () => {}, report: (...line) => { lines.push(line) } })
  expect(lines.map(line => line[0])).toEqual(["[tend] sign-ins under /nowhere/gcloud cannot be heard; Sign in, Retry and waking the computer still reconnect."])
})

const FILE_EVENT_PATIENCE_MS = 60_000

const probeUntil = async (heard: () => boolean, probe: (write: number) => Promise<void>) => {
  for (let write = 0; !heard(); write += 1) {
    await probe(write)
    await Bun.sleep(20)
  }
}

test("on the file system, a configuration folder made after the watch began is heard by the next change beside it, even when its own arrival is dropped", async () => {
  const parent = await realpath(await temporary.create("tend-sign-in-parent-"))
  const directory = join(parent, "gcloud")
  let signedIn = false
  const lines: unknown[][] = []
  const stop = watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, timers: testClock({ startsAt: 0 }).timers, fingerprint: fileSystemFingerprint, directory, watch: fileSystemDirectoryWatch, onSignIn: () => { signedIn = true }, report: (...line) => { lines.push(line) } })
  try {
    await mkdir(directory)
    await probeUntil(() => signedIn || lines.length > 0, write => writeFile(join(parent, "probe"), `probe ${write}`))
    expect(lines).toEqual([])
  } finally {
    stop("ordinary")
    await rm(parent, { recursive: true, force: true })
  }
}, FILE_EVENT_PATIENCE_MS)

test("the file-system watch names the entry gcloud rewrote", async () => {
  const directory = await realpath(await temporary.create("tend-sign-in-watch-"))
  const names: (string | null)[] = []
  const stop = fileSystemDirectoryWatch(directory, name => names.push(name), error => { throw error })
  try {
    await probeUntil(() => names.includes("credentials.db"), write => writeFile(join(directory, "credentials.db"), `signed in ${write}`))
    expect(names).toContain("credentials.db")
  } finally {
    stop()
    await rm(directory, { recursive: true, force: true })
  }
}, FILE_EVENT_PATIENCE_MS)

test("the file-system watch hears credentials that arrive by an atomic rename", async () => {
  const directory = await realpath(await temporary.create("tend-sign-in-rename-"))
  const names: (string | null)[] = []
  const stop = fileSystemDirectoryWatch(directory, name => names.push(name), error => { throw error })
  try {
    await probeUntil(() => names.includes("credentials.db"), async write => {
      await writeFile(join(directory, `credentials.db.${write}`), `signed in ${write}`)
      await rename(join(directory, `credentials.db.${write}`), join(directory, "credentials.db"))
    })
    expect(names).toContain("credentials.db")
  } finally {
    stop()
    await rm(directory, { recursive: true, force: true })
  }
}, FILE_EVENT_PATIENCE_MS)

test("on the file system, credentials rewritten while every watch event is dropped are heard by the next check", async () => {
  const directory = await realpath(await temporary.create("tend-sign-in-dropped-"))
  const clock = testClock({ startsAt: 0 })
  let signIns = 0
  const stop = watchSignIn({ entries: GOOGLE_CLOUD_SIGN_IN_ENTRIES, timers: clock.timers, fingerprint: fileSystemFingerprint, directory, watch: () => () => {}, onSignIn: () => { signIns += 1 }, report: () => {} })
  try {
    await writeFile(join(directory, "credentials.db"), "signed in")
    await clock.advance(SIGN_IN_CHECK_INTERVAL_MS - 1)
    expect(signIns).toBe(0)
    await clock.advance(1)
    expect(signIns).toBe(1)
    await clock.advance(SIGN_IN_CHECK_INTERVAL_MS)
    expect(signIns).toBe(1)
  } finally {
    stop("ordinary")
    await rm(directory, { recursive: true, force: true })
  }
})
