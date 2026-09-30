import { describe, expect, test } from "bun:test"

import type { DayWorkerFeed, DayWorkerLifecycleFact } from "./lib/day-worker-feed"
import { proposalIdOf, tidyAskOf, tidyHeardOf } from "./tidy"

const fact = (sessionId: string, over: Partial<DayWorkerLifecycleFact> = {}): DayWorkerLifecycleFact => ({
  slot: `slot-${sessionId}`, sessionId, title: `Worker ${sessionId}`, work: "working", ownNeeds: false, word: "", hand: "", at: null, lifecycle: "running", children: [], ...over,
})
const FEED: DayWorkerFeed = { status: "fresh", at: 1, workers: [fact("w-1", { children: [fact("w-2")] })] }
const MISSING: DayWorkerFeed = { status: "missing", at: null, workers: [] }

describe("a tidy Day asks of Workers", () => {
  test("names each worker by session or slot, children too, and says what it proposes in the Log's words", () => {
    const ask = tidyAskOf(FEED, [{ kind: "fresh", workerId: "w-2", reason: " Stuck   since noon. " }, { kind: "deleteClone", workerId: "slot-w-1", reason: "Archived." }])
    expect(ask.input.proposals).toEqual([
      { id: "fresh:w-2", kind: "fresh", workerId: "w-2", reason: "Stuck since noon." },
      { id: "deleteClone:slot-w-1", kind: "deleteClone", workerId: "slot-w-1", reason: "Archived." },
    ])
    expect(ask.words).toBe("Day proposed a tidy · start Worker w-2 fresh · delete the clone of Worker w-1")
  })

  test("files a worker, makes a folder and renames one, folders named by name", () => {
    const ask = tidyAskOf(FEED, [
      { kind: "newFolder", name: "Reviews", reason: "Three review workers." },
      { kind: "file", workerId: "w-1", folder: "Reviews", reason: "It reviews." },
      { kind: "renameFolder", folder: "Misc", name: "Chores", reason: "Clearer." },
    ])
    expect(ask.input.proposals).toEqual([
      { id: "newFolder:Reviews", kind: "newFolder", name: "Reviews", reason: "Three review workers." },
      { id: "file:w-1", kind: "file", workerId: "w-1", folder: "Reviews", reason: "It reviews." },
      { id: "renameFolder:Misc", kind: "renameFolder", folder: "Misc", name: "Chores", reason: "Clearer." },
    ])
    expect(ask.words).toBe("Day proposed a tidy · make the folder Reviews · file Worker w-1 in Reviews · rename the folder Misc to Chores")
  })

  test("a folder act needs no worker feed; one naming a worker does", () => {
    expect(tidyAskOf(MISSING, [{ kind: "newFolder", name: "Reviews", reason: "x" }]).input.proposals).toHaveLength(1)
    expect(() => tidyAskOf(MISSING, [{ kind: "archive", workerId: "w-1", reason: "x" }])).toThrow("no worker to tidy")
    expect(() => tidyAskOf(MISSING, [{ kind: "file", workerId: "w-1", folder: "Reviews", reason: "x" }])).toThrow("no worker to tidy")
  })

  test("the same proposals make the same request; other words make another", () => {
    const one = tidyAskOf(FEED, [{ kind: "archive", workerId: "w-1", reason: "Returned." }])
    expect(tidyAskOf(FEED, [{ kind: "archive", workerId: "w-1", reason: "Returned." }]).requestId).toBe(one.requestId)
    expect(tidyAskOf(FEED, [{ kind: "archive", workerId: "w-1", reason: "Returned yesterday." }]).requestId).not.toBe(one.requestId)
    expect(one.requestId).toMatch(/^tidy-[0-9a-z]+$/)
  })

  test("a subject too long to carry whole is carried by its stable id, within the request's bound", () => {
    const long = "w".repeat(150)
    const id = proposalIdOf("archive", long)
    expect(id.length).toBeLessThanOrEqual(128)
    expect(id).toBe(proposalIdOf("archive", long))
    expect(id.startsWith("archive:")).toBe(true)
  })

  test("refuses an unknown worker, a kind Workers does not take, a kind missing what it names, and the same proposal twice", () => {
    expect(() => tidyAskOf(FEED, [{ kind: "archive", workerId: "w-9", reason: "x" }])).toThrow("not a worker in Workers' feed")
    expect(() => tidyAskOf(FEED, [{ kind: "stop", workerId: "w-1", reason: "x" }])).toThrow("not a tidy Workers takes")
    expect(() => tidyAskOf(FEED, [{ kind: "file", workerId: "w-1", reason: "x" }])).toThrow("file names workerId and folder")
    expect(() => tidyAskOf(FEED, [{ kind: "renameFolder", folder: "Misc", reason: "x" }])).toThrow("renameFolder names folder and name")
    expect(() => tidyAskOf(FEED, [{ kind: "archive", workerId: "w-1", reason: "x" }, { kind: "archive", workerId: "w-1", reason: "y" }])).toThrow("each once")
  })
})

describe("a folder a tidy names (Brian's ruling: Workers publishes its folders to Day)", () => {
  const FOLDERED: DayWorkerFeed = { ...FEED, folders: [{ id: "f-1", name: "Reviews", workers: ["slot-w-1"] }] }

  test("files into and renames only a folder the feed lists, by its name or id, any case", () => {
    expect(tidyAskOf(FOLDERED, [{ kind: "file", workerId: "w-2", folder: "reviews", reason: "x" }]).input.proposals).toHaveLength(1)
    expect(tidyAskOf(FOLDERED, [{ kind: "renameFolder", folder: "f-1", name: "Review", reason: "x" }]).input.proposals).toHaveLength(1)
    expect(() => tidyAskOf(FOLDERED, [{ kind: "file", workerId: "w-2", folder: "Chores", reason: "x" }])).toThrow("No folder is called Chores; Workers has Reviews.")
    expect(() => tidyAskOf(FOLDERED, [{ kind: "renameFolder", folder: "Misc", name: "Chores", reason: "x" }])).toThrow("No folder is called Misc")
  })

  test("a folder the same tidy makes first may be filed into; one made after may not", () => {
    const made = { kind: "newFolder", name: "Chores", reason: "x" }
    const filing = { kind: "file", workerId: "w-2", folder: "Chores", reason: "x" }
    expect(tidyAskOf(FOLDERED, [made, filing]).input.proposals).toHaveLength(2)
    expect(() => tidyAskOf(FOLDERED, [filing, made])).toThrow("No folder is called Chores")
  })

  test("with no folders listed the refusal says so; a feed from before folders were published is left to Workers", () => {
    expect(() => tidyAskOf({ ...FEED, folders: [] }, [{ kind: "file", workerId: "w-2", folder: "Reviews", reason: "x" }])).toThrow("Workers has no folders yet; make one first with newFolder.")
    expect(tidyAskOf(FEED, [{ kind: "file", workerId: "w-2", folder: "Reviews", reason: "x" }]).input.proposals).toHaveLength(1)
  })
})

describe("Workers' answer to a tidy (ruling 12)", () => {
  const ask = tidyAskOf(FEED, [
    { kind: "file", workerId: "w-1", folder: "Reviews", reason: "x" },
    { kind: "archive", workerId: "w-2", reason: "x" },
    { kind: "renameFolder", folder: "Misc", name: "Chores", reason: "x" },
  ])
  const settled = (result: unknown) => ({ input: ask.input, outcome: { state: "settled" as const, result, at: "" } })

  test("reads as one Log line per proposal: done, waiting on Brian, or refused saying why", () => {
    const results = [{ id: "file:w-1", state: "applied" }, { id: "archive:w-2", state: "pending" }, { id: "renameFolder:Misc", state: "refused", reason: "No folder is called “Misc”." }]
    expect(tidyHeardOf(settled({ results, accepted: 1 }), FEED)).toEqual([
      "Workers did it · file Worker w-1 in Reviews",
      "Waits on Brian on Workers' page · archive Worker w-2",
      "Workers refused · rename the folder Misc to Chores · No folder is called “Misc”.",
    ])
  })

  test("a refusal of the whole, or an answer that is not one, is one line", () => {
    expect(tidyHeardOf({ input: ask.input, outcome: { state: "refused", refusal: "Only day proposes a tidy.", at: "" } }, FEED)).toEqual(["Workers refused Day's tidy · Only day proposes a tidy."])
    expect(tidyHeardOf(settled({ accepted: 2 }), FEED)[0]).toContain("not an answer")
  })
})
