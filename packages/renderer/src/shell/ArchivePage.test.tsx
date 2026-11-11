
import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "../../test-support/render"

import { ArchivePage } from "./ArchivePage"
import type { ArchiveRow, ArchiveSessionRow, ArchiveSurface } from "./use-archive"

afterEach(cleanup)

const session = (id: string, title: string, callsign = `called-${id}`): ArchiveSessionRow => ({
  kind: "session",
  key: `session:${id}`,
  stationId: "toolwrights",
  id,
  callsign,
  title,
})

const board: ArchiveRow = {
  kind: "board",
  key: "board:s1:priorities",
  sessionId: "s1",
  boardId: "priorities",
  title: "Priorities",
  owner: "Loop backoff",
}

const ready = (
  rows: readonly ArchiveRow[],
): Extract<ArchiveSurface, { readonly phase: "ready" }> => ({
  phase: "ready",
  rows,
  restoring: null,
  deleting: null,
  clearing: false,
  cleared: null,
  unreachable: [],
})

const renderPage = (
  surface: ArchiveSurface,
  options: { readonly phone?: boolean } = {},
) => {
  const restored: ArchiveRow[] = []
  const removed: ArchiveRow[] = []
  let cleared = 0
  let retried = 0
  const view = render(
    <ArchivePage
      surface={surface}
      stations={[]}
      onRestore={(row) => restored.push(row)}
      onRemove={(row) => removed.push(row)}
      onClear={() => cleared++}
      onRetry={() => retried++}
      phone={options.phone}
    />,
  )
  return { view, restored, removed, cleared: () => cleared, retried: () => retried }
}

describe("the archive page", () => {
  test("a machine that did not answer says its sessions are missing and offers a retry, never an alert", () => {
    const surface: ArchiveSurface = {
      ...ready([{ ...session("s1", "worker:9f1c · Loop backoff"), subtitle: "Archived description" }]),
      unreachable: [{ machineId: "brian@dev-brian", detail: 'The machine "brian@dev-brian" is unreachable.' }],
    }
    const { view, restored, retried } = renderPage(surface)
    expect(view.getByText("Archived description")).toBeDefined()

    expect(view.queryByRole("alert")).toBeNull()
    const notice = view.getByRole("status")
    expect(notice.textContent).toContain("brian@dev-brian didn't answer, so its archived sessions are missing.")
    fireEvent.click(within(notice).getByRole("button", { name: "Retry" }))
    expect(retried()).toBe(1)
    const title = view.getByText("worker:9f1c · Loop backoff")
    const row = title.closest("[data-archive-row]")
    if (!(row instanceof HTMLElement)) throw new Error("The archived session row did not render.")
    fireEvent.click(within(row).getByRole("button", { name: "Restore" }))
    expect(restored[0]?.key).toBe("session:s1")
  })

  test("confirms a permanent session delete and cancel leaves it alone", () => {
    const { view, removed } = renderPage(ready([session("s1", "Loop backoff")]))

    fireEvent.click(view.getByRole("button", { name: "Delete" }))
    let confirm = view.getByRole("alertdialog", { name: "Loop backoff" })
    expect(within(confirm).getByRole("button", { name: "Delete forever" })).toBeDefined()
    fireEvent.click(within(confirm).getByRole("button", { name: "Cancel" }))
    expect(removed).toEqual([])
    expect(view.queryByRole("alertdialog")).toBeNull()

    fireEvent.click(view.getByRole("button", { name: "Delete" }))
    confirm = view.getByRole("alertdialog", { name: "Loop backoff" })
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete forever" }))
    expect(removed.map((row) => row.key)).toEqual(["session:s1"])
  })

  test("confirms clear all with every archived row, closed boards included", () => {
    const { view, cleared } = renderPage(
      ready([session("s1", "Loop backoff"), board, session("s2", "Ship archive")]),
    )

    expect(view.queryByRole("button", { name: "Clear all" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "More archive actions" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Clear all" }))
    const confirm = view.getByRole("alertdialog", { name: "Delete everything in the archive" })
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete 3 forever" }))
    expect(cleared()).toBe(1)
  })

  test("a closed board deletes on its own confirmation", () => {
    const { view, removed } = renderPage(ready([board]))

    fireEvent.click(view.getByRole("button", { name: "Delete" }))
    const confirm = view.getByRole("alertdialog", { name: "Priorities" })
    expect(confirm.textContent).toContain("closed board")
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete forever" }))
    expect(removed).toEqual([board])
  })

  test("hides clear all when the archive is empty", () => {
    const { view } = renderPage(ready([]))

    expect(view.getByText("Nothing archived")).toBeDefined()
    expect(view.queryByRole("button", { name: "More archive actions" })).toBeNull()
  })

  test("disables clear all while a delete or clear is in flight", () => {
    for (const surface of [
      { ...ready([session("s1", "Loop backoff")]), deleting: "session:s1" },
      { ...ready([session("s1", "Loop backoff")]), clearing: true },
    ]) {
      const { view } = renderPage(surface)
      const clearAll = view.getByRole("button", { name: "More archive actions" })
      if (!(clearAll instanceof HTMLElement)) {
        throw new Error("The clear-all button did not render.")
      }
      expect(clearAll.hasAttribute("disabled")).toBe(true)
      view.unmount()
    }
  })

  test("uses the same delete confirmation on the phone", () => {
    const { view } = renderPage(ready([session("s1", "Loop backoff")]), { phone: true })

    fireEvent.click(view.getByRole("button", { name: "Delete" }))
    const confirm = view.getByRole("alertdialog", { name: "Loop backoff" })
    expect(within(confirm).getByRole("button", { name: "Delete forever" })).toBeDefined()
  })

  describe("rows", () => {
    const HOUR = 3_600_000
    const at = (hoursAgo: number) => new Date(-hoursAgo * HOUR).toISOString()
    const workers = { id: "workers", title: "Workers" } as unknown as Parameters<typeof ArchivePage>[0]["stations"][number]
    const renderRows = (rows: readonly ArchiveRow[]) => {
      const restored: ArchiveRow[] = []
      const removed: ArchiveRow[] = []
      const view = render(
        <ArchivePage surface={ready(rows)} stations={[workers]} onRestore={(row) => restored.push(row)} onRemove={(row) => removed.push(row)} onClear={() => {}} onRetry={() => {}} />,
      )
      const order = () => [...view.container.querySelectorAll("[data-archive-row]")].map((row) => row.getAttribute("data-archive-row"))
      return { view, restored, removed, order }
    }
    const older = { ...session("old", "Older one", "older-owl"), archivedAt: at(5) }
    const newer = { ...session("new", "Newer one", "newer-newt"), archivedAt: at(1) }
    const unknown = session("unknown", "Before the clock")

    test("newest archived first within a station", () => {
      expect(renderRows([unknown, older, newer]).order()).toEqual(["session:new", "session:old", "session:unknown"])
    })

    test("a row shows its name, its machine, when it was archived and by whom", () => {
      const { view } = renderRows([
        { ...session("s1", "Spec RBAC", "tawny-puma"), stationId: "workers", machine: "mini", archivedAt: at(3), archivedBy: { kind: "person" } },
        { ...session("s2", "Cleanup", "silver-mole"), stationId: "workers", machine: "local", archivedAt: at(26), archivedBy: { kind: "station", stationId: "workers" } },
        { ...session("s3", "Done", "brisk-hare"), stationId: "workers", archivedAt: at(1), archivedBy: { kind: "itself" } },
      ])
      const meta = (key: string) => view.container.querySelector(`[data-archive-row="${key}"] [data-archive-meta]`)?.textContent
      expect(meta("session:s1")).toBe("tawny-puma · mini · archived 3h ago by you")
      expect(meta("session:s2")).toBe("silver-mole · archived 1d ago by Workers")
      expect(meta("session:s3")).toBe("brisk-hare · archived 1h ago by itself")
    })

    test("an older archive without a time says only its name", () => {
      const { view } = renderRows([unknown])
      expect(view.container.querySelector("[data-archive-meta]")?.textContent).toBe("called-unknown")
    })

    test("arrows move the selection and Enter restores the selected row", () => {
      const { view, restored } = renderRows([older, newer])
      const list = view.getByRole("listbox", { name: "Archived" })
      expect(view.container.querySelector('[aria-selected="true"]')?.getAttribute("data-archive-row")).toBe("session:new")
      fireEvent.keyDown(list, { key: "ArrowDown" })
      expect(view.container.querySelector('[aria-selected="true"]')?.getAttribute("data-archive-row")).toBe("session:old")
      fireEvent.keyDown(list, { key: "Enter" })
      expect(restored.map((row) => row.key)).toEqual(["session:old"])
    })

    test("Enter in the search restores the first match", () => {
      const { view, restored } = renderRows([older, newer])
      const search = view.getByRole("textbox", { name: "Search the archive" })
      fireEvent.input(search, { target: { value: "older" } })
      fireEvent.keyDown(search, { key: "Enter" })
      expect(restored.map((row) => row.key)).toEqual(["session:old"])
    })

    test("⌘⌫ asks to delete the selected row", () => {
      const { view, removed } = renderRows([older, newer])
      fireEvent.keyDown(view.getByRole("listbox", { name: "Archived" }), { key: "Backspace", metaKey: true })
      const confirm = view.getByRole("alertdialog", { name: "Newer one" })
      fireEvent.click(within(confirm).getByRole("button", { name: "Delete forever" }))
      expect(removed.map((row) => row.key)).toEqual(["session:new"])
    })

    test("the selected row shows its actions without a hover", () => {
      const { view } = renderRows([older, newer])
      const selected = view.container.querySelector('[aria-selected="true"]') as HTMLElement
      expect(within(selected).getByRole("button", { name: "Restore" }).closest("[data-archive-actions]")?.getAttribute("data-shown")).toBe("")
    })
  })

  describe("search", () => {
    const rows = [
      { ...session("sess-aa42b512-ae8b", "Spec and shape Access Management RBAC project", "tawny-puma"), subtitle: "Waiting on the roles matrix" },
      session("sess-bb11c222-0001", "Tawny puma notes for the RBAC review", "silver-mole"),
      session("sess-cc33d444-0002", "Loop backoff", "tawny-pumas"),
      board,
    ]
    const search = (query: string) => {
      const { view } = renderPage(ready(rows))
      fireEvent.input(view.getByRole("textbox", { name: "Search the archive" }), { target: { value: query } })
      return [...view.container.querySelectorAll("[data-archive-row]")].map((row) => row.getAttribute("data-archive-row"))
    }

    test("a session's exact name shows only that session", () => {
      expect(search("tawny-puma")).toEqual(["session:sess-aa42b512-ae8b"])
    })

    test("a session's exact id shows only that session", () => {
      expect(search("sess-aa42b512-ae8b")).toEqual(["session:sess-aa42b512-ae8b"])
    })

    test("a title word still finds it", () => {
      expect(search("RBAC")).toEqual(["session:sess-aa42b512-ae8b", "session:sess-bb11c222-0001"])
    })

    test("a subtitle word finds it", () => {
      expect(search("matrix")).toEqual(["session:sess-aa42b512-ae8b"])
    })

    test("a closed board is found by its owner, after a session whose title matches", () => {
      expect(search("backoff")).toEqual(["session:sess-cc33d444-0002", "board:s1:priorities"])
    })

    test("each session row shows its name quietly", () => {
      const { view } = renderPage(ready(rows))
      expect(view.getByText("tawny-puma")).toBeDefined()
    })
  })
})
