import "../../renderer/test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../renderer/test-support/render"
import { Link, TendViewProvider } from "./view"

afterEach(cleanup)

type Runtime = Parameters<typeof TendViewProvider>[0]["runtime"]

const aRuntime = (opened: string[], takes = true): Runtime =>
  ({ openExternal: (href: string) => { opened.push(href); return takes } }) as Runtime

test("a link in a row opens through the region's door out and leaves the row's own press alone", () => {
  const opened: string[] = []
  let rowPresses = 0
  const view = render(
    <TendViewProvider runtime={aRuntime(opened)}>
      <div role="button" onClick={() => rowPresses++} onAuxClick={() => rowPresses++}>
        <Link href="https://linear.app/tend/issue/THE-4853" variant="ink" label="THE-4853 in Linear">THE-4853</Link>
      </div>
    </TendViewProvider>,
  )
  const link = view.getByRole("link", { name: "THE-4853 in Linear" })
  expect(link.getAttribute("href")).toBe("https://linear.app/tend/issue/THE-4853")
  expect(link.getAttribute("target")).toBe("_blank")
  expect(link.getAttribute("rel")).toBe("noreferrer")
  expect(fireEvent.click(link)).toBe(false)
  fireEvent(link, new window.MouseEvent("auxclick", { bubbles: true, button: 1 }))
  expect(opened).toEqual(["https://linear.app/tend/issue/THE-4853"])
  expect(rowPresses).toBe(0)
})

test("when the door out declines, the browser's own navigation stands", () => {
  const opened: string[] = []
  const view = render(
    <TendViewProvider runtime={aRuntime(opened, false)}>
      <Link href="https://github.com/tend/pull/40">#40</Link>
    </TendViewProvider>,
  )
  expect(fireEvent.click(view.getByRole("link", { name: "#40" }))).toBe(true)
  expect(opened).toEqual(["https://github.com/tend/pull/40"])
})

test("outside every region a link is still a link, and the caller's own opener takes the press", () => {
  const view = render(<Link href="https://tend.dev/docs" variant="accent">docs</Link>)
  expect(fireEvent.click(view.getByRole("link", { name: "docs" }))).toBe(true)

  const opened: string[] = []
  const settings = render(
    <Link href="https://tend.dev/docs" variant="accent" onOpen={(href) => { opened.push(href); return true }}>docs</Link>,
  )
  expect(fireEvent.click(settings.getAllByRole("link", { name: "docs" })[1]!)).toBe(false)
  expect(opened).toEqual(["https://tend.dev/docs"])
})

test("the caller's opener overrides the region's", () => {
  const region: string[] = []
  const own: string[] = []
  const view = render(
    <TendViewProvider runtime={aRuntime(region)}>
      <Link href="https://example.com/a" onOpen={(href) => { own.push(href); return true }}>a</Link>
    </TendViewProvider>,
  )
  fireEvent.click(view.getByRole("link", { name: "a" }))
  expect(own).toEqual(["https://example.com/a"])
  expect(region).toEqual([])
})

test("the opener sees the anchor's resolved address, scheme and host normalised", () => {
  const opened: string[] = []
  const view = render(<Link href="HTTPS://Tend.dev/Docs" onOpen={(href) => { opened.push(href); return true }}>docs</Link>)
  fireEvent.click(view.getByRole("link", { name: "docs" }))
  expect(opened).toEqual(["https://tend.dev/Docs"])
})

test("ink wears the surrounding colour and accent its own; only a link that leaves in prose wears the arrow out", () => {
  const view = render(
    <>
      <Link href="https://tend.dev/docs" variant="accent" leaves>docs</Link>
      <Link href="https://github.com/tend/pull/40" variant="ink">#40</Link>
    </>,
  )
  const docs = view.getByRole("link", { name: "docs" })
  const number = view.getByRole("link", { name: "#40" })
  expect(docs.className).toContain("text-accent-text")
  expect(docs.querySelector("svg")).not.toBeNull()
  expect(number.className).not.toContain("text-")
  expect(number.querySelector("svg")).toBeNull()
})
