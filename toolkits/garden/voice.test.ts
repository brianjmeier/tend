import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"

import { CATCHES, CLOSING_VERBS, commented, ownWords, SPEAKING, goodbyeOf, LOADING_PHRASES, movedToDraft, movedToReady, progressOf, replied, reviewOpening, rulesChanged, SIGN_OFFS, SPROUT } from "./voice"

const SHA = "abc1234def5678abc1234def5678abc1234def5"

const GOODBYE = new RegExp(`^Bye for now, I'll (${CLOSING_VERBS.join("|")}) away (${SIGN_OFFS.join("|")})$`, "u")

describe("Tendy's voice on a thread", () => {
  test("a fixed reply names Tendy, the short commit and one small thanks, then the Tendy's words", () => {
    const thanks = CATCHES.map((_, seed) => replied({ kind: "fixed", commit: SHA }, seed, "The lock is taken before the write now."))
    expect(thanks).toEqual(CATCHES.map((catching) => `🌱 Tendy: fixed in abc1234, ${catching}. The lock is taken before the write now.`))
    expect(CATCHES.length).toBeGreaterThanOrEqual(2)
  })

  test("a reply left as it is says so, then the Tendy's reason", () => {
    expect(replied({ kind: "left as it is" }, 0, "The cache is cleared on every write already.")).toBe("🌱 Tendy: leaving this one as it is. The cache is cleared on every write already.")
  })

  test("a reply that asks the person names them by login, and the person's word when no login is known", () => {
    expect(replied({ kind: "asked", login: "moss" }, 0, "Should the kettle sing on boil?")).toBe("🌱 Tendy: that one is @moss's call, so I've asked. Should the kettle sing on boil?")
    expect(replied({ kind: "asked", login: null }, 0, "Should it sing?")).toBe("🌱 Tendy: that one is the person's call, so I've asked. Should it sing?")
  })

  test("a thread reply never carries the goodbye", () => {
    const replies = [replied({ kind: "fixed", commit: SHA }, 3, "x"), replied({ kind: "left as it is" }, 3, "x"), replied({ kind: "asked", login: "moss" }, 3, "x")]
    expect(replies.filter((one) => one.includes("Bye for now"))).toEqual([])
  })
})

describe("the agent's words stand after the opening without breaking their markdown (AFTER-220 review)", () => {
  const FENCED = "```ts\nconst shed = 1\n```\nThe lock moved."

  test("a body that starts with a block goes on its own paragraph, its first line kept whole", () => {
    const starts = [FENCED, "- the lock\n- the write", "## Summary\nIt holds.", "| a | b |\n| - | - |", "> quoted", "    indented code", "1. first", "* starred", "+ plus", "~~~\nx\n~~~"]
    expect(starts.map((body) => commented(body))).toEqual(starts.map((body) => `🌱 Tendy here.\n\n${body}`))
    expect(replied({ kind: "left as it is" }, 0, FENCED)).toBe(`🌱 Tendy: leaving this one as it is.\n\n${FENCED}`)
  })

  test("a body of several lines goes on its own paragraph even when it starts as plain words", () => {
    expect(commented("The lock moved.\nThe write waits.")).toBe("🌱 Tendy here.\n\nThe lock moved.\nThe write waits.")
  })

  test("a body of one line that starts with anything but a letter goes on its own paragraph, the reader's three included (AFTER-220 delta read)", () => {
    const starts = ["  - the lock", " # one space", "<details><summary>Log</summary>x</details>", "[1]: https://o.example/shed", "1.5 s is the wait now.", "![shed](https://o.example/shed.png)", "`shed.ts` waits.", "\"quoted\" words", "@moss asked."]
    expect(starts.map((body) => commented(body))).toEqual(starts.map((body) => `🌱 Tendy here.\n\n${body}`))
  })

  test("a body of one line that starts with a letter, in any script, stays on the opening's line", () => {
    expect([commented("The lock waits."), commented("Écrit à la main."), commented("éxito")]).toEqual(["🌱 Tendy here. The lock waits.", "🌱 Tendy here. Écrit à la main.", "🌱 Tendy here. éxito"])
  })

  test("a body of one plain line stays on the opening's line", () => {
    expect(replied({ kind: "left as it is" }, 0, "  The split keeps the migration reviewable.  ")).toBe("🌱 Tendy: leaving this one as it is. The split keeps the migration reviewable.")
  })
})

describe("an opening the agent wrote itself is dropped only when it is one the skill teaches, word for word (AFTER-220 delta read)", () => {
  test("the exact openings lose only themselves, once, from the very start", () => {
    expect(["🌱 Tendy: The lock is taken first.", "  🌱 Tendy here. The lock is taken first.", "🌱 Tendy here, The lock is taken first.", "🌱 Tendy here.\n\n- the lock"].map((words) => ownWords(words))).toEqual(["The lock is taken first.", "The lock is taken first.", "The lock is taken first.", "\n\n- the lock"])
    expect(ownWords("🌱 Tendy here. 🌱 Tendy here. Twice.")).toBe("🌱 Tendy here. Twice.")
  })

  test("the reader's case keeps every word the agent wrote after the opening", () => {
    expect(replied({ kind: "fixed", commit: SHA }, 0, "🌱 Tendy: fixed in abc1234, the lock in shed.ts now waits.")).toBe(`🌱 Tendy: fixed in abc1234, ${CATCHES[0]}. fixed in abc1234, the lock in shed.ts now waits.`)
  })

  test("nothing else is ever removed: a bare sprout, the name without the sprout, or a sentence the voice writes", () => {
    const kept = [
      "🌱 is the new icon for the shed.",
      "Tendy: the lock is taken first.",
      "Tendy here, in o/shed, is the bot's name.",
      "🌱 Tendy's done here: pushed the fix.",
      "🌱 Tendy read `abc1234` and approves.",
      "🌱Tendy: no space.",
      "Tendy fixed the lock.",
      "```ts\nconst shed = 1\n```",
      "The 🌱 stays inside.",
    ]
    expect(kept.map((words) => ownWords(words))).toEqual(kept)
  })

  test("a reply, a comment and a progress comment each carry one opening", () => {
    expect(commented("🌱 Tendy here. It holds.")).toBe("🌱 Tendy here. It holds.")
    expect(progressOf(0, 0, ["🌱 Tendy here, reading the diff"], "🌱 Tendy here. Pushed the fix.").split("\n\n").slice(0, 2)).toEqual(["🌱 Tendy's done here: Pushed the fix.", "reading the diff"])
  })
})

describe("Tendy's voice in a comment, a review and a progress comment", () => {
  test("a comment of its own opens with Tendy here", () => {
    expect(commented("The checks are green at abc1234.")).toBe("🌱 Tendy here. The checks are green at abc1234.")
  })

  test("a review's first line follows its verdict and names the commit read", () => {
    expect([reviewOpening("approve", SHA), reviewOpening("request-changes", SHA), reviewOpening("comment", SHA)]).toEqual([
      "🌱 Tendy read `abc1234` and approves.",
      "🌱 Tendy read `abc1234` and asks for changes.",
      "🌱 Tendy read `abc1234` and left some notes.",
    ])
  })

  test("a running progress comment opens with Tendy here and a phrase that moves on with each edit", () => {
    const heads = [0, 1, 2].map((edit) => progressOf(5, edit, ["reading the diff"], null).split("\n\n")[0])
    expect(heads).toEqual([5, 6, 7].map((at) => `🌱 Tendy here, ${LOADING_PHRASES[at % LOADING_PHRASES.length]}`))
  })

  test("a finished progress comment says how it ended, keeps its lines and closes with the goodbye", () => {
    const [opening, lines, goodbye] = progressOf(2, 4, ["reading the diff", "pushed abc1234"], "pushed the fix.").split("\n\n")
    expect([opening, lines]).toEqual(["🌱 Tendy's done here: pushed the fix.", "reading the diff\npushed abc1234"])
    expect(goodbye).toMatch(GOODBYE)
  })

  test("the same seed renders the same words each time", () => {
    expect([goodbyeOf(9), progressOf(9, 1, ["a"], "done"), replied({ kind: "fixed", commit: SHA }, 9, "a")]).toEqual([goodbyeOf(9), progressOf(9, 1, ["a"], "done"), replied({ kind: "fixed", commit: SHA }, 9, "a")])
  })
})

describe("Tendy's voice in the merge notes", () => {
  test("moving to draft, back to ready and a change of rules each speak as Tendy, saying the state in words", () => {
    expect(movedToDraft(["- 1 approval at this head, set by the person at 2026-12-02 10:00"], "it has 1 approval")).toBe(
      "🌱 Tendy here. I moved this pull request to draft: its merge rules are not all met, and a draft is what keeps GitHub from merging it.\n- 1 approval at this head, set by the person at 2026-12-02 10:00\nIt goes back to ready once it has 1 approval.",
    )
    expect(movedToReady).toBe("🌱 Tendy here. Every merge rule holds now, so I moved this pull request back to ready.")
    expect(rulesChanged("Fern", "added #4 merges", "It now waits on: #4 merges.")).toBe("🌱 Tendy here. Fern changed this pull request's merge rules: added #4 merges. It now waits on: #4 merges.")
  })

  test("the sprout is the only leaf an opening carries", () => {
    expect(SPROUT).toBe("🌱")
  })
})

const ROOT = join(import.meta.dir, "../..")
const VOICE_FILE = "toolkits/garden/voice.ts"
const SOURCES = ["toolkits", "tests/own/toolkits"].flatMap((folder) =>
  readdirSync(join(ROOT, folder), { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith("fixtures.ts"))
    .map((name) => relative(ROOT, join(ROOT, folder, name))),
)
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8")
const MARKERS = [SPROUT, "🌿", "🍃", "🍂", "🍁", "☘", "༄", "Tendy here.", "Tendy here,", "Tendy:", "Tendy's done here", "Tendy read `", "Bye for now"]
const writesToGitHub = (source: string): boolean => /\.(rest|restWrite)\(\s*"(POST|PATCH|PUT)"/.test(source) || /\.graphqlWrite\(/.test(source) || (/\.graphql\(/.test(source) && /\bmutation\b/.test(source))
const speaks = (source: string): boolean => /from "(\.\.\/)+garden\/voice"/.test(source)
const NOT_CODES_WORDS: { readonly [path: string]: string } = {
  "toolkits/github/client.ts": "the client sends what its callers hand it",
  "toolkits/pr/open.ts": "a pull request's title and description are the Tendy's own words",
  "toolkits/pr/nudge.ts": "the ask is exactly the person's setting, which the review bot reads",
}

describe("the skill for words a Tendy writes itself", () => {
  test("holds the text tried on a weak model: the same openings, the state in words, I, plain facts, no sign-off when answering", () => {
    expect(SPEAKING.body).toBe(`When you write on GitHub or in Slack yourself, with no tool of Tend's framing your words (a comment through your program's own tools, a Slack message), you speak as Tendy. Tend's own tools write the opening themselves, so through them write only what follows it.

- When you answer someone, open with "🌱 Tendy:". When you start a message of your own, open with "🌱 Tendy here.". The 🌱 goes only there, before your name, and no other emoji follows.
- Say the state in words in that first sentence: fixed in <commit>, leaving it as it is, asked <someone>, done, waiting on <what>.
- Say "I": "I fixed…", "I asked…", never a sentence that drops it.
- Keep findings, numbers, commits, links and refusals plain and exact.
- Keep it short: one to three sentences, and no sign-off when you answer someone.
- A pull request's title and description stay plain, with no opening.`)
  })
})

describe("no toolkit writes a sentence to GitHub around Tendy's voice", () => {
  test("the sprout, the other leaves and Tendy's openings are written only by the voice module", () => {
    const strays = SOURCES.filter((path) => path !== VOICE_FILE).flatMap((path) => MARKERS.filter((marker) => read(path).includes(marker)).map((marker) => `${path}: ${marker}`))
    expect(strays).toEqual([])
  })

  test("a write through the client's retrying calls counts as a write, as a plain one does (AFTER-220 review)", () => {
    const writes = [
      'await github.restWrite("POST", commentsPath(ref), { body: "Done." }, again)',
      'await github.restWrite(\n  "PATCH", pullPath(ref), { body }, again)',
      "await github.graphqlWrite(ADD_REPLY, { thread, body }, again)",
      'await within.rest("POST", commentsPath(ref), { body })',
    ]
    const reads = ['await github.rest("GET", pullPath(ref), null)', "await github.restText(path)", "await github.graphql(QUERY, {})"]
    expect([writes.map(writesToGitHub), reads.map(writesToGitHub)]).toEqual([writes.map(() => true), reads.map(() => false)])
  })

  test("every source that writes to GitHub takes its sentences from the voice module, or carries only words that are not code's", () => {
    const writers = SOURCES.filter((path) => writesToGitHub(read(path)))
    expect(writers.filter((path) => !speaks(read(path)) && NOT_CODES_WORDS[path] === undefined)).toEqual([])
    expect(Object.keys(NOT_CODES_WORDS).filter((path) => !writers.includes(path))).toEqual([])
  })
})
