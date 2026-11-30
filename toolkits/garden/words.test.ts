import { describe, expect, test } from "bun:test"

import { tendGuidance } from "../../packages/programs/src/index"
import board from "../board/index"
import databases from "../databases/index"
import files from "../files/index"
import github from "../github/index"
import messages from "../messages/index"
import pr from "../pr/index"
import push from "../push/index"
import review from "../review/index"
import safetyRules from "../safety-rules/index"
import saving from "../saving/index"
import tendy from "../tendy/index"
import tickets from "../tickets/index"
import tunnels from "../tunnels/index"
import values from "../values/index"
import garden from "./index"
import { WORDS } from "./words"

const SHIPPED = [board, databases, files, garden, github, messages, pr, push, review, safetyRules, saving, tendy, tickets, tunnels, values]

const TOOLS = new Set(SHIPPED.flatMap((toolkit) => Object.keys(toolkit.tools).map((tool) => `${toolkit.id}.${tool}`)))

const named = (text: string): readonly string[] => [...text.matchAll(/`([a-z][a-z-]*)\.([a-zA-Z]+)`/g)].map((match) => `${match[1]}.${match[2]}`)

const FIRST_WORDS = tendGuidance({ name: "Fern", role: "builder", stands: { kind: "in", parent: "Moss" } }).items.join("\n")

const TEXTS = [FIRST_WORDS, ...WORDS.map((one) => one.says), garden.tools.about.says, garden.tools.start.says, garden.tools.peers.says]

describe("the texts a Tendy reads about Tend", () => {
  test("every toolkit.tool they name in backticks is a tool a shipped toolkit has", () => {
    expect(TEXTS.flatMap(named).filter((call) => !TOOLS.has(call))).toEqual([])
  })

  test("they name tools at all, so the check above reads them", () => {
    expect(TEXTS.flatMap(named).length).toBeGreaterThan(20)
  })

  test("no two words of the glossary share a name, whatever its case", () => {
    const keys = WORDS.map((one) => one.word.toLowerCase())
    expect(keys.filter((key, at) => keys.indexOf(key) !== at)).toEqual([])
  })
})
