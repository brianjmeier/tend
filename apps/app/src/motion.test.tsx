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

afterEach(cleanup)

const stylesheet = (await Bun.file(new URL("./design-system.css", import.meta.url)).text()).replaceAll(/\s+/g, " ")

const MOVES = ["press-feedback", "pops-in", "covers-in", "dims-in", "slides-in"] as const

const PARTS = [new URL("./", import.meta.url).pathname, new URL("../../../packages/kit/src/", import.meta.url).pathname]

const WRITTEN_MOTION = /cubic-bezier\(|duration-\[|duration-\d|ease-\[|\d+m?s (ease|linear|cubic)/

describe("motion has one set of curves and durations", () => {
  test("the design system holds every curve, duration and starting offset, and every movement a part names", () => {
    for (const token of ["--ease-out:", "--ease-in-out:", "--ease-drawer:", "--duration-press:", "--duration-pop:", "--duration-cover:", "--duration-glide:", "--duration-sheet:", "--press-scale:", "--pop-scale:", "--sheet-from:"]) expect(stylesheet).toContain(token)
    for (const move of MOVES) expect(stylesheet).toContain(`@utility ${move} {`)
    expect(stylesheet).toContain("--default-transition-timing-function: var(--ease-out);")
    expect(stylesheet).toContain("--default-transition-duration: var(--duration-pop);")
  })

  test("for a person who asks for reduced motion nothing moves or scales, and what fades still fades", () => {
    expect(stylesheet).toContain("@media (prefers-reduced-motion: reduce) { :root { --press-scale: 1; --pop-scale: 1; --sheet-from: 0px; } }")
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
