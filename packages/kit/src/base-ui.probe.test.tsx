/**
 * The Base UI probe: a menu opens from its trigger and leaves on Escape, a
 * tooltip stands open and a dialog states its role — all on the harness's
 * window — and the four floating primitives, minified for the browser, stay
 * under the ratchet so a later kit component can carry them.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "../../renderer/test-support/render"
import { mkdir, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

import { Dialog } from "@base-ui/react/dialog"
import { Menu } from "@base-ui/react/menu"
import { Tooltip } from "@base-ui/react/tooltip"

import { openMenu } from "../../renderer/test-support/test-dom"

afterEach(cleanup)

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

describe("base ui on the harness", () => {
  test("a menu opens from its trigger, states role menu, and Escape dismisses it", async () => {
    const view = render(
      <Menu.Root>
        <Menu.Trigger>Actions</Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner>
            <Menu.Popup>
              <Menu.Item>Rename</Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>,
    )
    await act(async () => {
      openMenu(view.getByRole("button", { name: "Actions" }))
      await frame()
    })
    const popup = document.body.querySelector('[role="menu"]')
    expect(popup).not.toBeNull()
    expect(popup?.textContent).toContain("Rename")
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document, { key: "Escape" })
      await frame()
    })
    expect(document.body.querySelector('[role="menu"]')).toBeNull()
  })

  test("a tooltip and a dialog open at once and state their roles", async () => {
    await act(async () => {
      render(
        <>
          <Tooltip.Root defaultOpen>
            <Tooltip.Trigger>Info</Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Positioner>
                <Tooltip.Popup>Helpful words</Tooltip.Popup>
              </Tooltip.Positioner>
            </Tooltip.Portal>
          </Tooltip.Root>
          <Dialog.Root defaultOpen>
            <Dialog.Portal>
              <Dialog.Popup>
                <Dialog.Title>Confirm</Dialog.Title>
              </Dialog.Popup>
            </Dialog.Portal>
          </Dialog.Root>
        </>,
      )
      await frame()
    })
    /* Base UI's tooltip is visual-only and carries no `role="tooltip"`
       (mui/base-ui#1427); the dialog states its role. */
    expect(document.body.querySelector("[data-base-ui-tooltip-trigger]")).not.toBeNull()
    expect(document.body.textContent).toContain("Helpful words")
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull()
  })

  test("the four floating primitives minify under the ratchet", async () => {
    const entry = join(import.meta.dir, "../../../.cache/base-ui-probe/bundle-entry.ts")
    await mkdir(dirname(entry), { recursive: true })
    await writeFile(
      entry,
      [
        'import { Menu } from "@base-ui/react/menu"',
        'import { Tooltip } from "@base-ui/react/tooltip"',
        'import { Dialog } from "@base-ui/react/dialog"',
        'import { Combobox } from "@base-ui/react/combobox"',
        "export { Menu, Tooltip, Dialog, Combobox }",
      ].join("\n"),
    )
    try {
      /* bun-types 1.3.5 omits the runtime's `write`; the widening keeps the
         bundle in memory instead of on disk. */
      const config: Bun.BuildConfig & { write: boolean } = {
        entrypoints: [entry],
        minify: true,
        target: "browser",
        write: false,
      }
      const build = await Bun.build(config)
      expect(build.success).toBe(true)
      const sizes = await Promise.all(build.outputs.map(async (output) => (await output.arrayBuffer()).byteLength))
      const bytes = sizes.reduce((total, size) => total + size, 0)
      console.log(`base-ui probe bundle: ${bytes} bytes across ${build.outputs.length} output(s)`)
      expect(bytes).toBeLessThan(400_000)
    } finally {
      await rm(dirname(entry), { recursive: true, force: true })
    }
  })
})
