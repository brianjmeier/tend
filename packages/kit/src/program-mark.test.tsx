import "../../renderer/test-support/test-dom"
import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render } from "../../renderer/test-support/render"

import { PROGRAM_MARKS, ProgramFace, ProgramMark, programMarkOf } from "./icons"

afterEach(cleanup)

/* Brian, 2026-09-23: a program is identified by its mark, the way T3 Code
   does it — never by its name. The name lives in the tooltip and the
   accessible name. */
describe("the program marks", () => {
  test("every shipped program has a mark keyed by its catalog id, drawn as one filled path in a 24×24 box", () => {
    expect(Object.keys(PROGRAM_MARKS).sort()).toEqual(["claude-code", "codex", "fake-agent", "opencode", "pi"])
    for (const [id, d] of Object.entries(PROGRAM_MARKS)) {
      expect(programMarkOf({ program: id })).toEqual({ kind: "path", d })
      /* Path commands and numbers only, the way the wire validates an
         authored mark — no markup, no URL. */
      expect(d).toMatch(/^[MmZzLlHhVvCcSsQqTtAa0-9 ,.\-]+$/)
      expect(d.length).toBeLessThanOrEqual(4096)
    }
  })

  test("a shipped program's mark follows the text colour and is decorative inside a named control", () => {
    const view = render(<ProgramMark program="claude-code" label="Claude Code" />)
    const mark = view.container.querySelector("svg[data-program-mark='claude-code']") as SVGSVGElement
    expect(mark.getAttribute("fill")).toBe("currentColor")
    expect(mark.getAttribute("aria-hidden")).toBe("true")
    expect(mark.getAttribute("data-mark")).toBe("path")
    expect(mark.querySelector("path")?.getAttribute("d")).toBe(PROGRAM_MARKS["claude-code"]!)
    expect(view.container.textContent).toBe("")
  })

  test("standing alone, the mark is an image named by the program", () => {
    const view = render(<ProgramMark program="codex" label="Codex" standalone />)
    expect(view.getByRole("img", { name: "Codex" })).toBeDefined()
  })

  test("an authored program's own path data outranks the shipped mark and is drawn as given", () => {
    const d = "M12 2 22 22H2z"
    expect(programMarkOf({ program: "pi", icon: d })).toEqual({ kind: "path", d })
    const view = render(<ProgramMark program="acme" label="Acme agent" icon={d} />)
    expect(view.container.querySelector("path")?.getAttribute("d")).toBe(d)
  })

  test("an unknown program without a mark of its own wears a neutral glyph with its initial", () => {
    expect(programMarkOf({ program: "acme" })).toBeNull()
    const view = render(<ProgramMark program="acme" label="acme agent" standalone />)
    const mark = view.getByRole("img", { name: "acme agent" })
    expect(mark.getAttribute("data-mark")).toBe("initial")
    expect(mark.querySelector("text")?.textContent).toBe("A")
    /* No name, the id's initial. */
    const bare = render(<ProgramMark program="zeta" />)
    expect(bare.container.querySelector("text")?.textContent).toBe("Z")
  })
})

describe("the program face", () => {
  test("shows the mark, the model and the effort — and the name only as the tooltip and the accessible name", () => {
    const view = render(<ProgramFace program="opencode" label="OpenCode" model="Kimi K3" effort="high" />)
    const face = view.container.querySelector("[data-program-face='opencode']") as HTMLElement
    expect(face.getAttribute("title")).toBe("OpenCode")
    expect(view.getByRole("img", { name: "OpenCode" })).toBeDefined()
    expect(face.textContent).toBe("Kimi K3high")
    expect(face.textContent).not.toContain("OpenCode")
  })

  test("a face without model or effort is the mark alone", () => {
    const view = render(<ProgramFace program="pi" label="Pi" />)
    expect(view.container.textContent).toBe("")
    expect(view.getByRole("img", { name: "Pi" })).toBeDefined()
  })
})
