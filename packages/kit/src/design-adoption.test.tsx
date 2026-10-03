import "../../renderer/test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../renderer/test-support/render"
import { IconButton, Press } from "./primitives"
import { PrRow, Row } from "./rows"
import { Link, TendViewProvider } from "./view"

afterEach(cleanup)

test("a disabled action exposes its persistent explanation", () => {
  const view = render(<><Press size="comfortable" disabled describedBy="why">Apply</Press><p id="why">No changes to apply.</p></>)
  expect(view.getByRole("button", { name: "Apply" }).getAttribute("aria-describedby")).toBe("why")
})

test("visible row actions do not retain an invisible rename target or open the row", () => {
  let opened = 0, beside = 0, menu = 0
  const view = render(<Row name="Example" state="working" word="working" age="1m" actionLayout="visible" onOpen={() => opened++} onOpenBeside={() => beside++} onMore={() => menu++} />)
  expect(view.queryByRole("button", { name: "Rename" })).toBeNull()
  fireEvent.click(view.getByRole("button", { name: "Open beside" }))
  fireEvent.click(view.getByRole("button", { name: "More" }))
  expect([opened, beside, menu]).toEqual([0, 1, 1])
})

test("a linked row number uses host navigation without opening the row", () => {
  let opened = 0
  const links: string[] = []
  const runtime = { openExternal: (href: string) => { links.push(href); return true } } as Parameters<typeof TendViewProvider>[0]["runtime"]
  const view = render(<TendViewProvider runtime={runtime}><PrRow number={101} numberContent={<Link href="https://example.com/pr/101" variant="ink" label="#101 on GitHub">#101</Link>} title="Example" age="1m" facts={[]} onOpen={() => opened++} /></TendViewProvider>)
  fireEvent.click(view.getAllByRole("link", { name: "#101 on GitHub" })[0]!)
  expect(links).toEqual(["https://example.com/pr/101"])
  expect(opened).toBe(0)
})

test("an icon action can describe why it is unavailable", () => {
  const view = render(<IconButton name="paperclip" label="Attach" disabled describedBy="attachment-reason" />)
  expect(view.getByRole("button", { name: "Attach" }).getAttribute("aria-describedby")).toBe("attachment-reason")
})
