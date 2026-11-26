import { render } from "@testing-library/react"

import { Description, type Done } from "../description"

export const drawnPressing = (text: string, onDo: (what: string, done: Done) => void) => render(<Description text={text} onDo={onDo} />)

export const drawnFrom = (text: string) => drawnPressing(text, () => {})

export const problemsOf = (view: ReturnType<typeof drawnFrom>): readonly string[] =>
  view.queryAllByRole("listitem").filter((item) => item.closest("[data-problems]") !== null).map((item) => item.textContent ?? "")
