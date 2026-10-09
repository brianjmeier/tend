import { describe, expect, test } from "bun:test"

import { attachedFileLine, sentMessageOf, submittedWords, withAttachmentManifest } from "./conversation-pages"

const notes = { name: "notes.txt", mimeType: "text/plain", sizeBytes: 3, path: "/files/notes.txt", note: null }
const board = {
  name: "tend-board-state.txt",
  mimeType: "text/plain",
  sizeBytes: 8000,
  path: "/files/board.txt",
  note: "The Board state snapshot. Read the complete file before acting on the Board.",
}

describe("the attachment manifest", () => {
  test("a file's line names it and where it is saved, with its note after the path", () => {
    expect(attachedFileLine(notes)).toBe('[Attached file "notes.txt" (text/plain, 3 bytes) is saved at: /files/notes.txt]')
    expect(attachedFileLine(board)).toBe(
      '[Attached file "tend-board-state.txt" (text/plain, 8000 bytes) is saved at: /files/board.txt] The Board state snapshot. Read the complete file before acting on the Board.',
    )
  })

  test("the manifest follows the words after a blank line, and stands alone without words", () => {
    expect(withAttachmentManifest("look", [attachedFileLine(notes)])).toBe(`look\n\n[tend attachments]\n${attachedFileLine(notes)}`)
    expect(withAttachmentManifest("", [attachedFileLine(notes)])).toBe(`[tend attachments]\n${attachedFileLine(notes)}`)
    expect(withAttachmentManifest("look", [])).toBe("look")
  })

  test("the submitted words are what came before the manifest", () => {
    expect(submittedWords(withAttachmentManifest("review this", [attachedFileLine(board)]))).toBe("review this")
    expect(submittedWords("review this")).toBeUndefined()
  })
})

describe("a sent message comes apart into the person's words, Tend's blocks and the files", () => {
  test("plain words carry nothing else", () => {
    expect(sentMessageOf("just words")).toEqual({ words: "just words", blocks: [], files: [] })
  })

  test("the manifest's files come out in the order sent and their notes stay out of the words", () => {
    const text = withAttachmentManifest("review this", [attachedFileLine(notes), attachedFileLine(board)])
    expect(sentMessageOf(text)).toEqual({
      words: "review this",
      blocks: [],
      files: [{ name: "notes.txt" }, { name: "tend-board-state.txt" }],
    })
  })

  test("blocks come apart in the order they rode, before the manifest", () => {
    const text = withAttachmentManifest(
      [
        "soften 2 to a concern",
        "",
        "[tend selection]",
        "#3237 finding 2 · major · registry.ts:58 — Dependency lookups fall back.",
        "",
        "[tend board]",
        "board pipeline @2 unchanged",
      ].join("\n"),
      [attachedFileLine(notes)],
    )
    expect(sentMessageOf(text)).toEqual({
      words: "soften 2 to a concern",
      blocks: [
        { name: "selection", text: "[tend selection]\n#3237 finding 2 · major · registry.ts:58 — Dependency lookups fall back." },
        { name: "board", text: "[tend board]\nboard pipeline @2 unchanged" },
      ],
      files: [{ name: "notes.txt" }],
    })
  })

  test("a block alone has no words; a header inside the words is the person's own", () => {
    expect(sentMessageOf("[tend board]\nboard p @1").words).toBe("")
    expect(sentMessageOf("what does [tend board]\nmean?")).toEqual({ words: "what does [tend board]\nmean?", blocks: [], files: [] })
  })

  test("a manifest alone has no words", () => {
    expect(sentMessageOf(withAttachmentManifest("", [attachedFileLine(notes)]))).toEqual({ words: "", blocks: [], files: [{ name: "notes.txt" }] })
  })

  test("a message recorded before notes drops either Board sentence Tend wrote before its manifest", () => {
    const manifest = `[tend attachments]\n[Attached file "tend-board-state.txt" (text/plain, 8000 bytes) is saved at: /files/board.txt]`
    expect(sentMessageOf(`review this\n\nThe Board state snapshot is attached in tend-board-state.txt. Read the complete file before acting on the Board.\n\n${manifest}`)).toEqual({
      words: "review this",
      blocks: [],
      files: [{ name: "tend-board-state.txt" }],
    })
    expect(sentMessageOf(`again\n\n[tend selection]\nrow 3\n\nThe Board changes is attached in tend-board-state.txt. Read the complete file before acting on the Board.\n\n${manifest}`)).toEqual({
      words: "again",
      blocks: [{ name: "selection", text: "[tend selection]\nrow 3" }],
      files: [{ name: "tend-board-state.txt" }],
    })
    expect(sentMessageOf(`\n\nThe Board state snapshot is attached in tend-board-state.txt. Read the complete file before acting on the Board.\n\n${manifest}`).words).toBe("")
  })

  test("words that merely mention the Board, or carry the sentence without a manifest, stay whole", () => {
    const sentence = "The Board state snapshot is attached in tend-board-state.txt. Read the complete file before acting on the Board."
    expect(sentMessageOf(`why did you write "${sentence}"?\n\n[tend attachments]\n${attachedFileLine(notes)}`).words).toBe(`why did you write "${sentence}"?`)
    expect(sentMessageOf(`look\n\n${sentence}`).words).toBe(`look\n\n${sentence}`)
    expect(sentMessageOf(`look\n\n${sentence} Thanks.\n\n[tend attachments]\n${attachedFileLine(notes)}`).words).toBe(`look\n\n${sentence} Thanks.`)
  })

  test("a manifest line that does not name a file adds no file", () => {
    expect(sentMessageOf("read this\n\n[tend attachments]\n[Attached file notes.txt]")).toEqual({ words: "read this", blocks: [], files: [] })
  })
})
