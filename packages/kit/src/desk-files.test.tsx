import "../../renderer/test-support/test-dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, renderOnIO, waitFor } from "../../renderer/test-support/render"
import type { SessionFileReading, SessionFolderListing } from "../../protocol/src/session-files"
import { DeskFiles, FILES_REFRESH_MS, type DeskFilesPort, type FileShowing } from "./desk-files"

afterEach(cleanup)

const ROOT = "/home/me/work"

/** A working folder held in memory: each file is its text, or bytes when it
 *  is not text; a write bumps the file's stamp as a disk would. */
const folderOf = (initial: Record<string, string | Uint8Array>) => {
  const files = new Map(Object.entries(initial))
  const stamps = new Map([...files.keys()].map((path) => [path, 1]))
  const reads: string[] = []
  const editor: { path: string; line: number | null }[] = []
  const foldersIn = (path: string) => {
    const prefix = path === "" ? "" : `${path}/`
    const below = [...files.keys()].filter((file) => file.startsWith(prefix)).map((file) => file.slice(prefix.length))
    return below
  }
  const port: DeskFilesPort = {
    list: async (path): Promise<SessionFolderListing> => {
      reads.push(`list ${path}`)
      const below = foldersIn(path)
      if (below.length === 0 && path !== "") return { kind: "missing", root: ROOT, path }
      const names = new Map<string, "folder" | "file">()
      for (const rest of below) {
        const [head, ...tail] = rest.split("/")
        names.set(head!, tail.length > 0 ? "folder" : names.get(head!) ?? "file")
      }
      const entries = [...names].map(([name, kind]) => ({ name, kind })).sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "folder" ? -1 : 1))
      return { kind: "folder", root: ROOT, path, entries, omitted: 0 }
    },
    read: async (path, known): Promise<SessionFileReading> => {
      reads.push(path)
      const held = files.get(path)
      if (held === undefined) return { kind: "missing", root: ROOT, path }
      const stamp = { size: held.length, modifiedMs: stamps.get(path)! }
      if (known !== null && known.modifiedMs === stamp.modifiedMs && known.size === stamp.size) return { kind: "unchanged", root: ROOT, path }
      return typeof held === "string" ? { kind: "text", root: ROOT, path, text: held, stamp } : { kind: "binary", root: ROOT, path, stamp }
    },
    openInEditor: (path, line) => { editor.push({ path, line }) },
  }
  return {
    port,
    reads,
    editor,
    write: (path: string, text: string) => {
      files.set(path, text)
      stamps.set(path, (stamps.get(path) ?? 0) + 1)
    },
    remove: (path: string) => { files.delete(path) },
  }
}

const explorer = (port: DeskFilesPort, { watching = true, showing = null }: { watching?: boolean; showing?: FileShowing | null } = {}) => {
  const rendered = renderOnIO(<DeskFiles files={port} watching={watching} revision={0} showing={showing} />)
  return { ...rendered, rerender: (next: { watching?: boolean; revision?: number; showing?: FileShowing | null }) =>
    rendered.view.rerender(<DeskFiles files={port} watching={next.watching ?? watching} revision={next.revision ?? 0} showing={next.showing ?? showing} />) }
}

const row = (view: ReturnType<typeof renderOnIO>["view"], path: string) => {
  const found = view.container.querySelector(`[data-file-row="${path}"]`)
  if (found === null) throw new Error(`no row for ${path}`)
  return found
}

test("the tree opens on the working folder, a folder expands, and a file opens to read with its lines numbered", async () => {
  const work = folderOf({ "README.md": "# Work\n", "src/app.ts": "const a = 1\nconst b = 2\n", "src/lib/util.ts": "export {}\n" })
  const { view } = explorer(work.port)
  await waitFor(() => expect(view.getByRole("treeitem", { name: "src" })).toBeDefined())
  expect(view.getByText("work")).toBeDefined()
  expect(view.getByRole("treeitem", { name: "src" }).getAttribute("aria-expanded")).toBe("false")
  fireEvent.click(row(view, "src"))
  await waitFor(() => expect(view.getByRole("treeitem", { name: "app.ts" })).toBeDefined())
  expect(view.getByRole("treeitem", { name: "lib" })).toBeDefined()
  fireEvent.click(row(view, "src/app.ts"))
  await waitFor(() => expect(view.container.querySelector('[data-file-open="src/app.ts"]')).not.toBeNull())
  expect(view.container.querySelector("[data-file-open] code")?.textContent).toBe("const a = 1\nconst b = 2\n")
  expect(view.container.querySelector('[data-file-open] pre[aria-hidden="true"]')?.textContent).toBe("1\n2")
  fireEvent.click(view.getByRole("button", { name: "Back to the files" }))
  expect(view.getByRole("treeitem", { name: "app.ts" })).toBeDefined()
})

test("while watching, a changed file, a new file and a removed file all show without anyone asking", async () => {
  const work = folderOf({ "src/app.ts": "one\n" })
  const { view, advance } = explorer(work.port)
  await waitFor(() => expect(view.getByRole("treeitem", { name: "src" })).toBeDefined())
  fireEvent.click(row(view, "src"))
  await waitFor(() => expect(view.getByRole("treeitem", { name: "app.ts" })).toBeDefined())
  work.write("src/new.ts", "fresh\n")
  await advance(FILES_REFRESH_MS)
  await waitFor(() => expect(view.getByRole("treeitem", { name: "new.ts" })).toBeDefined())
  fireEvent.click(row(view, "src/app.ts"))
  await waitFor(() => expect(view.container.querySelector("[data-file-open] code")?.textContent).toBe("one\n"))
  work.write("src/app.ts", "two\n")
  await advance(FILES_REFRESH_MS)
  await waitFor(() => expect(view.container.querySelector("[data-file-open] code")?.textContent).toBe("two\n"))
  work.remove("src/app.ts")
  await advance(FILES_REFRESH_MS)
  await waitFor(() => expect(view.getByText("This file was removed")).toBeDefined())
})

test("an untouched open file is not sent again, and nothing is read while the region is tucked", async () => {
  const work = folderOf({ "a.ts": "a\n" })
  const { view, advance, rerender } = explorer(work.port)
  await waitFor(() => expect(view.getByRole("treeitem", { name: "a.ts" })).toBeDefined())
  fireEvent.click(row(view, "a.ts"))
  await waitFor(() => expect(view.container.querySelector("[data-file-open]")).not.toBeNull())
  rerender({ watching: false })
  const before = work.reads.length
  work.write("a.ts", "b\n")
  await advance(FILES_REFRESH_MS * 3)
  expect(work.reads.length).toBe(before)
  expect(view.container.querySelector("[data-file-open] code")?.textContent).toBe("a\n")
  rerender({ watching: true })
  await waitFor(() => expect(view.container.querySelector("[data-file-open] code")?.textContent).toBe("b\n"))
})

test("a removed open folder closes in the tree", async () => {
  const work = folderOf({ "keep.ts": "", "old/one.ts": "" })
  const { view, advance } = explorer(work.port)
  await waitFor(() => expect(view.getByRole("treeitem", { name: "old" })).toBeDefined())
  fireEvent.click(row(view, "old"))
  await waitFor(() => expect(view.getByRole("treeitem", { name: "one.ts" })).toBeDefined())
  work.remove("old/one.ts")
  await advance(FILES_REFRESH_MS)
  await waitFor(() => expect(view.queryByRole("treeitem", { name: "old" })).toBeNull())
  expect(view.getByRole("treeitem", { name: "keep.ts" })).toBeDefined()
})

test("a file shown by nonce opens with its folders expanded and its line marked, and opens in the editor at that line", async () => {
  const work = folderOf({ "src/deep/x.ts": Array.from({ length: 40 }, (_, index) => `line ${index + 1}`).join("\n") })
  const { view, rerender } = explorer(work.port, { showing: { nonce: 1, path: "src/deep/x.ts", line: 12 } })
  await waitFor(() => expect(view.container.querySelector('[data-file-open="src/deep/x.ts"]')).not.toBeNull())
  expect(view.container.querySelector("[data-file-line]")?.getAttribute("data-file-line")).toBe("12")
  fireEvent.click(view.getByRole("button", { name: "Open in editor" }))
  expect(work.editor).toEqual([{ path: `${ROOT}/src/deep/x.ts`, line: 12 }])
  fireEvent.click(view.getByRole("button", { name: "Back to the files" }))
  expect(view.getByRole("treeitem", { name: "deep" }).getAttribute("aria-expanded")).toBe("true")
  rerender({ showing: { nonce: 1, path: "src/deep/x.ts", line: 12 } })
  expect(view.container.querySelector("[data-file-open]")).toBeNull()
})

test("a file that is not text says so with its size", async () => {
  const work = folderOf({ "logo.png": new Uint8Array(2048) })
  const { view } = explorer(work.port)
  await waitFor(() => expect(view.getByRole("treeitem", { name: "logo.png" })).toBeDefined())
  fireEvent.click(row(view, "logo.png"))
  await waitFor(() => expect(view.getByText("Not text · 2.0 KB")).toBeDefined())
})

test("a refusal from the machine stands in words where the tree would be", async () => {
  const work = folderOf({})
  const port: DeskFilesPort = { ...work.port, list: async () => { throw new Error("The session's working folder /gone is gone.") } }
  const { view } = explorer(port)
  await waitFor(() => expect(view.getByRole("alert").textContent).toBe("The session's working folder /gone is gone."))
  await act(async () => {})
})

test("a moving conversation reads nothing while the region is tucked", async () => {
  const work = folderOf({ "a.ts": "a\n" })
  const { view, rerender } = explorer(work.port, { watching: false })
  await waitFor(() => expect(view.getByRole("treeitem", { name: "a.ts" })).toBeDefined())
  const before = work.reads.length
  rerender({ watching: false, revision: 5 })
  await act(async () => {})
  expect(work.reads.length).toBe(before)
})

test("tucking the region while a read is on its way stops the reading for good", async () => {
  const work = folderOf({ "a.ts": "a\n" })
  const waiting: (() => void)[] = []
  const release = () => { for (const next of waiting.splice(0)) next() }
  let asked = 0
  const slow: DeskFilesPort = { ...work.port, list: (path) => { asked += 1; return new Promise((resolve) => { waiting.push(() => resolve(work.port.list(path))) }) } }
  const { advance, rerender } = explorer(slow)
  await act(async () => { release() })
  await advance(FILES_REFRESH_MS)
  rerender({ watching: false })
  await act(async () => { release() })
  const before = asked
  await advance(FILES_REFRESH_MS * 3)
  await act(async () => { release() })
  await advance(FILES_REFRESH_MS * 3)
  expect(asked).toBe(before)
})
