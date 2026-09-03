import { invoke } from "@tauri-apps/api/core"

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

/** Hands a parsed file target to the native shell. A browser-only renderer
 *  has no local OS/editor to hand it to, so the anchor keeps its own action. */
export const openMachineFileLink = (target: MachineFileLinkTarget): boolean => {
  if (installed === undefined) return false
  installed.open(target).catch((failure: unknown) => {
    console.error(`[tend] the shell did not open "${target.path}":`, failure)
  })
  return true
}

export const createTauriMachineFileLinkPort = (): MachineFileLinkPort => ({
  open: (target) => invoke<void>("native_open_machine_file", { target }),
})
