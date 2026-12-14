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
import { bedAsking, bedWith, curveOf, lengthsOf, MOVES, read, type Asked, type Bed, type Motion } from "../test-support/motion-bed"
import { compile } from "tailwindcss"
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
  const termOf = (term: string): number => term.split("*").map((one) => one.trim()).reduce((product, one) => product * (one.endsWith("ms") ? Number(one.slice(0, -2)) : one.endsWith("s") ? Number(one.slice(0, -1)) * 1000 : Number(one)), 1)
  const sumOf = (length: string): number => length.replace(/^calc\((.*)\)$/, "$1").split("+").reduce((sum, term) => sum + termOf(term), 0)
  const firstDelay = (style: CSSStyleDeclaration): number => millisecondsOf(style.transitionDelay.split(",")[0]!)
  const leafIn = (bed: Bed, look: string, swaying: boolean, around: HTMLElement = bed.view.document.body): ((part: string) => CSSStyleDeclaration) => {
    const leaf = bed.view.document.createElement("span")
    leaf.className = "leaf"
    around.append(leaf)
    leaf.dataset.look = look
    leaf.style.color = "rgb(10, 20, 30)"
    if (swaying) leaf.dataset.swaying = ""
    leaf.innerHTML = ["stem", "left", "right"].map((part) => `<span data-part="${part}"><svg><path d="M0 0"/></svg></span>`).join("")
    return (part) => bed.view.getComputedStyle(leaf.querySelector(`[data-part="${part}"]`)!)
  }
  const drawnIn = (bed: Bed, look: string, part: string, inside: "svg" | "path"): CSSStyleDeclaration => {
    leafIn(bed, look, false)
    return bed.view.getComputedStyle([...bed.view.document.querySelectorAll(`.leaf[data-look="${look}"] > [data-part="${part}"] ${inside}`)].at(-1)!)
  }
  const ASKED: Asked = { motion: "no-preference", contrast: "no-preference", colours: "none" }
  const dark = (bed: Bed): Bed => {
    bed.root.dataset.appearance = "dark"
    return bed
  }
  const LOOKS = ["waits", "working", "stuck", "resting"] as const
  const strengthsIn = (bed: () => Bed): readonly string[] => LOOKS.map((look) => leafIn(bed(), look, false)("left").opacity)

  test("sways its two leaves in one breeze while it works, the right one smaller and late, and holds a still lean when a person asks for reduced motion", () => {
    const moving = leafIn(bedWith("no-preference"), "working", true)
    expect([named(moving("left")), named(moving("right")), named(moving("stem")), moving("left").getPropertyValue("--sway"), moving("right").getPropertyValue("--sway")]).toEqual(["tend-leaf-breeze", "tend-leaf-breeze", "none", "1", "0.8"])
    const still = leafIn(bedWith("reduce"), "working", true)
    expect([named(still("left")), degreesOf(still("left")), named(still("right")), degreesOf(still("right"))]).toEqual(["none", 10, "none", 8])
  })

  test("its gust lasts seven seconds from the page's own timeline, and the right leaf follows a beat later", () => {
    const moving = leafIn(bedWith("no-preference"), "working", true)
    expect([sumOf(moving("left").animationDelay || "0s"), sumOf(moving("right").animationDelay), sumOf(moving("left").animationDuration)]).toEqual([0, 280, 7000])
  })

  test("raises its leaves when it waits on you, filled in its role's colour, and never sways or fills while it rests", () => {
    const waits = leafIn(bedWith("no-preference"), "waits", false)
    expect([degreesOf(waits("left")), degreesOf(waits("right")), waits("left").color, waits("right").color]).toEqual([20, -20, "rgb(10, 20, 30)", "rgb(10, 20, 30)"])
    expect(["waits", "resting"].map((look) => drawnIn(bedWith("no-preference"), look, "left", "path").fill)).toEqual(["currentColor", "transparent"])
    expect(named(leafIn(bedWith("no-preference"), "resting", false)("left"))).toBe("none")
  })

  test("a resting leaf is dimmed in both appearances while every other look stands at full strength", () => {
    expect([strengthsIn(() => bedAsking(ASKED)), strengthsIn(() => dark(bedAsking(ASKED)))]).toEqual([
      ["1", "1", "1", "0.75"],
      ["1", "1", "1", "0.6"],
    ])
  })

  test("a leaf that waits on you sits in a halo of its own role's colour, lightened in light and darkened in dark so the leaf stays clear of it, the same under Increase Contrast, and no other look has one", () => {
    const haloOf = (bed: Bed, look: string): string => {
      leafIn(bed, look, false)
      return bed.view.getComputedStyle([...bed.view.document.querySelectorAll(`.leaf[data-look="${look}"]`)].at(-1)!).boxShadow
    }
    const halo = (strength: number, base: string): string => `0 0 0 2px color-mix(in srgb, currentColor ${strength}%, ${base})`
    const more: Asked = { ...ASKED, contrast: "more" }
    expect([haloOf(bedAsking(ASKED), "waits"), haloOf(dark(bedAsking(ASKED)), "waits"), haloOf(bedAsking(more), "waits"), haloOf(dark(bedAsking(more)), "waits")]).toEqual([halo(2, "#ffffff"), halo(30, "#000000"), halo(2, "#ffffff"), halo(30, "#000000")])
    const waits = /&\[data-look="waits"\] \{ background-color: ([^;]+); box-shadow: 0 0 0 2px ([^;]+); \}/.exec(stylesheet)
    expect(waits === null ? null : waits[1]).toBe(waits === null ? "" : waits[2]!)
    expect(["working", "stuck", "resting"].map((look) => haloOf(bedAsking(ASKED), look))).toEqual(["", "", ""])
  })

  test("Increase Contrast lifts a resting leaf to full strength in both appearances, and draws a leaf that is not moving heavier, so the two still differ", () => {
    const more: Asked = { ...ASKED, contrast: "more" }
    expect([strengthsIn(() => bedAsking(more)), strengthsIn(() => dark(bedAsking(more)))]).toEqual([
      ["1", "1", "1", "1"],
      ["1", "1", "1", "1"],
    ])
    expect(["stuck", "resting"].map((look) => drawnIn(bedAsking(more), look, "left", "svg").strokeWidth)).toEqual(["2.25", ""])
  })

  test("in forced colours a leaf that waits on you is drawn in the system's highlight, which stands out on the page where Mark does not", async () => {
    const sheet = (await compile(await Bun.file(new URL("./design-system.css", import.meta.url)).text(), { base: new URL("./", import.meta.url).pathname, loadStylesheet: read })).build(["leaf"]).replaceAll(/\s+/g, " ")
    const forced = sheet.slice(sheet.indexOf("@media (forced-colors: active)"))
    expect(/^@media \(forced-colors: active\) \{ &?\.?[^{]*\[data-look="waits"\] > :not\(\[data-part="stem"\]\) \{ forced-color-adjust: none; color: Highlight; \}/.test(forced)).toBe(true)
  })

  test("brightens slowly a second after work starts and dims two seconds after it ends, so a short turn never flickers, but shows at once that it waits on you or stopped", () => {
    const delays = LOOKS.map((look) => firstDelay(leafIn(bedWith("no-preference"), look, false)("left")))
    expect(delays).toEqual([0, 1000, 0, 2000])
  })

  test("keeps its breeze where the floating sidebar has slid away, so every leaf in the column stays on one gust", () => {
    const bed = bedWith("no-preference")
    const side = bed.drawn("peeks")
    side.dataset.peek = "out"
    expect(leafIn(bed, "working", true, side)("left").animationPlayState || "running").toBe("running")
  })

  test("the Increase Contrast rule stands outside every layer, after the dark values, so the dark theme cannot win over it", async () => {
    const sheet = (await compile(await Bun.file(new URL("./design-system.css", import.meta.url)).text(), { base: new URL("./", import.meta.url).pathname, loadStylesheet: read })).build(["leaf"])
    const lifted = sheet.lastIndexOf("@media (prefers-contrast: more)")
    const above = sheet.slice(0, lifted)
    expect([lifted > sheet.indexOf("--leaf-rest: 0.6"), (above.match(/\{/g) ?? []).length - (above.match(/\}/g) ?? []).length, sheet.slice(lifted).includes("--leaf-rest: 1")]).toEqual([true, 0, true])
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
