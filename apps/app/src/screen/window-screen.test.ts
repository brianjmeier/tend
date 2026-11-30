import { describe, expect, test } from "bun:test"
import { Window } from "happy-dom"

import { LIGHTS } from "./lights"
import { screensOf } from "./screen"
import { UNLIT, windowScreenOf, type FullScreen } from "./window-screen"

type Told = FullScreen & { readonly say: (full: boolean) => void }

const shellWord = (): Told => {
  const heard = new Set<(full: boolean) => void>()
  return {
    watch: (told) => {
      heard.add(told)
      return () => heard.delete(told)
    },
    say: (full) => heard.forEach((told) => told(full)),
  }
}

const windowSized = (outer: { readonly width: number; readonly height: number }): globalThis.Window => {
  const made = new Window({ url: "http://localhost", width: 1280, height: 820 })
  Object.defineProperty(made, "outerWidth", { configurable: true, get: () => outer.width })
  Object.defineProperty(made, "outerHeight", { configurable: true, get: () => outer.height })
  return made as unknown as globalThis.Window
}

const roomOf = (root: HTMLElement): readonly string[] => [root.style.getPropertyValue("--lights-across"), root.style.getPropertyValue("--lights-down")]

const KEPT = [`${LIGHTS.clear}px`, `${LIGHTS.middle * 2}px`]

describe("the stoplights' room in a titled desktop window", () => {
  test("a window that reports nothing for its outer sizes still keeps the whole room, never none and never an endless one", () => {
    for (const outer of [{ width: 0, height: 0 }, { width: 1280, height: 848 }, { width: 99999, height: 99999 }]) {
      const view = windowSized(outer)
      const root = view.document.createElement("div") as unknown as HTMLElement
      screensOf(windowScreenOf(view, { kind: "lit", full: shellWord() }), root)
      expect(roomOf(root)).toEqual(KEPT)
    }
  })

  test("full screen is what the shell says: the room is kept until it speaks, goes when it says full screen and comes back when it says the window is back", () => {
    const view = windowSized({ width: 0, height: 0 })
    const root = view.document.createElement("div") as unknown as HTMLElement
    const shell = shellWord()
    screensOf(windowScreenOf(view, { kind: "lit", full: shell }), root)
    expect(roomOf(root)).toEqual(KEPT)
    shell.say(true)
    expect(roomOf(root)).toEqual(["", ""])
    shell.say(false)
    expect(roomOf(root)).toEqual(KEPT)
  })

  test("a window with no stoplights keeps no room", () => {
    const view = windowSized({ width: 0, height: 0 })
    const root = view.document.createElement("div") as unknown as HTMLElement
    screensOf(windowScreenOf(view, UNLIT), root)
    expect(roomOf(root)).toEqual(["", ""])
  })
})
