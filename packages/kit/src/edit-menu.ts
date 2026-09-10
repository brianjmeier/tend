/**
 * The system edit menu (DK-06, decided 2026-09-10 by Brian).
 *
 * On iPad the selection's affordance is **not a component of ours**.
 * Selecting code raises UIKit's own edit menu — Copy, Look Up — and our
 * verbs join it as items. Two menus over one selection is the failure this
 * exists to avoid, so wherever a host is installed the kit draws no bubble
 * of its own and offers these items instead. The desktop bubble (DK-03) is
 * untouched: nothing installs a host there, and it is what a browser, the
 * desktop app and every test get.
 *
 * The kit owns the CONTRACT and never the platform. A host is installed by
 * the shell that knows it is running inside the iOS one
 * (`apps/mobile/web/src/native-edit-menu.ts`), exactly as `installScreenMark`
 * is the shell's call and not a component's. That is also why a test can
 * install a fake and hold the editor to what it offers, with no bridge.
 *
 * **Nothing here is on the served `tend/kit` catalogue**, for the same
 * reason `installScreenMark` is not: `host` is one mutable module-level
 * slot, and a context view that could write it would suppress the selection
 * bubble in every editor in the app and quietly receive every selection's
 * verbs. A shell reaches this module by its path, as the renderer's own
 * bootstrap reaches `screen.ts`.
 *
 * `run` stays on this side of the bridge. What crosses it is an id and a
 * title; the host keeps the map and calls the verb when the native menu
 * says which one was chosen. Nothing a view writes is executable over there.
 */

import { useSyncExternalStore } from "react"

/** One verb of ours in the system's menu. `disabled` is drawn greyed rather
 *  than hidden, so the menu reads the same as the desktop bubble — where a
 *  deferred verb is present and refused, not absent. */
export type EditMenuItem = {
  readonly id: string
  readonly title: string
  readonly run: () => void
  readonly disabled?: boolean
}

/** What a shell hands the kit so a selection's verbs reach the system menu. */
export interface EditMenuHost {
  /** The verbs for the selection standing right now. Called again on every
   *  new selection; the host replaces what it holds rather than adding. */
  offer(items: readonly EditMenuItem[]): void
  /** No selection any more — the items go with it. */
  withdraw(): void
}

let host: EditMenuHost | null = null
const listeners = new Set<() => void>()

/** Install the host, or `null` to take it away. Returns the uninstall, so a
 *  test can put the bubble back without knowing what stood before. */
export const installEditMenu = (next: EditMenuHost | null): (() => void) => {
  const before = host
  host = next
  for (const listener of listeners) listener()
  return () => {
    if (host !== next) return
    host = before
    for (const listener of listeners) listener()
  }
}

/** The host, or null where the selection's affordance is ours to draw. */
export const editMenuHost = (): EditMenuHost | null => host

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The same read as a hook. A component that has one draws no bubble. */
export const useEditMenu = (): EditMenuHost | null => useSyncExternalStore(subscribe, editMenuHost, () => null)
