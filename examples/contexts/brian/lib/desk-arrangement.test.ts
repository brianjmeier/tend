/**
 * The desk's memory, on its own (DK-08): one value, and what happens to a
 * remembered desk this one cannot stand up again.
 */

import { describe, expect, test } from "bun:test"

import {
  FIRST_DESK,
  openInArrangement,
  restoreArrangement,
  settleFile,
  settleLayout,
  writeArrangement,
  type DeskArrangement,
  type DeskCapacity,
} from "./desk-arrangement"

/** A desk that can hold everything — the ordinary Worker. */
const whole: DeskCapacity = { files: true, board: true, chat: true }

const roundTrip = (arrangement: DeskArrangement, capacity: DeskCapacity = whole) =>
  restoreArrangement(writeArrangement(arrangement), capacity)

describe("what a Worker opens on", () => {
  test("a Worker with no remembered desk is a conversation and nothing else", () => {
    const { arrangement, dropped } = restoreArrangement(undefined, whole)
    expect(arrangement.opened).toEqual(["chat"])
    expect(arrangement.file).toBeUndefined()
    expect(arrangement.layout.tucked).toEqual([])
    /* Nothing was lost: there was nothing to lose. */
    expect(dropped).toEqual([])
    expect(arrangement).toEqual(FIRST_DESK)
  })
})

describe("one value, not two", () => {
  test("a region opened arrives at its own share, and opening it twice is one region", () => {
    const opened = openInArrangement(FIRST_DESK, "files")
    expect(opened.opened).toEqual(["files", "chat"])
    expect(opened.layout.sizes).toEqual({ chat: 3, files: 6 })
    expect(openInArrangement(opened, "files")).toBe(opened)
  })

  test("the conversation holds the right edge: each region opened joins to its left, in the order opened", () => {
    const files = openInArrangement(FIRST_DESK, "files")
    expect(openInArrangement(files, "board").opened).toEqual(["files", "board", "chat"])
    /* No conversation standing — a desk of regions only — and a region
       simply joins at the end. */
    const bare: DeskArrangement = { opened: ["files"], layout: { sizes: { files: 6 }, tucked: [] } }
    expect(openInArrangement(bare, "board").opened).toEqual(["files", "board"])
  })

  test("a settled layout cannot carry a region the desk does not hold", () => {
    const desk = openInArrangement(FIRST_DESK, "files")
    /* The row settles on a layout naming a region that left the desk — the
       one value prunes it rather than writing down two lists that disagree. */
    const settled = settleLayout(desk, {
      sizes: { chat: 1, files: 2, board: 9 },
      tucked: ["board", "files"],
    })
    expect(settled.layout.sizes).toEqual({ chat: 1, files: 2 })
    expect(settled.layout.tucked).toEqual(["files"])
  })

  test("the remembered blob never holds a share for a region that is not open", () => {
    const desk = settleLayout(openInArrangement(FIRST_DESK, "files"), {
      sizes: { chat: 3, files: 6, board: 4 },
      tucked: ["board"],
    })
    const written: unknown = JSON.parse(writeArrangement(desk))
    expect(written).toEqual({ v: 1, opened: ["files", "chat"], sizes: { chat: 3, files: 6 }, tucked: [] })
  })
})

describe("closing the tab and coming back", () => {
  test("the regions, their order, their sizes, what is tucked and the open file all come back", () => {
    const left: DeskArrangement = {
      opened: ["files", "board", "chat"],
      layout: { sizes: { files: 7, chat: 2, board: 4 }, tucked: ["board"] },
      file: "apps/dashboard/focus.tsx",
    }
    expect(roundTrip(left).arrangement).toEqual(left)
    expect(roundTrip(left).dropped).toEqual([])
  })

  test("the order is the memory's own, but the conversation stands at the right edge", () => {
    const left: DeskArrangement = {
      opened: ["board", "files", "chat"],
      layout: { sizes: { chat: 3, files: 6, board: 4 }, tucked: [] },
    }
    expect(roundTrip(left).arrangement.opened).toEqual(["board", "files", "chat"])
    /* A desk an earlier build left with the conversation first — its
       append order, not a person's — opens with the conversation last. */
    const appended: DeskArrangement = {
      opened: ["chat", "files", "board"],
      layout: { sizes: { chat: 3, files: 6, board: 4 }, tucked: ["board"] },
    }
    const { arrangement } = roundTrip(appended)
    expect(arrangement.opened).toEqual(["files", "board", "chat"])
    expect(arrangement.layout).toEqual({ sizes: { chat: 3, files: 6, board: 4 }, tucked: ["board"] })
  })
})

describe("a remembered desk that cannot be stood up opens on what it can", () => {
  test("no whiteboard lent: the board goes and the desk still opens", () => {
    const left: DeskArrangement = {
      opened: ["files", "board", "chat"],
      layout: { sizes: { files: 6, board: 4, chat: 3 }, tucked: ["board"] },
    }
    const { arrangement, dropped } = roundTrip(left, {
      files: true,
      chat: true,
      board: "the shell lent this desk no whiteboard.",
    })
    expect(arrangement.opened).toEqual(["files", "chat"])
    expect(arrangement.layout.tucked).toEqual([])
    expect(dropped).toEqual(["The board could not be opened — the shell lent this desk no whiteboard."])
  })

  test("a region this build has never heard of is dropped by name, and the rest stands", () => {
    const { arrangement, dropped } = restoreArrangement(
      JSON.stringify({ v: 1, opened: ["chat", "terminal"], sizes: { chat: 3, terminal: 3 }, tucked: [] }),
      whole,
    )
    expect(arrangement.opened).toEqual(["chat"])
    expect(dropped).toEqual(['The "terminal" region is not a region this desk has.'])
  })

  test("bytes that are not a desk at all open the first desk and say so — never a crash, never a blank", () => {
    for (const bytes of ["", "not json", "[]", "null", '{"v":99,"opened":["chat"]}']) {
      const { arrangement, dropped } = restoreArrangement(bytes, whole)
      expect(arrangement).toEqual(FIRST_DESK)
      expect(dropped).toEqual(["The desk you left could not be read, so this one opened fresh."])
    }
  })

  test("a desk whose every region is gone is still a conversation", () => {
    const { arrangement, dropped } = restoreArrangement(
      JSON.stringify({ v: 1, opened: ["files"], sizes: { files: 6 }, tucked: [] }),
      { chat: true, files: "this desk lends no file region." },
    )
    expect(arrangement.opened).toEqual(["chat"])
    expect(arrangement.layout.sizes).toEqual({ chat: 3 })
    expect(dropped).toEqual(["The file region could not be opened — this desk lends no file region."])
  })

  test("a file with no region to hold it goes with the region, not on its own", () => {
    const left: DeskArrangement = {
      opened: ["files", "chat"],
      layout: { sizes: { files: 6, chat: 3 }, tucked: [] },
      file: "apps/dashboard/focus.tsx",
    }
    const { arrangement } = roundTrip(left, { chat: true, files: "this desk lends no file region." })
    expect(arrangement.opened).toEqual(["chat"])
    expect(arrangement.file).toBeUndefined()
  })

  test("nonsense inside a readable desk is dropped field by field, not desk by desk", () => {
    const { arrangement, dropped } = restoreArrangement(
      JSON.stringify({
        v: 1,
        opened: ["chat", "files", "chat", 7],
        sizes: { chat: "wide", files: -3, board: Number.NaN },
        tucked: "files",
        file: "",
      }),
      whole,
    )
    /* The duplicate and the non-string went silently; the shares that were
       not shares fell back to the ones the desk was designed at. */
    expect(arrangement.opened).toEqual(["files", "chat"])
    expect(arrangement.layout).toEqual({ sizes: { chat: 3, files: 6 }, tucked: [] })
    expect(arrangement.file).toBeUndefined()
    expect(dropped).toEqual([])
  })
})

describe("the file the file region held", () => {
  test("it is remembered and forgotten through the same one value", () => {
    const desk = openInArrangement(FIRST_DESK, "files")
    const withFile = settleFile(desk, "apps/focus.ts")
    expect(withFile.file).toBe("apps/focus.ts")
    expect(settleFile(withFile, null).file).toBeUndefined()
    expect(Object.hasOwn(settleFile(withFile, null), "file")).toBe(false)
  })

  test("nothing about the conversation itself is written down", () => {
    const desk = settleFile(openInArrangement(FIRST_DESK, "files"), "apps/focus.ts")
    const written = JSON.parse(writeArrangement(desk)) as Record<string, unknown>
    expect(Object.keys(written).sort()).toEqual(["file", "opened", "sizes", "tucked", "v"])
  })

  test("a whole desk is bytes, not kilobytes: it fits the daemon's cap with room to spare", () => {
    const desk: DeskArrangement = {
      opened: ["files", "board", "chat"],
      layout: { sizes: { files: 6, board: 4, chat: 3 }, tucked: ["board"] },
      file: "packages/renderer/src/contexts/some/rather/long/path/tend-view-runtime.test.ts",
    }
    expect(writeArrangement(desk).length).toBeLessThan(512)
  })
})
