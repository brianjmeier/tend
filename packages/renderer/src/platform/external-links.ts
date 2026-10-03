export interface ExternalLinkPort {
  readonly open: (href: string) => Promise<void>
}

let installed: ExternalLinkPort | undefined

export const installExternalLinkPort = (port?: ExternalLinkPort): void => {
  installed = port
}

export const openExternalHref = (href: string): boolean => {
  if (installed === undefined) return false
  const reportFailure = () => console.error("[tend] the shell did not open an external link.")
  try {
    void installed.open(href).catch(reportFailure)
  } catch {
    reportFailure()
  }
  return true
}
