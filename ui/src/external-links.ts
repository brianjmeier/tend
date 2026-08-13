import { invoke } from "@tauri-apps/api/core"

/**
 * The canvas's one door out.
 *
 * A link a context draws points at GitHub, at Linear, at whatever the work
 * is really happening on — but a webview swallows a new-window navigation,
 * so `target="_blank"` is a click that does nothing. The shell opens it
 * instead, through a single narrow command that will hand the operating
 * system a web address and nothing else (`native_open_external`).
 *
 * The port is installed here, once, by whoever boots the renderer — not
 * threaded through the region runtime. A link is the one thing an author may
 * reach for anywhere, including outside a region, and a door out of the app
 * is the shell's fact rather than any one region's. Without a shell — the
 * browser harness, a test — nothing is installed and the anchor is left to
 * behave the way an anchor behaves.
 */
export interface ExternalLinkPort {
  readonly open: (href: string) => Promise<void>
}

let installed: ExternalLinkPort | undefined

/** Installs the shell's opener, or clears it when called with nothing. */
export const installExternalLinkPort = (port?: ExternalLinkPort): void => {
  installed = port
}

/**
 * Hands the address to the shell, and answers whether it took the click.
 * `false` is the browser harness: nobody is listening, so the anchor's own
 * navigation is the right behaviour and must not be prevented.
 *
 * The shell's answer arrives after this function has already prevented the
 * anchor, so a refusal cannot be given back to the click — it is spoken to
 * the console instead of becoming an unhandled rejection, and the link
 * simply does nothing, which is also what a refused address deserves.
 */
export const openExternalHref = (href: string): boolean => {
  if (installed === undefined) return false
  installed.open(href).catch((failure: unknown) => {
    console.error(`[tend] the shell did not open "${href}":`, failure)
  })
  return true
}

export const createTauriExternalLinkPort = (): ExternalLinkPort => ({
  open: (href) => invoke<void>("native_open_external", { url: href }),
})
