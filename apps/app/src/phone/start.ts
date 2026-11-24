import type { Shell } from "../shell-bridge"
import { WINDOW_REACH, type GardenReach } from "../kit/offered"
import type { Links } from "./phone-app"

export const PHONE_SHELL = "phone"

export type Start = { readonly kind: "phone"; readonly links: Links } | { readonly kind: "window"; readonly shell: Shell } | { readonly kind: "browser" }

const linkOf = (opened: unknown): string | null => (typeof opened === "string" ? opened : null)

export const startOf = async (shell: Shell | null, shown: Links["shown"]): Promise<Start> => {
  if (shell === null) return { kind: "browser" }
  const kind = await shell.invoke("shell_kind", {}).then(
    (said) => said,
    () => null,
  )
  if (kind !== PHONE_SHELL) return { kind: "window", shell }
  const take = (): Promise<string | null> =>
    shell.invoke("opened_link", {}).then(
      (opened) => linkOf(opened),
      () => null,
    )
  return { kind: "phone", links: { take, shown } }
}

type ShownEvent = "focus" | "pageshow"

export const WINDOW_SHOWN: readonly ShownEvent[] = ["focus"]

export const PHONE_SHOWN: readonly ShownEvent[] = ["focus", "pageshow"]

export const shownIn =
  (page: Window, events: readonly ShownEvent[]): Links["shown"] =>
  (shown) => {
    const visible = (): void => {
      if (page.document.visibilityState === "visible") shown()
    }
    events.forEach((event) => page.addEventListener(event, shown))
    page.document.addEventListener("visibilitychange", visible)
    return () => {
      events.forEach((event) => page.removeEventListener(event, shown))
      page.document.removeEventListener("visibilitychange", visible)
    }
  }

export type Pages<P> = { readonly phone: (links: Links) => P; readonly window: (shell: Shell | null, reach: GardenReach) => P }

export const pageFor = <P>(start: Start, pages: Pages<P>): P => {
  if (start.kind === "phone") return pages.phone(start.links)
  return pages.window(start.kind === "window" ? start.shell : null, WINDOW_REACH)
}
