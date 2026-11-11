import { lstatSync, watch } from "node:fs"
import { dirname, join } from "node:path"

import type { StopReason } from "../runtime/daemon-runtime"
import { reportFailure, type Report } from "../runtime/report"
import type { Timers } from "../runtime/timers"

export type DirectoryWatch = (
  directory: string,
  onEntry: (name: string | null) => void,
  onError: (error: unknown) => void,
) => () => void

export type EntryFingerprint = (path: string) => string | null

export const SIGN_IN_CHECK_INTERVAL_MS = 30_000

export const GOOGLE_CLOUD_SIGN_IN_ENTRIES: ReadonlySet<string> = new Set(["credentials.db", "active_config"])

export const googleCloudConfigDirectory = (
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): string => env.CLOUDSDK_CONFIG ?? join(home, ".config", "gcloud")

const isMissing = (error: unknown): boolean =>
  typeof error === "object" && error !== null && (error as { code?: unknown }).code === "ENOENT"

const watchOnceThere = (
  watchDirectory: DirectoryWatch,
  directory: string,
  onEntry: (name: string | null) => void,
  onError: (error: unknown) => void,
): ((reason: StopReason) => void) => {
  let watched: string | null = null
  let stopped = false
  let stopWatched: () => void = () => {}
  const armed = (candidate: string): (() => void) | null => {
    try {
      return watchDirectory(candidate, candidate === directory ? onEntry : heardAbove, onError)
    } catch (error) {
      if (!isMissing(error) || dirname(candidate) === candidate) throw error
      return null
    }
  }
  const deepestArmed = (candidate: string): { readonly at: string, readonly stop: () => void } | null => {
    if (candidate === watched) return null
    const stop = armed(candidate)
    return stop === null ? deepestArmed(dirname(candidate)) : { at: candidate, stop }
  }
  const watchDeepest = (): void => {
    const deeper = deepestArmed(directory)
    if (deeper === null) return
    const waited = watched !== null
    stopWatched()
    stopWatched = deeper.stop
    watched = deeper.at
    if (deeper.at !== directory) return watchDeepest()
    if (waited) onEntry(null)
  }
  const heardAbove = () => {
    if (stopped) return
    try {
      watchDeepest()
    } catch (error) {
      onError(error)
    }
  }
  watchDeepest()
  return (reason) => {
    stopped = true
    if (reason !== "shutdown") stopWatched()
  }
}

export const watchSignIn = (options: {
  readonly directory: string
  readonly entries: ReadonlySet<string>
  readonly watch: DirectoryWatch
  readonly timers: Timers
  readonly fingerprint: EntryFingerprint
  readonly onSignIn: () => void
  readonly report: Report
}): ((reason: StopReason) => void) => {
  const unheard = reportFailure(`[tend] sign-ins under ${options.directory} cannot be heard; Sign in, Retry and waking the computer still reconnect.`, options.report)
  const fingerprints = () => [...options.entries].map(entry => options.fingerprint(join(options.directory, entry)))
  let seen: readonly (string | null)[] = []
  let stopped = false
  let stopWatch: (reason: StopReason) => void = () => {}
  let nextCheck: unknown = null
  const stop = (reason: StopReason) => {
    stopped = true
    options.timers.clearTimeout(nextCheck)
    stopWatch(reason)
  }
  const fail = (error: unknown) => {
    stop("ordinary")
    unheard(error)
  }
  const heard = (name: string | null) => {
    const now = fingerprints()
    const changed = now.some((fingerprint, index) => fingerprint !== seen[index])
    seen = now
    if (name === null || (options.entries.has(name) && changed)) options.onSignIn()
  }
  const check = () => {
    try {
      const now = fingerprints()
      const changed = now.some((fingerprint, index) => fingerprint !== seen[index])
      seen = now
      if (changed) options.onSignIn()
    } catch (error) {
      fail(error)
    }
    if (!stopped) nextCheck = options.timers.setTimeout(check, SIGN_IN_CHECK_INTERVAL_MS)
  }
  try {
    seen = fingerprints()
    stopWatch = watchOnceThere(
      options.watch,
      options.directory,
      (name) => {
        if (stopped) return
        try {
          heard(name)
        } catch (error) {
          fail(error)
        }
      },
      fail,
    )
    nextCheck = options.timers.setTimeout(check, SIGN_IN_CHECK_INTERVAL_MS)
  } catch (error) {
    fail(error)
  }
  return stop
}

export const fileSystemFingerprint: EntryFingerprint = (path) => {
  const stats = lstatSync(path, { throwIfNoEntry: false })
  return stats === undefined ? null : `${stats.ino}:${stats.size}:${stats.mtimeMs}`
}

export const fileSystemDirectoryWatch: DirectoryWatch = (directory, onEntry, onError) => {
  const watcher = watch(directory, (_event, name) => onEntry(name === null ? null : String(name)))
  watcher.on("error", onError)
  return () => watcher.close()
}
