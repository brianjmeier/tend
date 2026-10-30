import "../../renderer/test-support/test-dom"
import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render } from "../../renderer/test-support/render"
import { UsageLimitMark } from "./usage-limit"

afterEach(cleanup)

const now = Date.parse("2026-10-30T10:11:00Z")
const spent = { window: "five_hour", resetsAt: "2026-10-30T11:20:00Z", exhausted: true, detail: "Claude Code's five_hour limit is reached." }

describe("a spent usage limit says itself in visible words", () => {
  test("the chip names the account, the kind and when it frees; the line below names the provider's reason and the move", () => {
    const limit = { ...spent, kind: "individual spend limit", reason: "You've hit your individual spend limit", account: "work", meanwhile: { kind: "moved" as const, to: "Codex (personal)" } }
    const view = render(<UsageLimitMark usage={{ limit, now, zone: "UTC" }} />)
    expect(view.getByText("work · individual spend limit · frees at 11:20")).toBeDefined()
    expect(view.getByText("You've hit your individual spend limit · moved to Codex (personal)")).toBeDefined()
  })

  test("a limit heard without the provider's words reads its window as the kind, with no line below", () => {
    const view = render(<UsageLimitMark usage={{ limit: spent, now, zone: "UTC" }} />)
    expect(view.getByText("five-hour window · frees at 11:20")).toBeDefined()
    expect(view.container.querySelector("[data-usage-limit-reason]")).toBeNull()
  })

  test("a reset on another day names the day, on the viewer's clock", () => {
    const view = render(<UsageLimitMark usage={{ limit: { ...spent, window: "seven_day", resetsAt: "2026-11-02T02:00:00Z" }, now, zone: "America/New_York" }} />)
    expect(view.getByText("weekly limit · frees Nov 1 at 21:00")).toBeDefined()
  })
})
