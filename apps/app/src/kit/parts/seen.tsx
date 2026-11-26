import { render } from "@testing-library/react"

import { Description } from "../description"

export const drawnFrom = (text: string, onDo: (what: string) => void = () => {}) => render(<Description text={text} onDo={onDo} />)

export const problemsOf = (view: ReturnType<typeof drawnFrom>): readonly string[] =>
  view.queryAllByRole("listitem").filter((item) => item.closest("[data-problems]") !== null).map((item) => item.textContent ?? "")
