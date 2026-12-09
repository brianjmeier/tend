import "../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "@testing-library/react"
import { Glob } from "bun"
import { readFileSync } from "node:fs"

import { fixture } from "../../../packages/view/src/fake"
import { drawnLive } from "../test-support/descriptions/seen-live"
import { Confirm } from "./kit/confirm"
import { POPUP } from "./kit/menu"
import { pressClass } from "./kit/primitives"
import { SURFACE } from "./descriptions/parts/overlay/covering"
import { bedWith, curveOf, lengthsOf, MOVES, type Bed, type Motion } from "../test-support/motion-bed"
import { millisecondsOf } from "./browser-window"
import { movedByIn } from "./screen/moved-by"

afterEach(cleanup)

const stylesheet = (await Bun.file(new URL("./design-system.css", import.meta.url)).text()).replaceAll(/\s+/g, " ")

const PARTS = [new URL("./", import.meta.url).pathname, new URL("../../../packages/kit/src/", import.meta.url).pathname]

const WRITTEN_MOTION = /cubic-bezier\(|duration-\[|duration-\d|ease-\[|\d+m?s (ease|linear|cubic)/

describe("motion has one set of curves and durations", () => {
  test("the design system holds every curve, duration and starting offset, and every movement a part names", () => {
    for (const token of ["--ease-out:", "--ease-in-out:", "--ease-drawer:", "--duration-press:", "--duration-pop:", "--duration-cover:", "--duration-glide:", "--duration-sheet:", "--duration-theme:", "--press-scale:", "--pop-scale:", "--sheet-from:", "--turn-from:", "--turn-scale:"]) expect(stylesheet).toContain(token)
    for (const move of MOVES) expect(stylesheet).toContain(`@utility ${move} {`)
  })

  test("no part writes a curve or a duration of its own", () => {
    const written = PARTS.flatMap((folder) =>
      [...new Glob("**/*.{ts,tsx}").scanSync(folder)].filter((file) => !file.includes(".test.")).filter((file) => WRITTEN_MOTION.test(readFileSync(`${folder}${file}`, "utf8"))),
    )
    expect(written).toEqual([])
  })
})

describe("what moves", () => {
  test("every press answers a press: the kit's and a description's", () => {
    expect(pressClass("quiet")).toContain("press-feedback")
    const { view } = drawnLive('root = Stack("stack", [Open("Settings", "settings", "settings")])', fixture())
    expect(view.getByRole("button", { name: "Settings" }).className).toContain("press-feedback")
  })

  test("a menu grows out of its opener, and a cover's surface and scrim come in together", () => {
    expect(POPUP).toContain("pops-in")
    expect(SURFACE).toContain("covers-in")
    const confirm = render(
      <Confirm title="Archive Moss?" verb="Archive" icon="archive" press="danger" onConfirm={() => {}} onCancel={() => {}}>
        Moss is put away.
      </Confirm>,
    )
    const dialog = confirm.getByRole("alertdialog")
    expect([dialog.className.includes("covers-in"), dialog.parentElement!.className.includes("dims-in")]).toEqual([true, true])
  })

  test("where the frame is narrow the sidebar's sheet slides in from its edge over a dim that fades in", () => {
    const { view } = drawnLive('root = Stack("stack", [Shell([Sidebar("Gardens", [Text("A row")]), Text("Body")])])', fixture())
    fireEvent.click(view.getByRole("button", { name: "Gardens" }))
    expect(within(view.container).getByRole("navigation", { name: "Gardens" }).className).toContain("@max-[720px]/shell:slides-in")
    expect(view.container.querySelector<HTMLElement>("[data-side-dim]")!.className).toContain("dims-in")
  })
})

describe("reduced motion, proved by what happens", () => {
  for (const move of MOVES)
    test(`${move} ends in one step when a person asks for reduced motion, and moves when they do not`, () => {
      expect(lengthsOf(bedWith("reduce").drawn(move)).every((length) => length === 0)).toBe(true)
      expect(lengthsOf(bedWith("no-preference").drawn(move)).some((length) => length > 0)).toBe(true)
    })
})

describe("the sidebar's peek", () => {
  const peekOf = (motion: Motion, peek: "in" | "out"): CSSStyleDeclaration => {
    const element = bedWith(motion).drawn("peeks")
    element.dataset.peek = peek
    return element.ownerDocument.defaultView!.getComputedStyle(element)
  }

  test("comes in and leaves on the curve for something entering or leaving", () => {
    const tokens = bedWith("no-preference")
    const easeOut = tokens.view.getComputedStyle(tokens.root).getPropertyValue("--ease-out").trim().replaceAll(" ", "")
    expect([peekOf("no-preference", "in"), peekOf("no-preference", "out")].map((style) => style.transitionTimingFunction.replaceAll(" ", "").includes(easeOut))).toEqual([true, true])
  })

  test("fades in place when a person asks for reduced motion: it never slides, and the fade takes time both ways", () => {
    const moved = [peekOf("reduce", "in"), peekOf("reduce", "out")]
    expect(moved.map((style) => [style.getPropertyValue("translate"), style.opacity, style.transitionProperty.includes("opacity"), style.transitionDuration.split(",").some((length) => millisecondsOf(length) > 0)])).toEqual([
      ["0 0", "1", true, true],
      ["0 0", "0", true, true],
    ])
  })
})

describe("the sidebar's leaf", () => {
  const named = (style: CSSStyleDeclaration): string => style.animationName || "none"
  const degreesOf = (style: CSSStyleDeclaration): number => {
    const [, degrees, times] = /^(?:calc\()?(-?[\d.]+)deg(?: \* (-?[\d.]+)\))?$/.exec(style.getPropertyValue("rotate"))!
    return Number(degrees) * Number(times ?? 1)
  }
  const firstDelay = (style: CSSStyleDeclaration): number => millisecondsOf(style.transitionDelay.split(",")[0]!)
  const leafIn = (bed: Bed, look: string, swaying: boolean): ((part: string) => CSSStyleDeclaration) => {
    const leaf = bed.drawn("leaf")
    leaf.dataset.look = look
    if (swaying) leaf.dataset.swaying = ""
    leaf.innerHTML = '<span data-part="stem"></span><span data-part="left"></span><span data-part="right"></span>'
    return (part) => bed.view.getComputedStyle(leaf.querySelector(`[data-part="${part}"]`)!)
  }

  test("sways its two leaves in the breeze while it works, the right one late, and holds a still lean when a person asks for reduced motion", () => {
    const moving = leafIn(bedWith("no-preference"), "working", true)
    expect([named(moving("left")), named(moving("right")), named(moving("stem"))]).toEqual(["tend-leaf-breeze", "tend-leaf-breeze-late", "none"])
    const still = leafIn(bedWith("reduce"), "working", true)
    expect([named(still("left")), degreesOf(still("left")), named(still("right"))]).toEqual(["none", 10, "none"])
  })

  test("stands its leaves up when it waits on you, and never sways while it rests", () => {
    const waits = leafIn(bedWith("no-preference"), "waits", false)
    expect([degreesOf(waits("left")), degreesOf(waits("right"))]).toEqual([20, -20])
    expect(named(leafIn(bedWith("no-preference"), "resting", false)("left"))).toBe("none")
  })

  test("brightens slowly a second after work starts and dims two seconds after it ends, so a short turn never flickers", () => {
    const working = leafIn(bedWith("no-preference"), "working", false)("left")
    const resting = leafIn(bedWith("no-preference"), "resting", false)("left")
    expect([firstDelay(working), firstDelay(resting), working.opacity]).toEqual([1000, 2000, "1"])
  })

  test("stops its breeze where the floating sidebar has slid away, and keeps it where the sidebar shows", () => {
    const bed = bedWith("no-preference")
    const shown = leafIn(bed, "working", true)
    const side = bed.drawn("peeks")
    side.dataset.peek = "out"
    side.append(bed.view.document.querySelector(".leaf")!.cloneNode(true))
    expect([shown("left").animationPlayState || "running", bed.view.getComputedStyle(side.querySelector('[data-part="left"]')!).animationPlayState]).toEqual(["running", "paused"])
  })
})

describe("transitions this branch does not name", () => {
  const tailwind = readFileSync(Bun.resolveSync("tailwindcss/theme.css", import.meta.dir), "utf8")
  const said = (token: string): string => new RegExp(`${token}:\\s*([^;]+);`).exec(tailwind)![1]!.trim()

  test("keep the curve and the length they had before: Tailwind's own", () => {
    const bed = bedWith("no-preference")
    for (const kept of ["transition-colors", "transition-transform"]) {
      const element = bed.drawn(kept)
      expect([curveOf(element).replaceAll(" ", "").includes(said("--default-transition-timing-function").replaceAll(" ", "")), lengthsOf(element)]).toEqual([true, [millisecondsOf(said("--default-transition-duration"))]])
    }
  })
})

describe("a key gives no movement", () => {
  const keyed = (): Bed => {
    const bed = bedWith("no-preference")
    movedByIn(bed.view, bed.root)
    return bed
  }

  for (const move of MOVES)
    test(`${move} appears at once after a key, and moves as built after a pointer press`, () => {
      const bed = keyed()
      const element = bed.drawn(move)
      bed.happens("keydown")
      expect(lengthsOf(element).every((length) => length === 0)).toBe(true)
      bed.happens("pointerdown")
      expect(lengthsOf(element).some((length) => length > 0)).toBe(true)
    })

  test("a pointer that moves after a key gives movement back, since what it brings in, as the sidebar at the window's edge, is the pointer's", () => {
    const bed = keyed()
    const element = bed.drawn("dims-in")
    bed.happens("keydown")
    bed.happens("pointermove")
    expect(lengthsOf(element).some((length) => length > 0)).toBe(true)
  })
})
