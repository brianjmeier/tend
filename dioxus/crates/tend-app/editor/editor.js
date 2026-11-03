// The desk's editor: CodeMirror over the textarea its Dioxus component owns. The textarea stays the
// source of truth: an edit here is an `input` on it, ⌘S a `keydown` on it, and the component sends the
// text and whether it is saved back through `sync`. Built with `bun build` into `editor.bundle.js`;
// see crates/tend-app/README.md.
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands"
import { css } from "@codemirror/lang-css"
import { html } from "@codemirror/lang-html"
import { javascript } from "@codemirror/lang-javascript"
import { json } from "@codemirror/lang-json"
import { markdown } from "@codemirror/lang-markdown"
import { python } from "@codemirror/lang-python"
import { rust } from "@codemirror/lang-rust"
import { yaml } from "@codemirror/lang-yaml"
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language"
import { EditorState, RangeSet, StateEffect, StateField } from "@codemirror/state"
import { drawSelection, EditorView, GutterMarker, gutterLineClass, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view"
import { tags } from "@lezer/highlight"

const theme = EditorView.theme({
  "&": { height: "100%", color: "var(--color-ink)", backgroundColor: "var(--color-card)", fontSize: "12px" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.6" },
  ".cm-content": { caretColor: "var(--color-accent)" },
  ".cm-cursor": { borderLeftColor: "var(--color-accent)" },
  ".cm-gutters": { backgroundColor: "var(--color-card)", color: "var(--color-muted)", borderRight: "1px solid var(--color-line)" },
  ".cm-activeLine": { backgroundColor: "var(--color-hover)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--color-hover)" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": { backgroundColor: "var(--color-selected)" },
  ".cm-changed": { color: "var(--color-accent-text)", boxShadow: "inset -2px 0 0 var(--color-accent)" },
})

const highlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.modifier, tags.controlKeyword], color: "var(--color-accent-text)" },
  { tag: [tags.string, tags.special(tags.string)], color: "var(--color-green)" },
  { tag: [tags.comment], color: "var(--color-muted)", fontStyle: "italic" },
  { tag: [tags.number, tags.bool, tags.null], color: "var(--color-amber)" },
  { tag: [tags.heading], fontWeight: "600" },
  { tag: [tags.link], textDecoration: "underline" },
])

const languageOf = (path) => {
  const name = path.toLowerCase()
  const has = (...ends) => ends.some((end) => name.endsWith(end))
  if (has(".ts", ".tsx")) return [javascript({ typescript: true, jsx: name.endsWith("x") })]
  if (has(".js", ".jsx", ".mjs", ".cjs")) return [javascript({ jsx: name.endsWith("x") })]
  if (has(".md", ".markdown")) return [markdown()]
  if (has(".json")) return [json()]
  if (has(".rs")) return [rust()]
  if (has(".py")) return [python()]
  if (has(".css")) return [css()]
  if (has(".html", ".htm")) return [html()]
  if (has(".yml", ".yaml")) return [yaml()]
  return []
}

const setSaved = StateEffect.define()
const savedField = StateField.define({
  create: (state) => state.doc.toString().split("\n"),
  update: (saved, transaction) => transaction.effects.reduce((was, effect) => (effect.is(setSaved) ? effect.value : was), saved),
})
const changed = new (class extends GutterMarker {
  elementClass = "cm-changed"
})()
const changedLines = gutterLineClass.compute(["doc", savedField], (state) => {
  const saved = state.field(savedField)
  const lines = state.doc.lines
  let head = 0
  while (head < lines && head < saved.length && state.doc.line(head + 1).text === saved[head]) head += 1
  let tail = 0
  while (tail < lines - head && tail < saved.length - head && state.doc.line(lines - tail).text === saved[saved.length - 1 - tail]) tail += 1
  const marks = []
  for (let at = head + 1; at <= lines - tail; at += 1) marks.push(changed.range(state.doc.line(at).from))
  return RangeSet.of(marks)
})

export const mount = (box, path) => {
  const save = () => box.dispatchEvent(new KeyboardEvent("keydown", { key: "s", metaKey: true, bubbles: true, cancelable: true }))
  const view = new EditorView({
    parent: box.parentElement,
    state: EditorState.create({
      doc: box.value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        drawSelection(),
        history(),
        keymap.of([{ key: "Mod-s", preventDefault: true, run: () => (save(), true) }, ...defaultKeymap, ...historyKeymap]),
        syntaxHighlighting(highlight),
        savedField,
        changedLines,
        theme,
        languageOf(path),
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (!update.docChanged || update.transactions.every((transaction) => transaction.annotation(EditorState.addToHistory) === false)) return
          box.value = update.state.doc.toString()
          box.dispatchEvent(new Event("input", { bubbles: true }))
        }),
      ],
    }),
  })
  box.style.display = "none"
  return {
    sync: (text, saved) => {
      const same = view.state.doc.toString() === text
      const changes = same ? [] : [{ from: 0, to: view.state.doc.length, insert: text }]
      const effects = saved ? [setSaved.of(text.split("\n"))] : []
      if (changes.length || effects.length) view.dispatch({ changes, effects, annotations: same ? [] : EditorState.addToHistory.of(false) })
    },
    destroy: () => view.destroy(),
  }
}

window.TendEditor = { mount }
