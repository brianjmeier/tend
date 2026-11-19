import { describe, expect, test } from "bun:test"

import { commandRowsOf, completeCommand, MENU_ROWS, slashQueryOf, TEND_COMMANDS, tendCommandsFor, type CommandRow } from "./commands"

const PROGRAM: readonly CommandRow[] = [
  { id: "review", description: "Review the branch" },
  { id: "reload", description: null },
  { id: "compact", description: "Free up context by summarizing the conversation so far" },
]

describe("the / rows (from composer-keys.ts slashQueryOf and SessionSurface.tsx)", () => {
  test("open on one bare /word: / alone lists every row, a space or words before it close them", () => {
    expect(["/", "/mod", "/model gpt", "hello /model", "model", "/ ", ""].map(slashQueryOf)).toEqual(["", "mod", null, null, null, null, null])
  })

  test("Tend's rows come first and the program's after; those whose id starts with the query first, then those that hold it, in any case", () => {
    const ids = (query: string) => commandRowsOf(query, TEND_COMMANDS, PROGRAM).map((row) => row.id)
    expect(ids("")).toEqual(["compact", "model", "effort", "fork", "review", "reload"])
    expect(ids("RE")).toEqual(["review", "reload"])
    expect(ids("e")).toEqual(["effort", "model", "review", "reload"])
    expect(ids("mod")).toEqual(["model"])
    expect(ids("nothing")).toEqual([])
  })

  test("Tend's own rows are compact, model, effort and fork with the old words, and a program's row of the same id gives way to Tend's", () => {
    expect(TEND_COMMANDS).toEqual([
      { id: "compact", description: "Compact the context" },
      { id: "model", description: "Choose the model" },
      { id: "effort", description: "Set the thinking level" },
      { id: "fork", description: "Return to a previous message to edit it" },
    ])
    expect(commandRowsOf("compact", TEND_COMMANDS, PROGRAM)).toEqual([{ id: "compact", description: "Compact the context" }])
  })

  test("at most eight rows are listed", () => {
    const many = Array.from({ length: 12 }, (_, at) => ({ id: `run-${at}`, description: null }))
    expect(commandRowsOf("", TEND_COMMANDS, many)).toHaveLength(MENU_ROWS)
    expect(MENU_ROWS).toBe(8)
  })

  test("/compact is not offered where the program cannot compact", () => {
    expect(tendCommandsFor({ steer: true, compact: false }).map((row) => row.id)).toEqual(["model", "effort", "fork"])
    expect(tendCommandsFor({ steer: false, compact: true })).toEqual(TEND_COMMANDS)
  })

  test("completing a row makes the draft /id and a space, which closes the rows", () => {
    expect(completeCommand({ id: "review", description: null })).toBe("/review ")
    expect(slashQueryOf(completeCommand({ id: "review", description: null }))).toBeNull()
  })
})
