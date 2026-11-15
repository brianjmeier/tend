import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import { manualClock } from "../../../../packages/world/src/fake"
import { Icon } from "./icons"
import { Loader } from "./loader"
import { RefusalStrip } from "./refusal"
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
        <RefusalStrip notice={{ words: "Copied sql", tone: "info" }} onGone={() => {}} />
      </TimersContext.Provider>,
    )
    expect(view.container.querySelector("[data-tone]")!.className).toContain("text-faint")
    expect(view.container.querySelector("[data-toast-words]")!.textContent).toBe("Copied sql")
    view.rerender(
      <TimersContext.Provider value={clock}>
        <RefusalStrip notice={{ words: "The clipboard refused", tone: "error" }} onGone={() => {}} />
      </TimersContext.Provider>,
    )
    expect(view.container.querySelector("[data-tone]")!.className).toContain("text-red")
  })
})
