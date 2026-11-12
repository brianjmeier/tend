import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, renderHook, renderWithClock, waitFor, within } from "../../test-support/render"
import { TransientFailure } from "../../../protocol/src/connection-state"
import { testClock } from "../../../protocol/src/test-clock"
import { useMemo } from "react"

import {
  createFakeTendClient,
  type TendArchivedSession,
  type TendSessionVerbsPort,
} from "../../../protocol/src/client"
import { ArchivePage } from "./ArchivePage"
import { useArchive } from "./use-archive"
import { boardSnapshot } from "../../../protocol/test-support/board-snapshots"

afterEach(cleanup)

const archived = (id: string, displayName: string, subtitle?: string): TendArchivedSession => ({
  stationId: "toolwrights",
  id,
  callsign: `called-${id}`,
  displayName,
  ...(subtitle === undefined ? {} : { subtitle }),
})

const sessions = (
  overrides: Partial<TendSessionVerbsPort>,
): TendSessionVerbsPort => ({
  revive: async () => {},
  restart: async () => {},
  move: async () => {},
  archive: async () => {},
  restore: async () => {},
  delete: async () => {},
  deleteArchived: async () => ({ deleted: 0, alreadyDeleting: 0, refused: [] }),
  desk: async () => {},
  pin: async () => {},
  unpin: async () => {},
  answerAsk: async () => {},
  reveal: async () => {},
  askOpen: async () => ({ url: "https://example.test/sign-in" }),
  openAsks: async () => ({ hosts: [], unreachable: [] }),
  files: { list: async () => { throw new Error("no files here") }, read: async () => { throw new Error("no files here") } },
  rename: async () => {},
  send: async () => {},
  messages: async (_id, afterRevision) => ({ messages: [], nextRevision: afterRevision }),
  archived: async () => [],
  archivedSince: async () => ({ sessions: [] }),
  ...overrides,
})

const clientWith = (sessionPort: TendSessionVerbsPort) =>
  createFakeTendClient(
    {
      status: "ready",
      settings: { appearance: "light", stationsDirectory: "/tmp/stations" },
      snapshot: boardSnapshot({ revision: 1, stations: [] }),
    },
    { sessions: sessionPort },
  )

function ArchiveHarness({ sessionPort }: { readonly sessionPort: TendSessionVerbsPort }) {
  const client = useMemo(() => clientWith(sessionPort), [sessionPort])
  const archive = useArchive(client, client.getState().snapshot, () => {})
  return (
    <ArchivePage
      surface={archive.surface}
      stations={[]}
      onRestore={archive.restore}
      onRemove={archive.remove}
      onClear={archive.clear}
      onRetry={() => void archive.read()}
    />
  )
}

function HarnessOver({ client }: { readonly client: ReturnType<typeof clientWith> }) {
  const archive = useArchive(client, client.getState().snapshot, () => {})
  return (
    <ArchivePage
      surface={archive.surface}
      stations={[]}
      onRestore={archive.restore}
      onRemove={archive.remove}
      onClear={archive.clear}
      onRetry={() => void archive.read()}
    />
  )
}

describe("the archive surface", () => {
  test("keeps an archived session subtitle in its row model", async () => {
    const { result } = renderHook(() => useArchive(clientWith(sessions({ archived: async () => [archived("s1", "Literal", "Saved detail")] })), undefined, () => {}))
    await waitFor(() => expect(result.current.surface.phase).toBe("ready"))
    expect(result.current.surface.phase === "ready" ? result.current.surface.rows[0] : undefined).toMatchObject({ kind: "session", subtitle: "Saved detail", callsign: "called-s1" })
  })
  test("a whole listing refused while a machine is away keeps loading and reads again until it answers", async () => {
    let reads = 0
    const { view, advance } = renderWithClock(
      <ArchiveHarness
        sessionPort={sessions({
          archiveListing: async () => {
            reads++
            if (reads === 1) throw new TransientFailure('The machine "dev-brian" is unreachable.')
            return { sessions: [archived("s1", "Loop backoff")], unreachable: [] }
          },
        })}
      />,
      testClock({ startsAt: 0 }),
    )
    await waitFor(() => expect(reads).toBe(1))
    await act(async () => {})
    expect(view.queryByText(/unreachable/)).toBeNull()
    await advance(1_000)
    await waitFor(() => expect(view.getByText("Loop backoff")).toBeDefined())
    expect(reads).toBe(2)
  })

  test("a whole listing still refused past the window says so", async () => {
    const { view, advance } = renderWithClock(
      <ArchiveHarness
        sessionPort={sessions({
          archiveListing: async () => { throw new TransientFailure('The machine "dev-brian" is unreachable.') },
        })}
      />,
      testClock({ startsAt: 0 }),
    )
    for (let step = 0; step < 16 && view.queryByText(/unreachable/) === null; step += 1) await advance(15_000)
    expect(view.getByText(/The machine "dev-brian" is unreachable\./)).toBeDefined()
  })

  test("restoring a session restores it, then opens it", async () => {
    const steps: string[] = []
    const client = clientWith(sessions({
      archiveListing: async () => ({ sessions: [archived("s1", "Loop backoff")], unreachable: [] }),
      restore: async (id) => { steps.push(`restore ${id}`) },
    }))
    const hook = renderHook(() => useArchive(client, client.getState().snapshot, (id) => steps.push(`open ${id}`)))
    await waitFor(() => expect(hook.result.current.surface.phase).toBe("ready"))
    const surface = hook.result.current.surface
    if (surface.phase !== "ready") throw new Error("The archive did not load.")
    act(() => hook.result.current.restore(surface.rows[0]!))
    await waitFor(() => expect(steps).toEqual(["restore s1", "open s1"]))
  })

  test("deletes one session and reads the archive again", async () => {
    const shelf = [archived("s1", "Loop backoff")]
    const deleted: string[] = []
    let reads = 0
    const view = render(
      <ArchiveHarness
        sessionPort={sessions({
          archiveListing: async () => {
            reads++
            return { sessions: [...shelf], unreachable: [] }
          },
          delete: async (id) => {
            deleted.push(id)
            shelf.splice(0, shelf.length)
          },
        })}
      />,
    )

    await waitFor(() => expect(view.getByText("Loop backoff")).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Delete" }))
    const confirm = view.getByRole("alertdialog", { name: "Loop backoff" })
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete forever" }))

    await waitFor(() => expect(view.getByText("Nothing archived")).toBeDefined())
    expect(deleted).toEqual(["s1"])
    expect(reads).toBe(2)
  })

  test("keeps unreachable machines from clear all in the ready surface", async () => {
    const shelf = [archived("s1", "Loop backoff"), archived("s2", "Ship archive")]
    let cleared = 0
    const view = render(
      <ArchiveHarness
        sessionPort={sessions({
          archiveListing: async () => ({ sessions: [...shelf], unreachable: [] }),
          deleteArchived: async () => {
            cleared++
            shelf.splice(0, shelf.length)
            return {
              deleted: 2,
              alreadyDeleting: 0,
              refused: [],
              unreachable: [{ machineId: "brian@dev-brian", detail: 'The machine "brian@dev-brian" is unreachable.' }],
            }
          },
        })}
      />,
    )

    await waitFor(() => expect(view.getByRole("button", { name: "More archive actions" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "More archive actions" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Clear all" }))
    const confirm = view.getByRole("alertdialog", { name: "Delete everything in the archive" })
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete 2 forever" }))

    await waitFor(() => expect(view.getByText("brian@dev-brian didn't answer, so its archived sessions are missing.")).toBeDefined())
    expect(view.queryByRole("alert")).toBeNull()
    expect(view.getByText("Nothing archived")).toBeDefined()
    expect(cleared).toBe(1)
  })

  test("clear all deletes the closed boards too, so nothing is left listed", async () => {
    const shelf = [archived("s1", "Loop backoff")]
    const boards = [{ sessionId: "live", boardId: "plan", name: "Plan" }]
    const deletedBoards: string[] = []
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: { appearance: "light", stationsDirectory: "/tmp/stations" },
        snapshot: { revision: 1, stations: [{ id: "toolwrights", title: "Toolwrights", sessions: [{ id: "live", callsign: "called-live", displayName: "Live", conversation: {} }] }] } as never,
      },
      {
        sessions: sessions({
          archiveListing: async () => ({ sessions: [...shelf], unreachable: [] }),
          deleteArchived: async () => {
            shelf.splice(0, shelf.length)
            return { deleted: 1, alreadyDeleting: 0, refused: [] }
          },
        }),
        boardArchive: {
          archived: async (sessionId) => boards.filter((board) => board.sessionId === sessionId),
          restore: async () => {},
          delete: async (sessionId, boardId) => {
            deletedBoards.push(`${sessionId}/${boardId}`)
            boards.splice(0, boards.length)
          },
        },
      },
    )
    const hook = renderHook(() => useArchive(client, client.getState().snapshot, () => {}))
    await waitFor(() => expect(hook.result.current.surface.phase === "ready" ? hook.result.current.surface.rows.length : 0).toBe(2))

    await act(async () => {
      hook.result.current.clear()
    })

    await waitFor(() => expect(hook.result.current.surface.phase === "ready" ? hook.result.current.surface.rows : undefined).toEqual([]))
    expect(deletedBoards).toEqual(["live/plan"])
  })

  test("clear all deletes everything it can and says, per session and board, what it could not delete", async () => {
    const shelf = [archived("s1", "Deletable"), archived("s2", "Leaving"), archived("s3", "Busy")]
    const boards = [
      { sessionId: "live", boardId: "plan", name: "Plan" },
      { sessionId: "live", boardId: "notes", name: "Notes" },
    ]
    const deletedBoards: string[] = []
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: { appearance: "light", stationsDirectory: "/tmp/stations" },
        snapshot: { revision: 1, stations: [{ id: "toolwrights", title: "Toolwrights", sessions: [{ id: "live", callsign: "called-live", displayName: "Live", conversation: {} }] }] } as never,
      },
      {
        sessions: sessions({
          archiveListing: async () => ({ sessions: [...shelf], unreachable: [] }),
          deleteArchived: async () => {
            shelf.splice(0, 2)
            return {
              deleted: 1,
              alreadyDeleting: 1,
              refused: [{ id: "s3", title: "Busy", reason: "The station \"workers\" could not release it before the delete: clone busy" }],
            }
          },
        }),
        boardArchive: {
          archived: async (sessionId) => boards.filter((board) => board.sessionId === sessionId),
          restore: async () => {},
          delete: async (sessionId, boardId) => {
            if (boardId === "plan") throw new Error("The board is still open.")
            deletedBoards.push(`${sessionId}/${boardId}`)
            boards.splice(boards.findIndex((board) => board.boardId === boardId), 1)
          },
        },
      },
    )
    const view = render(<HarnessOver client={client} />)

    await waitFor(() => expect(view.getByRole("button", { name: "More archive actions" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "More archive actions" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Clear all" }))
    const confirm = view.getByRole("alertdialog", { name: "Delete everything in the archive" })
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete 5 forever" }))

    await waitFor(() => expect(view.getByText("Deleted 2. 1 was already being deleted. 2 could not be deleted:")).toBeDefined())
    expect(view.getByText("Busy: The station \"workers\" could not release it before the delete: clone busy")).toBeDefined()
    expect(view.getByText("Plan: The board is still open.")).toBeDefined()
    expect(view.queryByRole("alert")).toBeNull()
    expect(deletedBoards).toEqual(["live/notes"])
  })

  test("prints a delete refusal as the failed surface", async () => {
    const view = render(
      <ArchiveHarness
        sessionPort={sessions({
          archiveListing: async () => ({ sessions: [archived("s1", "Loop backoff")], unreachable: [] }),
          delete: async () => {
            throw new Error("Archive it first.")
          },
        })}
      />,
    )

    await waitFor(() => expect(view.getByText("Loop backoff")).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Delete" }))
    const confirm = view.getByRole("alertdialog", { name: "Loop backoff" })
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete forever" }))

    await waitFor(() => expect(view.getByRole("alert").textContent).toContain("Archive it first."))
  })

  test("a listing already in the air cannot overwrite a failed delete", async () => {
    let hold: (() => void) | undefined
    let holding = false
    const client = clientWith(
      sessions({
        archiveListing: async () => {
          if (holding) await new Promise<void>((settle) => { hold = settle })
          return { sessions: [archived("s1", "Loop backoff")], unreachable: [] }
        },
        delete: async () => {
          throw new Error("The machine holding this session is unreachable.")
        },
      }),
    )
    const hook = renderHook(() => useArchive(client, client.getState().snapshot, () => {}))
    await waitFor(() => expect(hook.result.current.surface.phase).toBe("ready"))

    holding = true
    let reread: Promise<void> | undefined
    act(() => {
      reread = hook.result.current.read()
    })
    await waitFor(() => expect(hold).toBeDefined())

    await act(async () => {
      hook.result.current.remove({
        kind: "session",
        key: "session:s1",
        stationId: "toolwrights",
        id: "s1",
        callsign: "called-s1",
        title: "Loop backoff",
      })
      await Promise.resolve()
    })
    await waitFor(() => expect(hook.result.current.surface.phase).toBe("failed"))

    await act(async () => {
      hold?.()
      await reread
    })

    const after = hook.result.current.surface
    expect(after.phase).toBe("failed")
    expect(after.phase === "failed" ? after.message : "").toBe(
      "The machine holding this session is unreachable.",
    )
  })
})
