import "../../test-support/test-dom"
import { sidebarInputs } from "../shell/sidebar-model.test-support"

import { presentFixtureStation } from "../../../../tooling/visual/src/presentation-fixtures"
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, renderHook } from "../../test-support/render"

import type { TendBoardSession, TendBoardStation } from "../../../protocol/src/client"
import type { RelatedSession } from "../../../protocol/src/presentation"
import { sidebarSections } from "../shell/sidebar-model"
import { useLeaving, withoutLeaving } from "./leaving"

afterEach(cleanup)

const session = (id: string, parentId?: string): TendBoardSession => ({
  id,
  displayName: id,
  alive: true,
  machine: "local",
  terminal: "pi",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  conversation: { program: "pi", status: "running", revision: 1, epoch: 1, pendingRequests: 0 },
  ...(parentId === undefined ? {} : { parentId }),
})

const related = (sessionId: string, parent: string): RelatedSession => ({ id: `slot-${sessionId}`, parent, sessionId, title: sessionId, state: "working", live: true })

/** A lead with three sub-Workers, one of them leading one of its own; a
 *  peer beside it; and a sub-Worker the roster relates to the lead whose
 *  seat the wire never tethered. */
const workers = (sessions: readonly TendBoardSession[]): TendBoardStation => presentFixtureStation({
  id: "crew",
  title: "Crew",
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  frame: null,
  sessions,
  presentation: { relatedSessions: [related("c1", "lead"), related("c2", "lead"), related("c3", "lead"), related("g1", "c1"), related("untethered", "lead")] },
})

const board = (): TendBoardStation[] => [
  workers([session("lead"), session("c1", "lead"), session("c2", "lead"), session("c3", "lead"), session("g1", "c1"), session("untethered"), session("peer")]),
]

const sidebarRows = (stations: readonly TendBoardStation[]): string[] =>
  sidebarSections({ ...sidebarInputs, stations, machinePins: new Map(), folded: new Set(), expanded: new Set(), budget: 50 })[0]!.rows.flatMap(function flat(row): string[] {
    return [row.sessionId ?? row.name, ...(row.children ?? []).flatMap(flat)]
  })

test("an archive leaves with its whole subtree at once — tethered, related or nested deeper — and nothing under it stands alone", () => {
  expect(sidebarRows(board())).toEqual(["lead", "c1", "c2", "c3", "untethered", "peer"])
  const left = withoutLeaving(board(), new Set(["lead"]))
  expect(left[0]!.sessions.map((each) => each.id)).toEqual(["peer"])
  expect(left[0]!.presentation?.relatedSessions).toEqual([])
  expect(sidebarRows(left)).toEqual(["peer"])
})

test("a sub-Worker's archive takes only its own branch", () => {
  const left = withoutLeaving(board(), new Set(["c1"]))
  expect(sidebarRows(left)).toEqual(["lead", "c2", "c3", "untethered", "peer"])
})

test("the press hides at once, the board settles it, and a refusal brings the subtree back", async () => {
  const { result, rerender } = renderHook(({ stations }) => useLeaving(stations), { initialProps: { stations: board() } })
  let refuse: (reason: Error) => void = () => {}
  act(() => result.current.archiving(["lead"], new Promise((_resolve, reject) => { refuse = reject })))
  expect(sidebarRows(result.current.stations)).toEqual(["peer"])

  await act(async () => refuse(new Error("The clone holds unpushed work.")))
  expect(sidebarRows(result.current.stations)).toEqual(sidebarRows(board()))

  act(() => result.current.archiving(["lead"], new Promise(() => {})))
  rerender({ stations: [workers([session("lead"), session("peer")])] })
  expect(sidebarRows(result.current.stations)).toEqual(["peer"])
  rerender({ stations: [workers([session("peer")])] })
  rerender({ stations: [workers([session("lead"), session("peer")])] })
  expect(sidebarRows(result.current.stations)).toEqual(["lead", "peer"])
})
