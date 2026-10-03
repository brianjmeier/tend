
import { afterEach, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import { editMenuHost, installEditMenu, type EditMenuItem } from "../../../../packages/kit/src/edit-menu"
import { EDIT_MENU_CHANNEL, EDIT_MENU_CHOSE, installNativeEditMenu, nativeEditMenu } from "./native-edit-menu"

afterEach(() => {
  Reflect.deleteProperty(globalThis, "webkit")
  Reflect.deleteProperty(globalThis, EDIT_MENU_CHOSE)
  installEditMenu(null)
})

const fakeShell = () => {
  const posted: unknown[] = []
  Reflect.set(globalThis, "webkit", { messageHandlers: { [EDIT_MENU_CHANNEL]: { postMessage: (message: unknown) => posted.push(message) } } })
  return posted
}

const items = (run: () => void): readonly EditMenuItem[] => [
  { id: "share", title: "Put these lines in the conversation", run },
  { id: "link", title: "Copy link", disabled: true, run: () => {} },
]

test("a page outside the iOS shell has no host, so the kit's own bubble is what stands", () => {
  expect(nativeEditMenu()).toBeUndefined()
  expect(installNativeEditMenu()).toBeUndefined()
  expect(editMenuHost()).toBeNull()
})

test("what crosses is an id and a title; the verb stays here and only its id comes back", () => {
  const posted = fakeShell()
  const uninstall = installNativeEditMenu()
  expect(uninstall).toBeDefined()
  const host = editMenuHost()
  expect(host).not.toBeNull()

  let ran = 0
  host!.offer(items(() => (ran += 1)))
  expect(posted).toEqual([
    {
      items: [
        { id: "share", title: "Put these lines in the conversation", disabled: false },
        { id: "link", title: "Copy link", disabled: true },
      ],
    },
  ])
  expect(JSON.stringify(posted)).not.toContain("run")

  const chose = Reflect.get(globalThis, EDIT_MENU_CHOSE) as (id: unknown) => void
  chose("share")
  expect(ran).toBe(1)
  chose("open-a-shell")
  chose(42)
  expect(ran).toBe(1)

  host!.withdraw()
  expect(posted.at(-1)).toEqual({ items: [] })
  chose("share")
  expect(ran).toBe(1)
  uninstall?.()
  expect(editMenuHost()).toBeNull()
})

test("the two names the Swift half answers to are spelled the same in both files", () => {
  const swift = readFileSync(join(import.meta.dir, "../../../../native/tend-shell/ios/TendEditMenu.swift"), "utf8")
  expect(swift).toContain(`static let channel = "${EDIT_MENU_CHANNEL}"`)
  expect(swift).toContain(`window.${EDIT_MENU_CHOSE}`)
})
