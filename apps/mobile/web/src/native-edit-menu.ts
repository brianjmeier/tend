
import { installEditMenu, type EditMenuHost, type EditMenuItem } from "../../../../packages/kit/src/edit-menu"

export const EDIT_MENU_CHANNEL = "tendEditMenu"
export const EDIT_MENU_CHOSE = "__tendEditMenuChose"

type Poster = { postMessage: (message: unknown) => void }

const nativeChannel = (): Poster | undefined => {
  const handlers = (globalThis as { webkit?: { messageHandlers?: Record<string, Poster | undefined> } }).webkit?.messageHandlers
  const channel = handlers?.[EDIT_MENU_CHANNEL]
  return typeof channel?.postMessage === "function" ? channel : undefined
}

export const nativeEditMenu = (): EditMenuHost | undefined => {
  const channel = nativeChannel()
  if (channel === undefined) return undefined
  let held = new Map<string, EditMenuItem>()
  Reflect.set(globalThis, EDIT_MENU_CHOSE, (id: unknown) => {
    if (typeof id !== "string") return
    held.get(id)?.run()
  })
  const post = (items: readonly EditMenuItem[]): void => {
    held = new Map(items.map((item) => [item.id, item]))
    channel.postMessage({ items: items.map(({ id, title, disabled }) => ({ id, title, disabled: disabled === true })) })
  }
  return { offer: post, withdraw: () => post([]) }
}

export const installNativeEditMenu = (): (() => void) | undefined => {
  const host = nativeEditMenu()
  if (host === undefined) return undefined
  const uninstall = installEditMenu(host)
  return () => {
    uninstall()
    Reflect.deleteProperty(globalThis, EDIT_MENU_CHOSE)
  }
}
