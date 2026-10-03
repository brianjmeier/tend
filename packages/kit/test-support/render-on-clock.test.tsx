import { afterEach, expect, test } from "bun:test"
import { useEffect, useState } from "react"
import { cleanup, fireEvent } from "@testing-library/react"
import { useTimers } from "../src/clock"
import { renderOnClock } from "./render-on-clock"

afterEach(cleanup)

test("rerender keeps the component's state and its injected timers", () => {
  function Counter({ label }: { label: string }) {
    const timers = useTimers()
    const [value, setValue] = useState(0)
    useEffect(() => {
      const handle = timers.setTimeout(() => setValue(count => count + 1), 100)
      return () => timers.clearTimeout(handle)
    }, [timers])
    return <button onClick={() => setValue(count => count + 1)}>{label}: {value}</button>
  }
  const { view, advance } = renderOnClock(<Counter label="First" />)
  fireEvent.click(view.getByRole("button", { name: "First: 0" }))
  view.rerender(<Counter label="Second" />)
  expect(view.getByRole("button", { name: "Second: 1" })).toBeDefined()
  advance(100)
  expect(view.getByRole("button", { name: "Second: 2" })).toBeDefined()
})
