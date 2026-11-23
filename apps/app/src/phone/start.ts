import type { Shell } from "../shell-bridge"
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

const SHOWN_EVENTS = ["focus", "pageshow"] as const

export const shownIn =
  (page: Window): Links["shown"] =>
  (shown) => {
    const visible = (): void => {
      if (page.document.visibilityState === "visible") shown()
    }
    SHOWN_EVENTS.forEach((event) => page.addEventListener(event, shown))
    page.document.addEventListener("visibilitychange", visible)
    return () => {
      SHOWN_EVENTS.forEach((event) => page.removeEventListener(event, shown))
      page.document.removeEventListener("visibilitychange", visible)
    }
  }
