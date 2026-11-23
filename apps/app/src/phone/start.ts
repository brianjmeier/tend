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
