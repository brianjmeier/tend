import "../../test-support/test-dom"
import { useState, type ComponentProps } from "react"
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { BoardComments } from "./BoardComments"
import { elementTarget, htmlDocument } from "./HtmlShape"

function Fixture(props: ComponentProps<typeof BoardComments>) {
  const [target, setTarget] = useState(props.target)
  return <><button onClick={() => setTarget(props.target)}>Pick target</button><BoardComments {...props} target={target} onTarget={setTarget} /></>
}

afterEach(() => { cleanup(); window.localStorage.clear() })
const target = { shape: "page", kind: "html", revision: 4, element: { selector: "html > body:nth-child(2) > h1:nth-child(1)", text: "Title" } }

test("HTML strips active content and resolves an exact element target", () => {
  const doc = new window.DOMParser().parseFromString(htmlDocument('<meta http-equiv="refresh" content="0;url=https://example.org"><script>alert(1)</script><style>h1{color:red}</style><h1 onclick="alert(1)">Title</h1><a href="https://example.org">Go</a><iframe src="about:blank"></iframe>'), "text/html")
  expect(doc.querySelector("script,iframe,[onclick],[href],meta[http-equiv=refresh]")).toBeNull()
  expect(doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute("content")).toContain("default-src 'none'")
  expect(doc.querySelector("style")?.textContent).toBeTruthy()
  const heading = doc.querySelector("h1")!
  expect(doc.querySelector(elementTarget(heading).selector)).toBe(heading)
  expect(elementTarget(heading).text).toBe("Title")
})

test("two comments wait for the explicit button, then arrive in one message", async () => {
  const sent: { id: string; body: string }[] = []
  const view = render(<Fixture open storageKey="comments-test" board="review" target={target} onTarget={() => {}} recipients={[]} owner="agent" onClose={() => {}} send={async (id, body) => { sent.push({ id, body }) }} />)
  for (const body of ["Make the title bigger", "Use more spacing"]) {
    fireEvent.click(view.getByRole("button", { name: "Pick target" }))
    fireEvent.change(view.getByLabelText("Comment"), { target: { value: body } })
    fireEvent.click(view.getByRole("button", { name: "Add comment" }))
  }
  expect(sent).toHaveLength(0)
  expect(JSON.parse(window.localStorage.getItem("comments-test")!)).toHaveLength(2)
  fireEvent.click(view.getByRole("button", { name: "Send comments (2)" }))
  await waitFor(() => expect(view.getByRole("status").textContent).toBe("Comments sent"))
  expect(sent).toHaveLength(1)
  expect(sent[0]?.id).toBe("agent")
  for (const text of ["review", "page", target.element.selector, "Title", "Make the title bigger", "Use more spacing"]) expect(sent[0]?.body).toContain(text)
  expect(JSON.parse(window.localStorage.getItem("comments-test")!)).toEqual([])
})

test("failed delivery retains drafts, remount restores them, and context boards require a recipient", async () => {
  const props = { open: true, storageKey: "comments-test", board: "review", target, onTarget: () => {}, recipients: [{ id: "agent", displayName: "Agent" }], onClose: () => {}, send: async () => { throw new Error("Offline") } }
  let view = render(<Fixture {...props} />)
  fireEvent.change(view.getByLabelText("Comment"), { target: { value: "Fix this" } })
  fireEvent.click(view.getByRole("button", { name: "Add comment" }))
  expect((view.getByRole("button", { name: "Send comments (1)" }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.change(view.getByLabelText("Comment recipient"), { target: { value: "agent" } })
  fireEvent.click(view.getByRole("button", { name: "Send comments (1)" }))
  await waitFor(() => expect(view.getByRole("alert").textContent).toBe("Offline"))
  view.unmount()
  view = render(<Fixture {...props} />)
  expect(view.getByText("Fix this")).toBeTruthy()
})

test("a batch that completes after the board closes clears only its delivered drafts", async () => {
  let finish!: () => void
  const pending = new Promise<void>((resolve) => { finish = resolve })
  const view = render(<Fixture open storageKey="closed-test" board="review" target={{ shape: "arrow", kind: "arrow", revision: 1 }} onTarget={() => {}} recipients={[]} owner="agent" onClose={() => {}} send={() => pending} />)
  fireEvent.change(view.getByLabelText("Comment"), { target: { value: "Reverse the arrow" } })
  fireEvent.click(view.getByRole("button", { name: "Add comment" }))
  fireEvent.click(view.getByRole("button", { name: "Send comments (1)" }))
  view.unmount()
  finish()
  await waitFor(() => expect(JSON.parse(window.localStorage.getItem("closed-test")!)).toEqual([]))
})
