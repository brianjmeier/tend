import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../test-support/render"
import { AnnotationContext, AnnotatableUnifiedDiff, numberDiffLines } from "./DiffAnnotation"

afterEach(cleanup)

test("a line note is collected with its old-side anchor and exact quote", () => {
  const notes: unknown[] = []
  const view = render(<AnnotationContext.Provider value={{ collect: note => { notes.push(note) } }}><AnnotatableUnifiedDiff file="a.ts" diff={"@@ -4 +4 @@\n-old\n+new"} /></AnnotationContext.Provider>)
  fireEvent.click(view.getByRole("button", { name: "Annotate line -4" }))
  fireEvent.input(view.getByRole("textbox", { name: "Annotation" }), { target: { value: "Keep this" } })
  fireEvent.click(view.getByRole("button", { name: "Add note" }))
  expect(notes).toEqual([{ file: "a.ts", anchor: "-4", quote: "-old", note: "Keep this" }])
  expect(view.queryByRole("textbox")).toBeNull()
})

test("empty notes cannot be collected and cancellation collects nothing", () => {
  const notes: unknown[] = []
  const view = render(<AnnotationContext.Provider value={{ collect: note => { notes.push(note) } }}><AnnotatableUnifiedDiff file="a.ts" diff="+new" /></AnnotationContext.Provider>)
  fireEvent.click(view.getByRole("button", { name: "Annotate line 1" }))
  expect((view.getByRole("button", { name: "Add note" }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(view.getByRole("button", { name: "Cancel" }))
  expect(notes).toEqual([])
})

test("a refused collection retains its editable note", () => {
  const view = render(<AnnotationContext.Provider value={{ collect: () => { throw new Error("refused") } }}><AnnotatableUnifiedDiff file="a.ts" diff="+new" /></AnnotationContext.Provider>)
  fireEvent.click(view.getByRole("button", { name: "Annotate line 1" }))
  const field = view.getByRole("textbox") as HTMLTextAreaElement
  fireEvent.input(field, { target: { value: "Keep this" } })
  fireEvent.click(view.getByRole("button", { name: "Add note" }))
  expect(field.value).toBe("Keep this")
  expect(view.getByRole("alert").textContent).toContain("could not be added")
})

test("unscoped diffs remain read-only and unnumbered anchors stay unknown", () => {
  const view = render(<AnnotatableUnifiedDiff file="a.ts" diff="+new" />)
  expect(view.queryByRole("button")).toBeNull()
  expect(numberDiffLines("+new")[0]?.anchor).toBeNull()
})
