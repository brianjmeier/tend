import "../../test-support/test-dom"
import { afterEach, describe, expect, test } from "bun:test"

import type { TendBoardStation } from "../../../protocol/src/client"
import type { StationNotice, StationPresentation } from "../../../protocol/src/presentation"
import { dismissNotice, readNoticeMemory, settleNotices, writeNoticeMemory, type NoticeState } from "./station-notices"

afterEach(() => window.localStorage.clear())

const station = (id: string, presentation?: StationPresentation): TendBoardStation => ({
  id, title: id, updatedRevision: 0, draw: null, view: null, pendingVersion: null, frame: null, sessions: [],
  ...(presentation === undefined ? {} : { presentation }),
})
const needs = (id: string, headline = `${id} needs you`): StationNotice => ({ id, headline, severity: "needs" })
const info = (id: string): StationNotice => ({ id, headline: `${id} landed`, severity: "info" })
const EMPTY: NoticeState = { memory: new Map(), raised: [] }
const nowhere = () => false
const raisedIds = (state: NoticeState) => state.raised.map((raised) => `${raised.stationId}/${raised.notice.id}`)

describe("a station's notices", () => {
  test("a new id raises once for a station whose page is not in view; the same id never raises again", () => {
    const first = settleNotices(EMPTY, [station("day", { notices: [needs("a")] })], nowhere)
    expect(raisedIds(first)).toEqual(["day/a"])
    const dismissed = dismissNotice(first, "day", "a")
    expect(raisedIds(dismissed)).toEqual([])
    const again = settleNotices(dismissed, [station("day", { notices: [needs("a"), info("b")] })], nowhere)
    expect(raisedIds(again)).toEqual(["day/b"])
  })

  test("a new id while the station's page is in view is seen there, and never raised later", () => {
    const onPage = settleNotices(EMPTY, [station("day", { notices: [needs("a")] })], (id) => id === "day")
    expect(raisedIds(onPage)).toEqual([])
    const away = settleNotices(onPage, [station("day", { notices: [needs("a")] })], nowhere)
    expect(raisedIds(away)).toEqual([])
  })

  test("a raised notice leaves when the station drops it, not when its page comes into view, and wears the station's latest headline meanwhile", () => {
    const raised = settleNotices(EMPTY, [station("day", { notices: [needs("a"), needs("b")] }), station("prs", { notices: [info("c")] })], nowhere)
    const renamed = settleNotices(raised, [station("day", { notices: [needs("a", "Now reworded"), needs("b")] }), station("prs", { notices: [info("c")] })], nowhere)
    expect(renamed.raised[0]!.notice.headline).toBe("Now reworded")
    const dropped = settleNotices(renamed, [station("day", { notices: [needs("b")] }), station("prs", { notices: [info("c")] })], nowhere)
    expect(raisedIds(dropped)).toEqual(["day/b", "prs/c"])
    const looking = settleNotices(dropped, [station("day", { notices: [needs("b")] }), station("prs", { notices: [info("c")] })], (id) => id === "prs")
    expect(raisedIds(looking)).toEqual(["day/b", "prs/c"])
  })

  test("an id the station dropped and lists again is a new fact and raises again", () => {
    const first = settleNotices(EMPTY, [station("day", { notices: [needs("a")] })], nowhere)
    const gone = settleNotices(dismissNotice(first, "day", "a"), [station("day", { notices: [] })], nowhere)
    const back = settleNotices(gone, [station("day", { notices: [needs("a")] })], nowhere)
    expect(raisedIds(back)).toEqual(["day/a"])
  })

  test("a station that has not presented yet is neither raised nor forgotten", () => {
    const first = settleNotices(EMPTY, [station("day", { notices: [needs("a")] })], nowhere)
    const loading = settleNotices(dismissNotice(first, "day", "a"), [station("day")], nowhere)
    expect(loading.memory.get("day")).toEqual(new Set(["a"]))
    const back = settleNotices(loading, [station("day", { notices: [needs("a")] })], nowhere)
    expect(raisedIds(back)).toEqual([])
  })

  test("a raised notice leaves with its station when the station leaves the board", () => {
    const first = settleNotices(EMPTY, [station("day", { notices: [needs("a")] })], nowhere)
    expect(raisedIds(settleNotices(first, [], nowhere))).toEqual([])
  })

  test("a reading that changes nothing hands the same state back", () => {
    const stations = [station("day", { notices: [needs("a")] })]
    const first = settleNotices(EMPTY, stations, nowhere)
    expect(settleNotices(first, [station("day", { notices: [needs("a")] })], nowhere)).toEqual(first)
    const same = settleNotices(first, stations, nowhere)
    expect(same.memory).toBe(first.memory)
    expect(same.raised).toBe(first.raised)
  })

  test("what was seen outlives the window", () => {
    const first = settleNotices(EMPTY, [station("day", { notices: [needs("a")] })], nowhere)
    writeNoticeMemory(first.memory)
    const relaunched = settleNotices({ memory: readNoticeMemory(), raised: [] }, [station("day", { notices: [needs("a")] })], nowhere)
    expect(raisedIds(relaunched)).toEqual([])
    window.localStorage.setItem("tend.notices", "not json")
    expect(readNoticeMemory().size).toBe(0)
  })
})
