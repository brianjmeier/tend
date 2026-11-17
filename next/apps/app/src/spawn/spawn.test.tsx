import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, within } from "@testing-library/react"

import { RoleId } from "../../../../packages/protocol/src/index"
import type { Choice } from "../../../../packages/view/src/index"
import { openMenu } from "../../test-support/dom"
import { SpawnTendyDialog, type Spawned } from "./spawn"

afterEach(cleanup)

const roles = (...names: readonly string[]): readonly Choice<RoleId>[] => names.map((name) => ({ value: RoleId.spelled(name.toLowerCase()), label: name }))

type Start = { readonly role: RoleId; readonly name: string | null; readonly brief: string }

const dialogWith = (offered: readonly Choice<RoleId>[], answer: Spawned) => {
  const started: Start[] = []
  const cancelled: string[] = []
  const shown = (held: readonly Choice<RoleId>[]) => (
    <SpawnTendyDialog
      garden="Home"
      roles={held}
      onStart={async (role, name, brief) => {
        started.push({ role, name, brief })
        return answer
      }}
      onCancel={() => cancelled.push("cancel")}
    />
  )
  const view = render(shown(offered))
  return { view, started, cancelled, rerender: (held: readonly Choice<RoleId>[]) => view.rerender(shown(held)), dialog: () => view.getByRole("dialog", { name: "Spawn a Tendy in Home" }) }
}

const typed = (dialog: HTMLElement, words: string) => fireEvent.input(within(dialog).getByRole("textbox", { name: "What it is for" }), { target: { value: words } })

const nameBox = (dialog: HTMLElement): HTMLInputElement => within(dialog).getByRole("textbox", { name: "Name" }) as HTMLInputElement

describe("the Spawn a Tendy dialog", () => {
  test("asks for a role among those offered and what it is for, starts only once both are given, and every press carries a glyph", async () => {
    const { started, dialog, view } = dialogWith(roles("Builder", "Fixer"), { kind: "started" })
    expect(document.activeElement).toBe(within(dialog()).getByRole("textbox", { name: "What it is for" }))
    expect((within(dialog()).getByRole("button", { name: /^Spawn/ }) as HTMLButtonElement).disabled).toBe(true)
    expect(within(dialog()).getAllByRole("button").every((press) => press.querySelector("svg") !== null)).toBe(true)

    await act(async () => openMenu(within(dialog()).getByRole("button", { name: "Builder" })))
    expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Builder", "Fixer"])
    await act(async () => fireEvent.click(view.getByRole("menuitem", { name: "Fixer" })))
    typed(dialog(), "  Add the products test  ")
    await act(async () => fireEvent.click(within(dialog()).getByRole("button", { name: /^Spawn/ })))

    expect(started).toEqual([{ role: RoleId.spelled("fixer"), name: null, brief: "Add the products test" }])
  })

  test("a one-line Name field above what it is for says Tend picks a name when it is left empty, and sends the name typed, or null when it is left blank", async () => {
    const sent = async (name: string): Promise<string | null | undefined> => {
      const { started, dialog, view } = dialogWith(roles("Builder"), { kind: "started" })
      fireEvent.input(nameBox(dialog()), { target: { value: name } })
      typed(dialog(), "Tidy the README")
      await act(async () => fireEvent.click(within(dialog()).getByRole("button", { name: /^Spawn/ })))
      view.unmount()
      return started[0]?.name
    }
    const { dialog, view } = dialogWith(roles("Builder"), { kind: "started" })
    const fields = within(dialog()).getAllByRole("textbox").map((box) => [box.tagName, box.getAttribute("placeholder")])
    view.unmount()
    expect([fields, await sent("shelf keeper"), await sent("   ")]).toEqual([
      [
        ["INPUT", "Left empty, Tend picks a name"],
        ["TEXTAREA", "Add the missing test on the products endpoint"],
      ],
      "shelf keeper",
      null,
    ])
  })

  test("a refused name stays open, shows the refusal's words, and keeps the name typed", async () => {
    const why = "shelf keeper is taken by shelf keeper: type a name no other Tendy here goes by."
    const { dialog } = dialogWith(roles("Builder"), { kind: "refused", why })
    fireEvent.input(nameBox(dialog()), { target: { value: "shelf keeper" } })
    typed(dialog(), "Tidy the README")
    await act(async () => fireEvent.click(within(dialog()).getByRole("button", { name: /^Spawn/ })))
    expect([within(dialog()).getByText(why) !== null, nameBox(dialog()).value]).toEqual([true, "shelf keeper"])
  })

  test("⌘↵ starts it from the words", async () => {
    const { started, dialog } = dialogWith(roles("Builder"), { kind: "started" })
    typed(dialog(), "Tidy the README")
    await act(async () => fireEvent.keyDown(within(dialog()).getByRole("textbox", { name: "What it is for" }), { key: "Enter", metaKey: true }))
    expect(started).toEqual([{ role: RoleId.spelled("builder"), name: null, brief: "Tidy the README" }])
  })

  test("a refused start stays open, says why, keeps the words, and may be tried again", async () => {
    const { started, dialog } = dialogWith(roles("Builder"), { kind: "refused", why: "the daemon does not serve tendies.start" })
    typed(dialog(), "Tidy the README")
    await act(async () => fireEvent.click(within(dialog()).getByRole("button", { name: /^Spawn/ })))
    expect(within(dialog()).getByText("the daemon does not serve tendies.start")).toBeDefined()
    expect((within(dialog()).getByRole("textbox", { name: "What it is for" }) as HTMLTextAreaElement).value).toBe("Tidy the README")
    await act(async () => fireEvent.click(within(dialog()).getByRole("button", { name: /^Spawn/ })))
    expect(started).toHaveLength(2)
  })

  test("Cancel, Escape and a press outside it close it", () => {
    const { cancelled, dialog, view } = dialogWith(roles("Builder"), { kind: "started" })
    fireEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }))
    fireEvent.keyDown(dialog(), { key: "Escape" })
    fireEvent.click(view.container.firstElementChild!)
    expect(cancelled).toEqual(["cancel", "cancel", "cancel"])
  })

  test("with no role to give it says so and cannot start", () => {
    const { dialog } = dialogWith([], { kind: "started" })
    expect(within(dialog()).getByText("No role can be given to a new Tendy.")).toBeDefined()
    typed(dialog(), "Tidy the README")
    expect((within(dialog()).getByRole("button", { name: /^Spawn/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  test("falls back to the first role offered when the role it had leaves the offer", async () => {
    const { started, dialog, rerender } = dialogWith(roles("Reviewer", "Builder"), { kind: "started" })
    rerender(roles("Builder"))
    expect(within(dialog()).getByRole("button", { name: "Builder" })).toBeDefined()
    typed(dialog(), "Tidy the README")
    await act(async () => fireEvent.click(within(dialog()).getByRole("button", { name: /^Spawn/ })))
    expect(started.map((each) => each.role)).toEqual([RoleId.spelled("builder")])
  })
})
