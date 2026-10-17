import { watch } from "node:fs"
import { dirname, join } from "node:path"

import { reportFailure, type Report } from "../runtime/report"

export type DirectoryWatch = (
  directory: string,
  onEntry: (name: string | null) => void,
  onError: (error: unknown) => void,
) => () => void

const SIGN_IN_ENTRIES: ReadonlySet<string> = new Set(["credentials.db", "active_config"])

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
): (() => void) => {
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
  return () => {
    stopped = true
    stopWatched()
  }
}

export const watchSignIn = (options: {
  readonly directory: string
  readonly watch: DirectoryWatch
  readonly onSignIn: () => void
  readonly report: Report
}): (() => void) => {
  const unheard = reportFailure(`[tend] sign-ins under ${options.directory} cannot be heard; Sign in, Retry and waking the computer still reconnect.`, options.report)
  let stop: () => void = () => {}
  try {
    stop = watchOnceThere(
      options.watch,
      options.directory,
      (name) => { if (name === null || SIGN_IN_ENTRIES.has(name)) options.onSignIn() },
      (error) => { stop(); unheard(error) },
    )
  } catch (error) {
    unheard(error)
  }
  return () => stop()
}

export const fileSystemDirectoryWatch: DirectoryWatch = (directory, onEntry, onError) => {
  const watcher = watch(directory, (_event, name) => onEntry(name === null ? null : String(name)))
  watcher.on("error", onError)
  return () => watcher.close()
}
