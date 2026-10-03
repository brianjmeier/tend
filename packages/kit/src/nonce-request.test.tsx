import "../../renderer/test-support/test-dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../renderer/test-support/render"

import { useNonceRequest } from "./nonce-request"

afterEach(cleanup)

function Asker() {
  const [request, ask] = useNonceRequest<{ shape: string }>()
  return (
    <>
      <output>{request === null ? "none" : `${request.shape}:${request.nonce}`}</output>
      <button type="button" onClick={() => ask({ shape: "a" })}>a</button>
      <button type="button" onClick={() => ask({ shape: "b" })}>b</button>
    </>
  )
}

test("nothing is asked before the first ask, and every ask — the same payload again too — carries a fresh nonce", () => {
  const view = render(<Asker />)
  const said = () => view.container.querySelector("output")!.textContent
  expect(said()).toBe("none")
  fireEvent.click(view.getByRole("button", { name: "a" }))
  expect(said()).toBe("a:1")
  fireEvent.click(view.getByRole("button", { name: "a" }))
  expect(said()).toBe("a:2")
  fireEvent.click(view.getByRole("button", { name: "b" }))
  expect(said()).toBe("b:3")
})
