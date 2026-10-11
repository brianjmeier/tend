import { expect, test } from "bun:test"
import { replacePageLabel } from "./page-source"

test("a leaf edit replaces only its text, escapes markup, and preserves surrounding source bytes", () => {
  const source = '<style>h1{color:red}</style>\n<h1 class=title id="finding">A &amp; B</h1>\n<p id="keep">Keep this.</p>'
  expect(replacePageLabel(source, "finding", "A & B", "<Good> & true")).toBe('<style>h1{color:red}</style>\n<h1 class=title id="finding">&lt;Good&gt; &amp; true</h1>\n<p id="keep">Keep this.</p>')
})
test("entity-encoded ids identify the same leaf the person sees", () => {
  expect(replacePageLabel('<p id="&#114;ow">Row</p>', "row", "Row", "Fixed")).toBe('<p id="&#114;ow">Fixed</p>')
  expect(replacePageLabel('<h1 id="a&amp;b">One</h1>', "a&b", "One", "Two")).toBe('<h1 id="a&amp;b">Two</h1>')
})
test("duplicate, missing, non-leaf and hidden source targets refuse without a replacement", () => {
  for (const source of ['<p id="label">One</p><p id="label">Two</p>', '<p id="other">One</p>', '<p id="label"><b>One</b></p>', '<p id="label">One<!-- note --></p>', '<script><p id="label">One</p></script>', '<template><p id="label">One</p></template>', '<input id="label">']) {
    expect(() => replacePageLabel(source, "label", "One", "Two")).toThrow("one leaf")
  }
  expect(() => replacePageLabel('<p id="label">Changed</p>', "label", "Before", "After")).toThrow("changed")
})
