import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"

import { keptAppearance } from "../settings/appearance"
import { fakeAppearanceEdge } from "../../test-support/appearance"
import { ThemePress } from "./theme-press"

afterEach(cleanup)

test("the press offers the face the window is not, and turns it to that face", async () => {
  const edge = fakeAppearanceEdge({ kind: "daemon", holds: "light", refuses: null }, false)
  const appearance = await keptAppearance(edge)
  const refused: (string | null)[] = []
  const view = render(<ThemePress appearance={appearance} onRefused={(why) => void refused.push(why)} />)
  await act(async () => void fireEvent.click(view.getByRole("button", { name: "Dark" })))
  expect(edge.stored()).toBe("dark")
  expect(edge.painted().at(-1)).toBe("dark")
  await act(async () => void fireEvent.click(view.getByRole("button", { name: "Light" })))
  expect(edge.stored()).toBe("light")
  expect(refused).toEqual([])
})

test("a choice the daemon refuses is said", async () => {
  const appearance = await keptAppearance(fakeAppearanceEdge({ kind: "daemon", holds: "light", refuses: "Settings are read only." }, false))
  const refused: string[] = []
  const view = render(<ThemePress appearance={appearance} onRefused={(why) => void refused.push(why)} />)
  await act(async () => void fireEvent.click(view.getByRole("button", { name: "Dark" })))
  expect(refused).toEqual(["Settings are read only."])
})
