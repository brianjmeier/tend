/** A file destination after chat Markdown has resolved its path and source
 *  position. `machine` is the session's durable identity; `sshHost` is its
 *  authored route, kept separately so aliases still apply SSH configuration. */
export interface MachineFileLinkTarget {
  readonly machine: string
  readonly sshHost?: string
  readonly path: string
  readonly line?: number
  readonly column?: number
}

export interface MachineFileLinkPort {
  readonly open: (target: MachineFileLinkTarget) => Promise<void>
}

let installed: MachineFileLinkPort | undefined

export const installMachineFileLinkPort = (
  port?: MachineFileLinkPort,
): void => {
  installed = port
}

/** Where a refusal prints: the surface's own toast (h8). */
export type MachineFileLinkNotice = (words: string) => void

/** A refusal's own words: the shell's command answers `{code, message}`,
 *  a browser port throws an Error; neither, and the path is the fact. */
const refusalWords = (failure: unknown, path: string): string => {
  if (failure instanceof Error && failure.message !== "") return failure.message
  if (typeof failure === "object" && failure !== null && "message" in failure) {
    const message = (failure as { readonly message?: unknown }).message
    if (typeof message === "string" && message !== "") return message
  }
  return `Tend could not open ${path}`
}

/** Hands a parsed file target to the native shell. A browser-only renderer
 *  has no local OS/editor to hand it to; `false` says so, and the caller
 *  keeps the click inert. A refusal reaches `notice` rather than only the
 *  console, so the shell's "no editor found" is on screen (ledger 297). */
export const openMachineFileLink = (
  target: MachineFileLinkTarget,
  notice?: MachineFileLinkNotice,
): boolean => {
  if (installed === undefined) return false
  installed.open(target).catch((failure: unknown) => {
    console.error(`[tend] the shell did not open "${target.path}":`, failure)
    notice?.(refusalWords(failure, target.path))
  })
  return true
}

/** Which machine a station's file links open on: the machine that HOLDS the
 *  station, not the one its definition declares. Mid-migration the holder
 *  has already moved while the declaration still names the old machine, and
 *  a station two machines claim declares nothing at all — routing by the
 *  declaration opened the wrong machine, or refused (ledger 298/299). */
export const fileLinkHostOf = (
  pin:
    | { readonly pinned?: string | null; readonly declared?: string | null }
    | undefined,
): string | undefined => {
  const host = pin?.pinned ?? pin?.declared
  return host === null || host === undefined || host === "" ? undefined : host
}
