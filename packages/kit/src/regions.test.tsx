/**
 * Peer regions (DK-01): sizing by the divider, tucking past a floor, and
 * the four ways back. happy-dom does no layout, so the geometry is proved
 * on `resizeRow` — the drag's whole arithmetic — and the component is
 * held to what it does with the answer: which region yields, what lands on
 * the rail, and that a tucked region is still mounted.
 */

import "../../renderer/test-support/test-dom"

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { useEffect, useState } from "react"
import { act, cleanup, fireEvent, render, within } from "../../renderer/test-support/render"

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

/* The row measures its own box to decide which way it runs (DK-11), and
   happy-dom lays nothing out — so the box is the one thing these tests have
   to supply. This stands in for the browser's observer: it keeps the
   callback the row registered, and `boxIs(w, h)` is the resize the browser
   would have reported. A real `ResizeObserver` here would be worse than
   none: it would register and then never fire, and every test would read as
   passing for the wrong reason. */
let report: ((width: number, height: number) => void) | null = null
class TestResizeObserver {
  constructor(private readonly announce: ResizeObserverCallback) {}
  observe() {
    report = (width, height) => {
      act(() => {
        this.announce([{ contentRect: { width, height } } as ResizeObserverEntry], this as unknown as ResizeObserver)
      })
    }
  }
  unobserve() {}
  disconnect() {
    report = null
  }
}
beforeEach(() => {
  report = null
  ;(globalThis as Record<string, unknown>).ResizeObserver = TestResizeObserver
})

/** The box the row is standing in. */
const boxIs = (width: number, height: number): void => {
  if (report === null) throw new Error("the row registered no ResizeObserver")
  report(width, height)
}

/** What the row decided to be. */
const axisOf = (view: { container: HTMLElement }): string | null =>
  view.container.querySelector("[data-region-row]")?.getAttribute("data-region-row") ?? null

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

  test("a stub dragged off the rail is the same restore, and it lands the moment the finger has clearly moved — not on the release", () => {
    const seen: RegionLayout[] = []
    const start: RegionLayout = { sizes: { chat: 3, file: 1 }, tucked: ["board"] }
    const view = render(<RegionRow regions={three} layout={start} onLayout={(next) => seen.push(next)} />)
    boxIs(1200, 800)
    const stub = view.container.querySelector("[data-region-stub='board']") as HTMLElement
    /* The rail stands at the row's right edge, so the pull is leftward:
       across, the axis the row runs. Inside the slop it is still a press. */
    fireEvent.pointerDown(stub, { button: 0, pointerId: 7, clientX: 1180, clientY: 300 })
    fireEvent.pointerMove(window, { pointerId: 7, clientX: 1176, clientY: 300 })
    expect(seen).toEqual([])
    /* Another finger moving is not this gesture. */
    fireEvent.pointerMove(window, { pointerId: 8, clientX: 900, clientY: 300 })
    expect(seen).toEqual([])
    /* Past the slop the region is back in the row — before any release. */
    fireEvent.pointerMove(window, { pointerId: 7, clientX: 1150, clientY: 300 })
    expect(seen).toHaveLength(1)
    expect(seen[0]).toEqual(restoreRegion(start, "board", ["chat", "file", "board"]))
    expect(seen[0]?.tucked).toEqual([])
    /* Once out, the rest of the gesture is nothing: no second restore on
       the release. */
    fireEvent.pointerMove(window, { pointerId: 7, clientX: 1000, clientY: 300 })
    fireEvent.pointerUp(window, { pointerId: 7, clientX: 1000, clientY: 300 })
    expect(seen).toHaveLength(1)
  })

  test("a stub pulled along the OTHER axis stays on the rail: beside a row, up and down is not out", () => {
    const seen: RegionLayout[] = []
    const view = render(<RegionRow regions={three} layout={{ sizes: {}, tucked: ["board"] }} onLayout={(next) => seen.push(next)} />)
    boxIs(1200, 800)
    const stub = view.container.querySelector("[data-region-stub='board']") as HTMLElement
    fireEvent.pointerDown(stub, { button: 0, pointerId: 9, clientX: 1180, clientY: 300 })
    fireEvent.pointerMove(window, { pointerId: 9, clientX: 1180, clientY: 600 })
    fireEvent.pointerUp(window, { pointerId: 9, clientX: 1180, clientY: 600 })
    expect(seen).toEqual([])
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

/* DK-06: the iPad's portrait desk is the same peers standing one above
   another — 834px is one code line wide, so a side-by-side squeeze buys
   nothing. It is the row turned on its side, not the phone's `stacked`,
   which scrolls and cannot be sized. */
describe("the column", () => {
  const tall = [region("file", "File"), region("chat", "Conversation")].map((one) => ({ ...one, minBlock: 200 }))

  /* happy-dom lays nothing out, so a drag is given the heights it would
     have measured. */
  const heights = (view: { container: HTMLElement }, each: number) => {
    let top = 0
    for (const section of view.container.querySelectorAll<HTMLElement>("[data-region]")) {
      const box = { top, bottom: top + each, height: each, left: 0, right: 800, width: 800, x: 0, y: top }
      section.getBoundingClientRect = () => ({ ...box, toJSON: () => box }) as DOMRect
      top += each
    }
  }

  test("the peers stand one above another, their dividers turned on their side", () => {
    const view = render(<RegionRow regions={tall} />)
    /* 500 cannot hold two 300px floors across; 800 holds two 200px floors
       down. So: down — and the screen was never asked. */
    boxIs(500, 800)
    const row = view.container.querySelector("[data-region-row]") as HTMLElement
    expect(row.getAttribute("data-region-row")).toBe("down")
    expect(row.className).toContain("flex-col")
    const divider = row.querySelector("[data-region-divider]") as HTMLElement
    expect(divider.getAttribute("aria-orientation")).toBe("horizontal")
    expect(divider.className).toContain("cursor-row-resize")
  })

  test("the rail is at the foot, and its stubs read upright", () => {
    const view = render(<RegionRow regions={[...tall, region("board", "Board")]} layout={{ sizes: {}, tucked: ["board"] }} onLayout={() => {}} />)
    boxIs(500, 800)
    const rail = view.container.querySelector("[data-region-rail]") as HTMLElement
    expect(rail.className).toContain("border-t")
    expect(rail.className).toContain("flex-row")
    const stub = view.container.querySelector("[data-region-stub='board']") as HTMLElement
    expect(stub.innerHTML).not.toContain("writing-mode:vertical-rl")
    /* Still the same element, still mounted on the rail. */
    expect(view.container.querySelector("[data-region-held='board'] [data-inside='board']")).not.toBeNull()
  })

  test("the divider moves with the finger DOWN the column, and past a floor the region below yields and lands on the rail", () => {
    const seen: RegionLayout[] = []
    const view = render(<RegionRow regions={tall} layout={EMPTY_REGION_LAYOUT} onLayout={(next) => seen.push(next)} />)
    boxIs(500, 800)
    heights(view, 400)
    const divider = view.container.querySelector("[data-region-divider='file']") as HTMLElement
    fireEvent.pointerDown(divider, { button: 0, pointerId: 4, clientX: 400, clientY: 400 })
    /* Down 300: the conversation gives 200 and stops at its floor; the
       other 100 has nowhere to come from, so it says so. */
    fireEvent.pointerMove(window, { pointerId: 4, clientX: 400, clientY: 700 })
    expect(view.container.querySelector("[data-region-yielding='chat']")).not.toBeNull()
    fireEvent.pointerUp(window, { pointerId: 4, clientX: 400, clientY: 700 })
    expect(seen.at(-1)?.tucked).toEqual(["chat"])
  })

  test("a horizontal drag moves nothing down the column: the axis is the one the row runs", () => {
    const seen: RegionLayout[] = []
    const view = render(<RegionRow regions={tall} layout={EMPTY_REGION_LAYOUT} onLayout={(next) => seen.push(next)} />)
    boxIs(500, 800)
    heights(view, 400)
    const divider = view.container.querySelector("[data-region-divider='file']") as HTMLElement
    fireEvent.pointerDown(divider, { button: 0, pointerId: 5, clientX: 400, clientY: 400 })
    fireEvent.pointerMove(window, { pointerId: 5, clientX: 900, clientY: 400 })
    fireEvent.pointerUp(window, { pointerId: 5, clientX: 900, clientY: 400 })
    expect(seen.at(-1)?.tucked).toEqual([])
    expect(seen.at(-1)?.sizes).toEqual({ file: 1, chat: 1 })
  })

  /* DK-06: "a rail stub dragged up takes the region slot". The rail is at
     the foot of the column, so the pull is UP — read down the column's
     axis, the same one the divider drags along. */
  test("a rail stub dragged UP takes the region slot, at the average share of the column, and a sideways pull leaves it on the rail", () => {
    const seen: RegionLayout[] = []
    const start: RegionLayout = { sizes: { file: 3, chat: 1 }, tucked: ["board"] }
    const view = render(<RegionRow regions={[...tall, { ...region("board", "Board"), minBlock: 200 }]} layout={start} onLayout={(next) => seen.push(next)} />)
    boxIs(500, 800)
    heights(view, 380)
    expect(axisOf(view)).toBe("down")
    const stub = view.container.querySelector("[data-region-stub='board']") as HTMLElement
    /* Sideways is the row's other axis: nothing. */
    fireEvent.pointerDown(stub, { button: 0, pointerId: 6, clientX: 250, clientY: 780 })
    fireEvent.pointerMove(window, { pointerId: 6, clientX: 400, clientY: 780 })
    fireEvent.pointerUp(window, { pointerId: 6, clientX: 400, clientY: 780 })
    expect(seen).toEqual([])
    /* Up, past the slop: the board is off the rail and in the column, in a
       slot of its own — the average of the shares standing, so it arrives
       visible rather than at a floor. */
    fireEvent.pointerDown(stub, { button: 0, pointerId: 6, clientX: 250, clientY: 780 })
    fireEvent.pointerMove(window, { pointerId: 6, clientX: 250, clientY: 740 })
    expect(seen).toHaveLength(1)
    expect(seen[0]).toEqual({ sizes: { file: 3, chat: 1, board: 2 }, tucked: [] })
    fireEvent.pointerUp(window, { pointerId: 6, clientX: 250, clientY: 740 })
    expect(seen).toHaveLength(1)
  })

  test("touch draws the divider 12px with a 44px hit zone, and the rail 44px — either way the row runs", () => {
    const column = render(<RegionRow touch regions={[...tall, region("board", "Board")]} layout={{ sizes: {}, tucked: ["board"] }} onLayout={() => {}} />)
    boxIs(500, 800)
    const down = column.container.querySelector("[data-region-divider]") as HTMLElement
    expect(down.className).toContain("h-3")
    expect(down.className).toContain("after:-top-4")
    expect((column.container.querySelector("[data-region-rail]") as HTMLElement).className).toContain("h-11")

    const across = render(<RegionRow touch regions={[...tall, region("board", "Board")]} layout={{ sizes: {}, tucked: ["board"] }} onLayout={() => {}} />)
    boxIs(1200, 800)
    const along = across.container.querySelector("[data-region-divider]") as HTMLElement
    expect(along.className).toContain("w-3")
    expect(along.className).toContain("after:-left-4")
    expect((across.container.querySelector("[data-region-rail]") as HTMLElement).className).toContain("w-11")
  })
})

/* DK-06 found this on the iPad, where tucking is routine: the tucked
   section wore the `hidden` ATTRIBUTE, whose whole effect is a UA
   `display:none` rule — and a `flex` utility outranks it. The region stood
   at zero width: in the tab order, in the a11y tree, and painting anything
   absolutely positioned that escaped its box (a selection bubble, over the
   rail beside the board). */
test("a tucked region is really hidden — not a zero-width one still in the tab order", () => {
  const view = render(
    <RegionRow
      regions={[{ ...region("chat", "Conversation"), node: <button type="button">Send</button> }, region("file", "File")]}
      layout={{ sizes: {}, tucked: ["chat"] }}
      onLayout={() => {}}
    />,
  )
  const held = view.container.querySelector("[data-region-held='chat']") as HTMLElement
  expect(held.hasAttribute("hidden")).toBe(true)
  expect(held.className).toContain("hidden")
  expect(held.className).not.toContain("flex ")
  /* Still mounted, so nothing it holds restarts — the whole point of one
     list. It simply is not on screen. */
  expect(within(held).getByRole("button", { name: "Send", hidden: true })).toBeDefined()
  expect(view.queryByRole("button", { name: "Send" })).toBeNull()
})

/* DK-11: which way the regions stand is MEASURED, not told. The case the
   screen's orientation got wrong is Split View — a narrow desk on a
   landscape iPad — where the glass says "across" and the box cannot hold
   it. Every test here leaves the screen out of it entirely: the row is
   handed a box and asked what it became. */
describe("the row measures its own box", () => {
  /* Two regions: 300px floors across (600 together), 200px floors down
     (400 together). Every box below is chosen against those two numbers. */
  const peers = [region("file", "File"), region("chat", "Conversation")].map((one) => ({ ...one, minBlock: 200 }))

  test("a box wide enough stands them across", () => {
    const view = render(<RegionRow regions={peers} />)
    boxIs(900, 700)
    expect(axisOf(view)).toBe("across")
  })

  test("a portrait screen does not make a wide box stand down", () => {
    /* The old rule read `screen.portrait` and would have said column here.
       834 holds two 300px floors across with room to spare, so it is
       across — the turn of the glass never enters into it. */
    const view = render(<RegionRow regions={peers} />)
    boxIs(834, 1100)
    expect(axisOf(view)).toBe("across")
  })

  test("a narrow box that is tall enough stands them down — Split View on a landscape iPad", () => {
    /* THE regression. The desk is a 480px column of a 1024x768 landscape
       iPad. The screen says landscape, so the old rule said `axis="row"`
       and laid two 300px floors across 480px. The box says otherwise. */
    const view = render(<RegionRow regions={peers} />)
    boxIs(480, 700)
    expect(axisOf(view)).toBe("down")
    const divider = view.container.querySelector("[data-region-divider]") as HTMLElement
    expect(divider.getAttribute("aria-orientation")).toBe("horizontal")
  })

  test("a box that holds neither floor stacks and scrolls", () => {
    const view = render(<RegionRow regions={peers} />)
    boxIs(480, 300)
    expect(axisOf(view)).toBe("stacked")
    expect(view.container.querySelector("[data-region-divider]")).toBeNull()
    expect(view.container.querySelector("[data-region-row]")!.className).toContain("overflow-y-auto")
  })

  test("a box sitting exactly on a floor has one answer, and keeps it", () => {
    const view = render(<RegionRow regions={peers} />)
    boxIs(600, 700)
    expect(axisOf(view)).toBe("across")
    /* Reported again at the same size — as a browser does while a divider
       is dragged past it — the answer does not flip. */
    boxIs(600, 700)
    expect(axisOf(view)).toBe("across")
    /* And one pixel under is the other answer, once. */
    boxIs(599, 700)
    expect(axisOf(view)).toBe("down")
    boxIs(599, 400)
    expect(axisOf(view)).toBe("down")
  })

  test("one open region never stacks, however small the box", () => {
    const view = render(<RegionRow regions={peers} layout={{ sizes: {}, tucked: ["chat"] }} onLayout={() => {}} />)
    boxIs(120, 120)
    expect(axisOf(view)).toBe("across")
  })

  test("crossing a threshold is a re-render, never a remount: the draft survives both ways", () => {
    let mounts = 0
    const Counting = () => {
      useEffect(() => {
        mounts += 1
      }, [])
      return <input data-draft="" defaultValue="" />
    }
    const held = [{ ...peers[0]!, node: <Counting /> }, peers[1]!]
    const view = render(<RegionRow regions={held} />)
    boxIs(900, 700)
    const draft = view.container.querySelector("[data-draft]") as HTMLInputElement
    draft.value = "unsent work"
    expect(mounts).toBe(1)

    /* A Split View divider drag walks the box through all three. */
    boxIs(480, 700)
    expect(axisOf(view)).toBe("down")
    boxIs(480, 300)
    expect(axisOf(view)).toBe("stacked")
    boxIs(900, 700)
    expect(axisOf(view)).toBe("across")

    expect(mounts).toBe(1)
    expect(view.container.querySelector("[data-draft]")).toBe(draft)
    expect(draft.value).toBe("unsent work")
  })

  test("the phone's stack is a product rule, not a size: measurement alone would stand it down", () => {
    /* A phone is 390x844. It holds two 200px height floors easily, so the
       measured rule says `down` — a sized column with a draggable divider,
       which is not what a finger gets (DK-01). That is why `stacked`
       survives as a prop: the row cannot measure a decision about hands. */
    const measured = render(<RegionRow regions={peers} />)
    boxIs(390, 844)
    expect(axisOf(measured)).toBe("down")

    const phone = render(<RegionRow regions={peers} stacked />)
    boxIs(390, 844)
    expect(axisOf(phone)).toBe("stacked")
  })
})

/* Review (#108): three findings, all about the moment a row becomes a stack
   or a gesture ends. The stack used to be its own early return, and the
   drag used to hand the elements back by deleting a property. */
describe("crossing between the row and the stack", () => {
  /** A region whose contents count their mounts and hold a draft. */
  const counting = () => {
    let mounts = 0
    const Counting = () => {
      useEffect(() => {
        mounts += 1
      }, [])
      return <input data-draft="" defaultValue="" />
    }
    return { node: <Counting />, mounts: () => mounts }
  }

  test("the width threshold is a re-render, never a remount: an unsent draft survives the trip both ways", () => {
    const held = counting()
    const three = [{ ...region("chat", "Conversation"), node: held.node }, region("file", "File"), region("board", "Board")]
    const Host = ({ stacked }: { readonly stacked: boolean }) => <RegionRow regions={three} stacked={stacked} />
    const view = render(<Host stacked={false} />)
    const draft = view.container.querySelector("[data-draft]") as HTMLInputElement
    draft.value = "unsent work"
    expect(held.mounts()).toBe(1)

    /* A window resize does this on its own — the row stacks itself when it
       is narrower than its regions' floors together. */
    view.rerender(<Host stacked />)
    expect(view.container.querySelector("[data-region-row]")!.getAttribute("data-region-row")).toBe("stacked")
    expect(view.container.querySelector("[data-region-divider]")).toBeNull()
    view.rerender(<Host stacked={false} />)

    expect(held.mounts()).toBe(1)
    expect(view.container.querySelector("[data-draft]")).toBe(draft)
    expect(draft.value).toBe("unsent work")
  })

  test("a tucked region has a way back when the desk is stacked: the rail lies along the foot and sticks there", () => {
    const view = render(<RegionRow regions={three} stacked layout={{ sizes: {}, tucked: ["board"] }} onLayout={() => {}} />)
    const rail = view.container.querySelector("[data-region-rail]") as HTMLElement
    expect(rail).not.toBeNull()
    expect(rail.className).toContain("sticky")
    expect(rail.className).toContain("border-t")
    /* Upright under a stack, not turned on its side. */
    const stub = view.getByRole("button", { name: "Bring Board back" })
    expect(stub.innerHTML).not.toContain("writing-mode:vertical-rl")
  })

  test("a cancelled drag leaves the row at the shares it had, not at flex-grow 0", () => {
    const start: RegionLayout = { sizes: { chat: 3, file: 2, board: 1 }, tucked: [] }
    const view = render(<RegionRow regions={three} layout={start} onLayout={() => {}} />)
    const sections = [...view.container.querySelectorAll<HTMLElement>("[data-region]")]
    for (const section of sections) {
      const box = { top: 0, bottom: 900, height: 900, left: 0, right: 500, width: 500, x: 0, y: 0 }
      section.getBoundingClientRect = () => ({ ...box, toJSON: () => box }) as DOMRect
    }
    expect(sections.map((section) => section.style.flexGrow)).toEqual(["3", "2", "1"])

    const divider = view.container.querySelector("[data-region-divider='chat']") as HTMLElement
    fireEvent.pointerDown(divider, { button: 0, pointerId: 1, clientX: 500, clientY: 0 })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 550, clientY: 0 })
    /* Escape commits nothing — and must therefore change nothing. */
    fireEvent.keyDown(window, { key: "Escape" })
    expect(sections.map((section) => section.style.flexGrow)).toEqual(["3", "2", "1"])
  })
})
