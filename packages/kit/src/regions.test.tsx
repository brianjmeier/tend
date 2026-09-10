/**
 * Peer regions (DK-01): sizing by the divider, tucking past a floor, and
 * the four ways back. happy-dom does no layout, so the geometry is proved
 * on `resizeRow` — the drag's whole arithmetic — and the component is
 * held to what it does with the answer: which region yields, what lands on
 * the rail, and that a tucked region is still mounted.
 */

import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { useEffect, useState } from "react"
import { cleanup, fireEvent, render, within } from "@testing-library/react"

import {
  EMPTY_REGION_LAYOUT,
  RegionRow,
  evenLayout,
  resizeRow,
  restoreRegion,
  tuckRegion,
  type DeskRegion,
  type RegionLayout,
} from "./regions"

afterEach(cleanup)

const region = (key: string, name: string, min = 300): DeskRegion => ({
  key,
  name,
  icon: "file",
  min,
  node: <div data-inside={key}>{name} inside</div>,
})

const three = [region("chat", "Conversation"), region("file", "File"), { ...region("board", "Board"), keyLabel: "⌘B" }]

describe("the drag's arithmetic", () => {
  const mins = [300, 300, 300]

  test("the neighbour gives first: what one takes, the one beside it hands over", () => {
    const sized = resizeRow([500, 500, 500], mins, 0, 120)
    expect(sized.widths).toEqual([620, 380, 500])
    expect(sized.yielding).toBeNull()
  })

  test("when the neighbour reaches its floor the region BEYOND it gives — a drag does not shove its neighbour off the rail while the row still has room", () => {
    const sized = resizeRow([500, 500, 500], mins, 0, 400)
    /* The neighbour gives 200 and stops at 300; the third gives the other 200. */
    expect(sized.widths).toEqual([900, 300, 300])
    expect(sized.yielding).toBeNull()
  })

  test("only when everything on that side is at its floor does the neighbour yield — that is what a release tucks", () => {
    const sized = resizeRow([500, 500, 500], mins, 0, 460)
    expect(sized.widths).toEqual([900, 300, 300])
    expect(sized.yielding).toBe(1)
  })

  test("the other direction gives from the other side, nearest first", () => {
    /* The divider between 1 and 2, dragged left: 2 grows, 1 gives until its
       floor, then 0 gives the rest. */
    const sized = resizeRow([500, 500, 500], mins, 1, -300)
    expect(sized.widths).toEqual([400, 300, 800])
    expect(sized.yielding).toBeNull()
  })

  test("a row already at its floors yields at once, and moves nothing", () => {
    const sized = resizeRow([300, 300, 300], mins, 0, 80)
    expect(sized.widths).toEqual([300, 300, 300])
    expect(sized.yielding).toBe(1)
  })
})

describe("the layout's own words", () => {
  test("evening out gives every OPEN region the same share and leaves the rail alone", () => {
    const layout: RegionLayout = { sizes: { chat: 3, file: 1 }, tucked: ["board"] }
    expect(evenLayout(layout, ["chat", "file", "board"])).toEqual({ sizes: { chat: 1, file: 1 }, tucked: ["board"] })
  })

  test("a region comes back at the average share of the row, so it arrives visible", () => {
    const layout: RegionLayout = { sizes: { chat: 3, file: 1 }, tucked: ["board"] }
    const back = restoreRegion(layout, "board", ["chat", "file", "board"])
    expect(back.tucked).toEqual([])
    expect(back.sizes.board).toBe(2)
  })

  test("tucking twice is once, and restoring what is not tucked changes nothing", () => {
    const once = tuckRegion(EMPTY_REGION_LAYOUT, "board")
    expect(tuckRegion(once, "board")).toBe(once)
    expect(restoreRegion(once, "chat", ["chat", "board"])).toBe(once)
  })
})

describe("the row", () => {
  test("regions stand in the order given, each with a divider between and none after the last", () => {
    const view = render(<RegionRow regions={three} />)
    const row = view.container.querySelector("[data-region-row]") as HTMLElement
    expect([...row.querySelectorAll("[data-region]")].map((element) => element.getAttribute("data-region"))).toEqual(["chat", "file", "board"])
    expect(row.querySelectorAll("[data-region-divider]")).toHaveLength(2)
    expect(within(row).getByLabelText("Conversation")).toBeDefined()
  })

  test("tucking and restoring never remounts the region: the same element, the same node identity, so a draft and a scroll position survive", () => {
    let mounts = 0
    const Counting = () => {
      useEffect(() => {
        mounts += 1
      }, [])
      return <input data-draft="" defaultValue="" />
    }
    const counted: DeskRegion[] = [{ ...region("chat", "Conversation"), node: <Counting /> }, region("file", "File")]
    /* A host that tucks and restores the way the desk does — through the
       layout, which is what a drag's release and a stub's press produce. */
    const Host = () => {
      const [layout, setLayout] = useState<RegionLayout>(EMPTY_REGION_LAYOUT)
      return (
        <>
          <button type="button" onClick={() => setLayout((held) => tuckRegion(held, "chat"))}>
            tuck
          </button>
          <button type="button" onClick={() => setLayout((held) => restoreRegion(held, "chat", ["chat", "file"]))}>
            back
          </button>
          <RegionRow regions={counted} layout={layout} onLayout={setLayout} />
        </>
      )
    }
    const view = render(<Host />)
    const draft = view.container.querySelector("[data-draft]") as HTMLInputElement
    draft.value = "half a sentence"
    expect(mounts).toBe(1)

    fireEvent.click(view.getByRole("button", { name: "tuck" }))
    expect(view.container.querySelector("[data-region-held='chat']")).not.toBeNull()
    fireEvent.click(view.getByRole("button", { name: "back" }))
    expect(view.container.querySelector("[data-region='chat']")).not.toBeNull()

    /* The same element throughout: one mount, and the half-typed sentence
       is still in it. */
    expect(mounts).toBe(1)
    expect(view.container.querySelector("[data-draft]")).toBe(draft)
    expect(draft.value).toBe("half a sentence")
  })

  test("a tucked region is a stub on the rail keeping its name, its key and its live state — and is still mounted, so nothing it holds restarts", () => {
    const view = render(<RegionRow regions={three} layout={{ sizes: {}, tucked: ["board"] }} onLayout={() => {}} />)
    expect(view.container.querySelector("[data-region='board']")).toBeNull()
    const stub = view.container.querySelector("[data-region-stub='board']") as HTMLElement
    expect(stub.getAttribute("aria-label")).toBe("Bring Board back")
    expect(within(stub).getByText("Board")).toBeDefined()
    expect(within(stub).getByText("⌘B")).toBeDefined()
    /* The node itself did not leave the tree. */
    expect(view.container.querySelector("[data-region-held='board'] [data-inside='board']")).not.toBeNull()
  })

  test("the stub brings it back, and a divider's double-click evens the row out", () => {
    const seen: RegionLayout[] = []
    const start: RegionLayout = { sizes: { chat: 3, file: 1 }, tucked: ["board"] }
    const view = render(<RegionRow regions={three} layout={start} onLayout={(next) => seen.push(next)} />)
    fireEvent.click(view.container.querySelector("[data-region-stub='board']") as HTMLElement)
    expect(seen.at(-1)?.tucked).toEqual([])

    fireEvent.doubleClick(view.container.querySelector("[data-region-divider='chat']") as HTMLElement)
    expect(seen.at(-1)).toEqual({ sizes: { chat: 1, file: 1 }, tucked: ["board"] })
  })

  test("a region carries a stub dot, so a tucked conversation can say it has activity", () => {
    const view = render(
      <RegionRow regions={[{ ...three[0]!, dot: "unread" }, three[1]!]} layout={{ sizes: {}, tucked: ["chat"] }} onLayout={() => {}} />,
    )
    const stub = view.container.querySelector("[data-region-stub='chat']") as HTMLElement
    expect(stub.querySelector("[data-state]")).not.toBeNull()
  })

  test("the row is uncontrolled when it is lent no layout: it holds its own tuck", () => {
    const view = render(<RegionRow regions={three} />)
    expect(view.container.querySelectorAll("[data-region]")).toHaveLength(3)
    /* Nothing is tucked to begin with, and the rail is absent rather than empty. */
    expect(view.container.querySelector("[data-region-rail]")).toBeNull()
  })
})
