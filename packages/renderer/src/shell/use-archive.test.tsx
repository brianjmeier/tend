import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, renderHook, waitFor, within } from "@testing-library/react"
import { useMemo } from "react"

import {
  createFakeTendClient,
  type TendArchivedSession,
  type TendSessionVerbsPort,
} from "../../../protocol/src/client"
import { ArchivePage } from "./ArchivePage"
import { useArchive } from "./use-archive"

afterEach(cleanup)

const archived = (id: string, displayName: string, subtitle?: string): TendArchivedSession => ({
  contextId: "toolwrights",
  id,
  displayName,
  ...(subtitle === undefined ? {} : { subtitle }),
})

const sessions = (
  overrides: Partial<TendSessionVerbsPort>,
): TendSessionVerbsPort => ({
  kill: async () => {},
  revive: async () => {},
  move: async () => {},
  archive: async () => {},
  restore: async () => {},
  delete: async () => {},
  deleteArchived: async () => ({ deleted: 0, skipped: 0 }),
  desk: async () => {},
  rename: async () => {},
  send: async () => {},
  messages: async (_id, afterRevision) => ({ messages: [], nextRevision: afterRevision }),
  archived: async () => [],
  ...overrides,
})

const clientWith = (sessionPort: TendSessionVerbsPort) =>
  createFakeTendClient(
    {
      status: "ready",
      settings: { appearance: "light", contextsDirectory: "/tmp/contexts" },
      snapshot: { revision: 1, contexts: [] },
    },
    { sessions: sessionPort },
  )

function ArchiveHarness({ sessionPort }: { readonly sessionPort: TendSessionVerbsPort }) {
  const client = useMemo(() => clientWith(sessionPort), [sessionPort])
  const archive = useArchive(client, client.getState().snapshot)
  return (
    <ArchivePage
      surface={archive.surface}
      contexts={[]}
      onRestore={archive.restore}
      onRemove={archive.remove}
      onClear={archive.clear}
      onRetry={() => void archive.read()}
    />
  )
}

describe("the archive surface", () => {
  test("keeps an archived session subtitle in its row model", async () => {
    const { result } = renderHook(() => useArchive(clientWith(sessions({ archived: async () => [archived("s1", "Literal", "Saved detail")] })), undefined))
    await waitFor(() => expect(result.current.surface.phase).toBe("ready"))
    expect(result.current.surface.phase === "ready" ? result.current.surface.rows[0] : undefined).toMatchObject({ kind: "session", subtitle: "Saved detail" })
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
              skipped: 0,
              unreachable: [{ machineId: "brian@dev-brian", detail: 'The machine "brian@dev-brian" is unreachable.' }],
            }
          },
        })}
      />,
    )

    await waitFor(() => expect(view.getByRole("button", { name: "Clear all" })).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Clear all" }))
    const confirm = view.getByRole("alertdialog", { name: "Delete every archived session" })
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete 2 forever" }))

    await waitFor(() => expect(view.getByRole("alert").textContent).toContain("brian@dev-brian"))
    expect(view.getByText("Nothing archived")).toBeDefined()
    expect(cleared).toBe(1)
  })

  test("prints a delete refusal as the failed surface", async () => {
    const view = render(
      <ArchiveHarness
        sessionPort={sessions({
          archiveListing: async () => ({ sessions: [archived("s1", "Loop backoff")], unreachable: [] }),
          delete: async () => {
            throw new Error("Archive it first, or kill it.")
          },
        })}
      />,
    )

    await waitFor(() => expect(view.getByText("Loop backoff")).toBeDefined())
    fireEvent.click(view.getByRole("button", { name: "Delete" }))
    const confirm = view.getByRole("alertdialog", { name: "Loop backoff" })
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete forever" }))

    await waitFor(() => expect(view.getByRole("alert").textContent).toContain("Archive it first, or kill it."))
  })

  /* Ledger 300 (5): the stamp is what decides which listing may paint. A
     refusal claims one too, so a listing that was already in the air when
     the delete failed cannot land on top of its sentence with a clean
     "ready" and leave the person with no idea the delete refused. */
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
    const hook = renderHook(() => useArchive(client, client.getState().snapshot))
    await waitFor(() => expect(hook.result.current.surface.phase).toBe("ready"))

    /* A reread starts — the shell's own, off a snapshot that just changed. */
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
        contextId: "toolwrights",
        id: "s1",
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
