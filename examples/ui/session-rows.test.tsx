import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../packages/renderer/test-support/render"
import { TendViewProvider, type TendBoardStation } from "tend/kit"

import { nestLive, SessionRows, stateOf } from "./session-rows"

afterEach(cleanup)

type Session = TendBoardStation["sessions"][number]
const session = (id: string, parentId?: string, alive = true): Session => ({
  id, callsign: `called-${id}`, identityRevision: 0, displayName: id, alive, machine: "local", terminal: "zellij",
  mail: { revision: 0, count: 0 }, card: { station: null, agent: null },
  ...(parentId === undefined ? {} : { parentId }),
})

test("a session whose turn ended in an error reads broken, never settled", () => {
  const conversation = (status: "idle" | "failed") => ({ program: "pi", status, revision: 2, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } })
  expect(stateOf({ ...session("ok"), conversation: conversation("idle") })).toBe("settled")
  expect(stateOf({ ...session("failed"), conversation: conversation("failed") })).toBe("broken")
})

for (const precomputed of [false, true]) {
  describe(`session rows with ${precomputed ? "precomputed" : "local"} nesting`, () => {
    const mount = (sessions: readonly Session[]) => {
      const opened: string[] = []
      const station: TendBoardStation = {
        id: "demo", title: "Demo", updatedRevision: 0, draw: null,
        view: null, frame: null, sessions,
      }
      const nested = nestLive(sessions)
      const view = render(
        <TendViewProvider runtime={{ station, titleId: "demo-title", now: 0 }}>
          <SessionRows
            sessions={precomputed ? nested.top : sessions}
            {...(precomputed ? { inside: nested.inside } : {})}
            stage={{ key: null, open: () => {}, close: () => {}, openSession: (id) => { opened.push(id) } }}
          />
        </TendViewProvider>,
      )
      return { view, opened }
    }

    test("all generations and their session actions survive", () => {
      const { view, opened } = mount([
        session("Grandchild", "Child"), session("Parent"),
        session("Child", "Parent"), session("Great-grandchild", "Grandchild"),
      ])
      for (const name of ["Parent", "Child", "Grandchild", "Great-grandchild"]) expect(view.getAllByText(name)).toHaveLength(1)
      expect(view.getAllByText("1 inside")).toHaveLength(3)
      fireEvent.click(view.getByText("Great-grandchild"))
      expect(opened).toEqual(["Great-grandchild"])
    })

    test("authored session rows carry a subtitle without changing their name", () => {
      const { view } = mount([{ ...session("Literal"), subtitle: "Independent description" }])
      expect(view.getByText("Literal")).toBeDefined()
      expect(view.getByText("Independent description")).toBeDefined()
    })

    test("returned children and orphans stand while their live children nest", () => {
      const sessions = [session("Parent"), session("Returned", "Parent", false), session("Grandchild", "Returned"), session("Orphan", "Missing")]
      expect(nestLive(sessions).top.map((row) => row.id)).toEqual(["Parent", "Returned", "Orphan"])
      const { view } = mount(sessions)
      for (const row of sessions) expect(view.getAllByText(row.id)).toHaveLength(1)
      expect(view.getAllByText("1 inside")).toHaveLength(1)
    })

    test("two children sharing a title both stand, keyed by their session ids", () => {
      const logged: unknown[][] = []
      const original = console.error
      console.error = (...args: unknown[]) => { logged.push(args) }
      try {
        const twin = (id: string): Session => ({ ...session(id, "Parent"), displayName: "Create Realtime Identity Boundary Ticket" })
        const { view } = mount([session("Parent"), twin("s-1"), twin("s-2")])
        expect(view.getAllByText("Create Realtime Identity Boundary Ticket")).toHaveLength(2)
      } finally {
        console.error = original
      }
      expect(logged.map((args) => args.map(String).join(" ")).filter((line) => line.includes("same key"))).toEqual([])
    })

    test("cycles and self references leave every session reachable once", () => {
      const sessions = [session("First", "Second"), session("Second", "First"), session("Descendant", "Second"), session("Self", "Self")]
      const { view } = mount(sessions)
      for (const row of sessions) expect(view.getAllByText(row.id)).toHaveLength(1)
    })
  })
}
