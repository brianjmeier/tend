/**
 * The page's half of the system edit menu (DK-06).
 *
 * On iPad the desk's selection verbs are items in UIKit's own edit menu,
 * not a bubble of ours (`packages/kit/src/edit-menu.ts` is the contract and
 * the reason). This is the shell's side of that: it knows it is running
 * inside the iOS shell, and the kit never does.
 *
 * The channel is the webview's own, not a Tauri command — the native half
 * is one Swift file compiled into the app (`native/tend-shell/ios/`), with
 * no plugin and no ACL surface, because nothing here needs the daemon or
 * the filesystem. What crosses is an id and a title; what comes back is an
 * id. The verb itself never leaves this side, so the native half can only
 * ever name something the page already offered.
 *
 * NOT VERIFIED ON A DEVICE. Accepted unverified by Brian, 2026-09-11. The
 * Swift half this talks to (`native/tend-shell/ios/TendEditMenu.swift`) has
 * never been compiled — it was written where no macOS or iOS SDK exists —
 * so this channel has never carried a real message. What is proven here is
 * the page's side in isolation: that the kit offers and withdraws the right
 * verbs, and that a selection the editor does not own offers nothing. That
 * the other end receives them is, so far, only a reading of the code.
 */

import { installEditMenu, type EditMenuHost, type EditMenuItem } from "../../../../packages/kit/src/edit-menu"

/** The message-handler name, and the callback the native half calls. Both
 *  are spelled once more in `TendEditMenu.swift`; a rename is a rename in
 *  two files, and the test below is what says so. */
export const EDIT_MENU_CHANNEL = "tendEditMenu"
export const EDIT_MENU_CHOSE = "__tendEditMenuChose"

type Poster = { postMessage: (message: unknown) => void }

const nativeChannel = (): Poster | undefined => {
  const handlers = (globalThis as { webkit?: { messageHandlers?: Record<string, Poster | undefined> } }).webkit?.messageHandlers
  const channel = handlers?.[EDIT_MENU_CHANNEL]
  return typeof channel?.postMessage === "function" ? channel : undefined
}

/** The host, where the iOS shell is carrying this page. Absent everywhere
 *  else — a browser, the desktop app, a test — and there the kit draws its
 *  own bubble, unchanged. */
export const nativeEditMenu = (): EditMenuHost | undefined => {
  const channel = nativeChannel()
  if (channel === undefined) return undefined
  /* The verbs stay here, keyed by the id that crosses. */
  let held = new Map<string, EditMenuItem>()
  Reflect.set(globalThis, EDIT_MENU_CHOSE, (id: unknown) => {
    if (typeof id !== "string") return
    held.get(id)?.run()
  })
  /* Withdrawing IS offering nothing — the native half reads an empty list
     as "this selection has no verbs of ours" — so there is one path. */
  const post = (items: readonly EditMenuItem[]): void => {
    held = new Map(items.map((item) => [item.id, item]))
    channel.postMessage({ items: items.map(({ id, title, disabled }) => ({ id, title, disabled: disabled === true })) })
  }
  return { offer: post, withdraw: () => post([]) }
}

/** Install it where there is one. Returns the uninstall, or undefined where
 *  there is no native menu to join. */
export const installNativeEditMenu = (): (() => void) | undefined => {
  const host = nativeEditMenu()
  if (host === undefined) return undefined
  const uninstall = installEditMenu(host)
  return () => {
    uninstall()
    /* The callback closes over the verbs, which close over the editor's
       whole draw. Nothing accumulates while it stands — `withdraw` empties
       the map — but a host that is gone should hold nothing at all. */
    Reflect.deleteProperty(globalThis, EDIT_MENU_CHOSE)
  }
}
