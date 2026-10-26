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

export const canOpenMachineFileLinks = (): boolean => installed !== undefined

export const MACHINE_FILE_UNOPENABLE = "This device opens no files; open the full text on the machine that holds it."

export type MachineFileLinkNotice = (words: string) => void

const refusalWords = (failure: unknown, path: string): string => {
  if (failure instanceof Error && failure.message !== "") return failure.message
  if (typeof failure === "object" && failure !== null && "message" in failure) {
    const message = (failure as { readonly message?: unknown }).message
    if (typeof message === "string" && message !== "") return message
  }
  return `Tend could not open ${path}`
}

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

export const fileLinkHostOf = (
  pin: { readonly machineId: string; readonly isThisMachine: boolean } | undefined,
): string | undefined =>
  pin === undefined || pin.isThisMachine ? undefined : pin.machineId
