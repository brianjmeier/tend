import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, renderHook, waitFor } from "../../test-support/render"
import { testClock } from "../../../protocol/src/test-clock"
import { TimersContext } from "../../../kit/src/clock"

import type { DownloadRecord } from "../../../protocol/src/given-files"
import { installMachineFileLinkPort, type MachineFileLinkTarget } from "../platform/machine-file-links"
import { DownloadsShelf, DownloadsList, FileCard, DOWNLOADS_BUSY_POLL_MS, useDownloadsFeed, type DownloadsView } from "./downloads"
import { Entry } from "./Transcript"

afterEach(() => {
  cleanup()
  installMachineFileLinkPort(undefined)
})

const record = (change: Partial<DownloadRecord> = {}): DownloadRecord => ({
  id: "d1", give: "g1", machine: "dev-brian", session: "sess-keen", callsign: "keen-zebra", name: "paraquat-poc-summary.xlsx",
  label: "POC summary", bytes: 4 * 1024 * 1024, doneBytes: 1024 * 1024, state: "downloading", cause: null, path: null, at: 1, ...change,
})

const viewOf = (records: readonly DownloadRecord[], canAct = true) => {
  const pressed: string[] = []
  const view: DownloadsView = {
    records,
    canAct,
    open: (held) => { pressed.push(`open ${held.id}`) },
    again: (held) => { pressed.push(`again ${held.id}`) },
    retry: (held) => { pressed.push(`retry ${held.id}`) },
  }
  return { view, pressed }
}

describe("a given file's card", () => {
  test("while downloading it shows name, label, size and a progress bar, and no presses", () => {
    const { view } = viewOf([])
    const card = render(<FileCard record={record()} view={view} />)
    expect(card.getByText("paraquat-poc-summary.xlsx")).toBeDefined()
    expect(card.getByText("POC summary")).toBeDefined()
    expect(card.getByText("1.0 MB of 4.0 MB")).toBeDefined()
    expect(card.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("25")
    expect(card.queryAllByRole("button")).toHaveLength(0)
  })

  test("when done it says where it landed and offers Open and Download again", () => {
    const { view, pressed } = viewOf([])
    const card = render(<FileCard record={record({ state: "done", doneBytes: 4 * 1024 * 1024, path: "/Users/b/Downloads/Tend/keen-zebra/paraquat-poc-summary.xlsx" })} view={view} />)
    expect(card.getByText("4.0 MB · in Downloads/Tend/keen-zebra")).toBeDefined()
    expect(card.queryByRole("progressbar")).toBeNull()
    fireEvent.click(card.getByText("Open"))
    fireEvent.click(card.getByText("Download again"))
    expect(pressed).toEqual(["open d1", "again d1"])
  })

  test("when failed it names the cause and offers Retry", () => {
    const { view, pressed } = viewOf([])
    const card = render(<FileCard record={record({ state: "failed", doneBytes: 0, cause: "The machine channel to dev-brian closed." })} view={view} />)
    expect(card.getByText("Failed: The machine channel to dev-brian closed.")).toBeDefined()
    fireEvent.click(card.getByText("Retry"))
    expect(pressed).toEqual(["retry d1"])
  })

  test("the phone shows the same list read-only", () => {
    const { view } = viewOf([record({ state: "done", path: "/x/a.xlsx" }), record({ id: "d2", state: "failed", cause: "gone" })], false)
    const list = render(<DownloadsList sessionId="sess-keen" view={view} />)
    expect(list.getAllByText("paraquat-poc-summary.xlsx")).toHaveLength(2)
    expect(list.queryAllByRole("button")).toHaveLength(0)
  })

  test("the Downloads list holds only that session's files", () => {
    const { view } = viewOf([record(), record({ id: "d2", session: "sess-other", name: "other.csv" })])
    const list = render(<DownloadsList sessionId="sess-keen" view={view} />)
    expect(list.queryByText("other.csv")).toBeNull()
    expect(list.getByText("paraquat-poc-summary.xlsx")).toBeDefined()
  })
})

describe("files.give in the session's chat", () => {
  test("shows the file card of its download, whatever program spelled the call", () => {
    const { view } = viewOf([record({ state: "done", doneBytes: 4 * 1024 * 1024, path: "/x/paraquat-poc-summary.xlsx" })])
    const chat = render(
      <DownloadsShelf.Provider value={view}>
        <Entry entry={{ kind: "assistant", key: "a", textParts: [], thinkingParts: [], aborted: false, errorMessage: null, tools: [{
          toolCallId: "t", toolName: "mcp__tend__files_give", args: { path: "/tmp/paraquat-xlsx/paraquat-poc-summary.xlsx" }, partial: null,
          resultText: null, resultContent: [{ type: "text", text: JSON.stringify({ id: "g1", name: "paraquat-poc-summary.xlsx", bytes: 4 * 1024 * 1024 }) }],
          details: null, isError: false, done: true, omitted: null, content: null,
        }] }} />
      </DownloadsShelf.Provider>,
    )
    expect(chat.container.querySelector('[data-download="done"]')).not.toBeNull()
    expect(chat.getByText("Download again")).toBeDefined()
  })
})

describe("Open reveals the file's folder through the open-outside adapter", () => {
  test("it opens the folder on this computer", () => {
    const opened: MachineFileLinkTarget[] = []
    installMachineFileLinkPort({ open: async (target) => { opened.push(target) } })
    const timers = { now: () => 0, setTimeout: () => 0, clearTimeout: () => {} }
    const hook = renderHook(() => useDownloadsFeed({ list: async () => ({ downloads: [] }), retry: async () => record(), again: async () => record() }, { canAct: true, changes: () => () => {}, onRefusal: () => {} }), {
      wrapper: ({ children }) => <TimersContext.Provider value={timers}>{children}</TimersContext.Provider>,
    })
    hook.result.current.open(record({ state: "done", path: "/Users/b/Downloads/Tend/keen-zebra/a.xlsx" }))
    expect(opened).toEqual([{ machine: "local", path: "/Users/b/Downloads/Tend/keen-zebra" }])
  })
})

describe("the downloads feed", () => {
  test("reads when the board changes, polls only while a download moves, and arms nothing once all are still", async () => {
    const clock = testClock({ startsAt: 0 })
    let answer: readonly DownloadRecord[] = []
    let reads = 0
    let changed = () => {}
    const hook = renderHook(() => useDownloadsFeed({ list: async () => { reads += 1; return { downloads: answer } }, retry: async () => record(), again: async () => record() },
      { canAct: true, changes: (listener) => { changed = listener; return () => {} }, onRefusal: () => {} }), {
      wrapper: ({ children }) => <TimersContext.Provider value={{ now: clock.now, ...clock.timers }}>{children}</TimersContext.Provider>,
    })
    await waitFor(() => expect(reads).toBe(1))
    expect(clock.pending()).toEqual([])
    answer = [record()]
    await act(async () => { changed() })
    await waitFor(() => expect(hook.result.current.records).toHaveLength(1))
    expect(clock.pending()).toEqual([DOWNLOADS_BUSY_POLL_MS])
    answer = [record({ state: "done", doneBytes: record().bytes, path: "/x/a" })]
    await act(async () => { await clock.advance(DOWNLOADS_BUSY_POLL_MS) })
    await waitFor(() => expect(hook.result.current.records[0]?.state).toBe("done"))
    expect(clock.pending()).toEqual([])
  })
})
