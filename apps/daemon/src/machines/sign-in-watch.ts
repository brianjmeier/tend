import { watch } from "node:fs"
import { join } from "node:path"

import type { Report } from "../runtime/report"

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

export const watchSignIn = (options: {
  readonly directory: string
  readonly watch: DirectoryWatch
  readonly onSignIn: () => void
  readonly report: Report
}): (() => void) => {
  const unheard = (error: unknown): void =>
    options.report(`[tend] sign-ins under ${options.directory} cannot be heard; Sign in, Retry and waking the computer still reconnect.`, error)
  let stop: () => void = () => {}
  try {
    stop = options.watch(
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
