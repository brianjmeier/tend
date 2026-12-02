import { dirname } from "node:path"

import { Window } from "happy-dom"
import { compile } from "tailwindcss"

import { millisecondsOf } from "../src/browser-window"

const SHEET = new URL("../src/design-system.css", import.meta.url)

export const MOVES = ["press-feedback", "pops-in", "covers-in", "dims-in", "slides-in"] as const

export type Move = (typeof MOVES)[number]

export type Motion = "no-preference" | "reduce"

type Block = "at" | "rule" | "layer" | "dropped"

const blockOf = (head: string, around: Block | undefined): Block => {
  if (around === "rule" || around === "dropped") return "dropped"
  if (head.startsWith("@layer")) return "layer"
  return head.startsWith("@") ? "at" : "rule"
}

const kept = (block: Block | undefined): boolean => block === "at" || block === "rule"

export const flattened = (css: string): string => {
  const open: Block[] = []
  let out = ""
  let prelude = ""
  for (const char of css) {
    const dropping = open.includes("dropped")
    if (char === "{") {
      const block = blockOf(prelude.trim(), open.at(-1))
      open.push(block)
      if (kept(block)) out += `${prelude.trim()}{`
      prelude = ""
    } else if (char === "}") {
      if (kept(open.pop())) out += `${dropping ? "" : prelude}}`
      prelude = ""
    } else if (char === ";") {
      if (!dropping && open.at(-1) === "rule") out += `${prelude};`
      prelude = ""
    } else prelude += char
  }
  return out
}

export const read = async (id: string, from: string) => {
  const path = Bun.resolveSync(id, from)
  return { path, base: dirname(path), content: await Bun.file(path).text() }
}

const built = async (): Promise<string> => {
  const compiler = await compile(await Bun.file(SHEET).text(), { base: dirname(SHEET.pathname), loadStylesheet: read })
  return flattened(compiler.build([...MOVES, "transition-colors", "transition-transform"]))
}

const CSS = await built()

export type Bed = { readonly view: globalThis.Window; readonly root: HTMLElement; readonly drawn: (names: string) => HTMLElement; readonly happens: (kind: "keydown" | "pointerdown" | "pointermove") => void }

export const bedWith = (motion: Motion): Bed => {
  const made = new Window({ url: "http://localhost", settings: { device: { prefersReducedMotion: motion } } })
  made.document.write(`<!doctype html><html><head><style>${CSS}</style></head><body></body></html>`)
  const view = made as unknown as globalThis.Window
  return {
    view,
    root: view.document.documentElement,
    drawn: (names) => {
      const element = view.document.createElement("div")
      element.className = names
      view.document.body.append(element)
      return element
    },
    happens: (kind) => void made.dispatchEvent(new made.Event(kind, { bubbles: true })),
  }
}

export const lengthsOf = (element: HTMLElement): readonly number[] =>
  element.ownerDocument.defaultView!.getComputedStyle(element).transitionDuration.split(",").filter((one) => one.trim() !== "").map(millisecondsOf)

export const curveOf = (element: HTMLElement): string => element.ownerDocument.defaultView!.getComputedStyle(element).transitionTimingFunction
