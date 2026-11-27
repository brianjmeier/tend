import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import { manualClock } from "../../../../packages/world/src/fake"
import { Banner } from "./banner"
import { Confirm } from "./confirm"
import { Icon } from "./icons"
import { Loader } from "./loader"
import { RefusalStrip } from "./refusal"
import { Suggestion } from "./suggestion"
import { TimersContext } from "./tip"

afterEach(cleanup)

describe("the kit pieces the conversation draws with", () => {
  test("each glyph the transcript and the composer press with draws", () => {
    const view = render(
      <>
        {(["paperclip", "send", "square", "inbox", "pin", "copy"] as const).map((name) => (
          <Icon key={name} name={name} size={13} />
        ))}
      </>,
    )
    expect(view.container.querySelectorAll("svg[aria-hidden=true]").length).toBe(6)
  })

  test("the quiet leaf is a 20px box in the wind, hidden from a reader", () => {
    const view = render(<Loader />)
    const leaf = view.container.querySelector<HTMLElement>("[data-loader]")!
    expect(leaf.getAttribute("aria-hidden")).toBe("true")
    expect(leaf.style.width).toBe("20px")
    expect(leaf.querySelector("[data-leaf-part=drift]")!.getAttribute("class")).toContain("motion-safe:animate-leaf-drift")
  })

  test("the strip under the board says a refusal in red and a plain notice faint", () => {
    const clock = manualClock(0)
    const view = render(
      <TimersContext.Provider value={clock}>
        <RefusalStrip notice={{ words: "Copied sql", tone: "info" }} press={null} onGone={() => {}} />
      </TimersContext.Provider>,
    )
    expect(view.container.querySelector("[data-tone]")!.className).toContain("text-faint")
    expect(view.container.querySelector("[data-toast-words]")!.textContent).toBe("Copied sql")
    view.rerender(
      <TimersContext.Provider value={clock}>
        <RefusalStrip notice={{ words: "The clipboard refused", tone: "error" }} press={null} onGone={() => {}} />
      </TimersContext.Provider>,
    )
    expect(view.container.querySelector("[data-tone]")!.className).toContain("text-red")
  })
})

describe("confirm", () => {
  test("the verb confirms, Cancel and the scrim do not", () => {
    let confirmed = 0
    let cancelled = 0
    const view = render(
      <Confirm icon="trash" title="Delete clover" verb="Delete forever" onConfirm={() => confirmed++} onCancel={() => cancelled++}>
        This cannot be undone.
      </Confirm>,
    )
    fireEvent.click(view.getByRole("button", { name: "Cancel" }))
    fireEvent.click(view.getByRole("alertdialog").parentElement as HTMLElement)
    fireEvent.click(view.getByRole("alertdialog"))
    expect(cancelled).toBe(2)
    expect(confirmed).toBe(0)
    fireEvent.click(view.getByRole("button", { name: "Delete forever" }))
    expect(confirmed).toBe(1)
  })

  test("a confirm lands on Cancel, keeps Tab between its two presses, and returns focus to the invoker", async () => {
    const invoker = document.body.appendChild(document.createElement("button"))
    invoker.focus()
    const view = render(
      <Confirm icon="trash" title="Delete clover" verb="Delete forever" onConfirm={() => {}} onCancel={() => {}}>
        This cannot be undone.
      </Confirm>,
    )
    const dialog = view.getByRole("alertdialog", { name: "Delete clover" })
    const cancel = view.getByRole("button", { name: "Cancel" })
    const verb = view.getByRole("button", { name: "Delete forever" })
    await waitFor(() => expect(document.activeElement).toBe(cancel))
    fireEvent.keyDown(verb, { key: "Tab" })
    expect(document.activeElement).toBe(cancel)
    fireEvent.keyDown(cancel, { key: "Tab", shiftKey: true })
    expect(document.activeElement).toBe(verb)
    expect(dialog.getAttribute("aria-modal")).toBe("true")
    view.unmount()
    expect(document.activeElement).toBe(invoker)
    invoker.remove()
  })

  test("Escape cancels", () => {
    let cancelled = 0
    const view = render(
      <Confirm icon="trash" title="Delete clover" verb="Delete forever" onConfirm={() => {}} onCancel={() => cancelled++}>
        This cannot be undone.
      </Confirm>,
    )
    fireEvent.keyDown(view.getByRole("alertdialog"), { key: "Escape" })
    expect(cancelled).toBe(1)
  })
})

describe("the trouble banner", () => {
  test("is an alert with its words and the press it is given, which carries a glyph", () => {
    let retried = 0
    const view = render(<Banner press={{ label: "Retry", icon: "retry", onPress: () => retried++ }}>Tend could not read the archive.</Banner>)
    expect(view.getByRole("alert").textContent).toBe("Tend could not read the archive.Retry")
    const retry = view.getByRole("button", { name: "Retry" })
    expect(retry.querySelector("svg")).not.toBeNull()
    fireEvent.click(retry)
    expect(retried).toBe(1)
  })

  test("a toast asked to keep still leaves at once and steps its time-left bar by the second instead of sliding it", () => {
    const clock = manualClock(0)
    let gone = 0
    const view = render(
      <TimersContext.Provider value={clock}>
        <Suggestion ms={3_000} dismissLabel="Dismiss" still={true} action={{ label: "Open", icon: "arrow_ur", onPress: () => {} }} onDismiss={() => (gone += 1)}>
          Fixer
        </Suggestion>
      </TimersContext.Provider>,
    )
    expect(view.getByRole("progressbar", { name: "Time left" }).style.animationTimingFunction).toBe("steps(3, end)")
    fireEvent.click(view.getByRole("button", { name: "Dismiss" }))
    expect([gone, view.getByRole("status").dataset.phase]).toEqual([1, "standing"])
  })
})
