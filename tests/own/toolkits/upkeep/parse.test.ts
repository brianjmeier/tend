import { describe, expect, test } from "bun:test"

import { headerOf, readmeOrder } from "./parse"

const FIELDS_FIRST = ["ID: SHL-04", "Status: ready-for-agent", "Type: task", "Created: 2025-11-04", "Landed: aaaa1111", "", "# A switch by the door", "", "## Comments", "", "Status: done", "ID: SHL-99", "Landed: bbbb2222"].join("\n")

const TITLE_FIRST = ["# SHL-04 — A switch by the door", "", "ID: SHL-04", "Status: ready-for-agent", "Type: task", "Created: 2025-11-04 as SHL-03 on o/shed; renumbered", "Landed: aaaa1111", "", "## Why", "", "Status: done"].join("\n")

describe("a ticket's header reads the same from either format", () => {
  test("lines first or the title first give the same id, title, status, day and landing, and nothing below the first section is read", () => {
    const header = { id: "SHL-04", title: "A switch by the door", status: "ready-for-agent", created: "2025-11-04", landed: "aaaa1111" }
    expect([headerOf(FIELDS_FIRST), headerOf(TITLE_FIRST)]).toEqual([header, header])
  })

  test("a file with no header lines keeps its title and reads nothing else", () => {
    expect(headerOf("# Notes on benches\n\nSome words.\n")).toEqual({ id: null, title: "Notes on benches", status: null, created: null, landed: null })
  })

  test("the README's order is each ticket it links, first link first, once", () => {
    const readme = ["| [Shelf](shelf-lights/issues/20-motion.md) | task |", "[the spec](shelf-lights/spec.md)", "| [Bench](moss-bench/issues/01-wood.md) | task |", "again: [Shelf](shelf-lights/issues/20-motion.md)"].join("\n")
    expect(readmeOrder(readme)).toEqual(["backlog/shelf-lights/issues/20-motion.md", "backlog/moss-bench/issues/01-wood.md"])
  })

  test("a README of link openings that never close, or of issue folders with no ticket, is read in one pass and links nothing", () => {
    expect([readmeOrder("](a".repeat(70_000)), readmeOrder(`](${"/issues/".repeat(25_000)})`), readmeOrder("[x](issues/01-a.md) [y](/issues/.md)")]).toEqual([[], [], []])
  })
})
