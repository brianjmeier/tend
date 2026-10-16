import { watch } from "node:fs"
import { basename, dirname, join } from "node:path"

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
  const armed = (): (() => void) | null => {
    try {
      return watchDirectory(directory, onEntry, onError)
    } catch (error) {
      if (!isMissing(error) || dirname(directory) === directory) throw error
      return null
    }
  }
  const direct = armed()
  if (direct !== null) return direct
  const name = basename(directory)
  let current: () => void = () => {}
  current = watchOnceThere(watchDirectory, dirname(directory), (entry) => {
    if (entry !== null && entry !== name) return
    let watching: (() => void) | null
    try {
      watching = armed()
    } catch (error) {
      onError(error)
      return
    }
    if (watching === null) return
    const parent = current
    current = watching
    parent()
    onEntry(null)
  }, onError)
  return () => current()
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
