import { expect, test } from "bun:test"

import type { SessionAsk } from "../../../../packages/protocol/src/session-ask"
import { asksWidgetHtmlOf } from "./asks-widget"

const ask = (id: string, over: Partial<SessionAsk> = {}): SessionAsk => ({
  id,
  askedAt: "2026-10-21T14:02:00.000Z",
  raisedBy: { kind: "agent" },
  context: "Choosing storage",
  questions: [{ question: "Which database?", options: [{ label: "Postgres", consequence: "Keeps joins" }, { label: "SQLite", consequence: "Single file" }], answer: { kind: "words" } }],
  wait: { waits: true },
  answer: null,
  ...over,
})

const textOf = (html: string): string => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()

test("an open ask reads as a block to comment on, not a form: waiting on the person, its options listed with the recommended one marked", () => {
  const html = asksWidgetHtmlOf([ask("ask:1")])
  expect(textOf(html)).toBe("Questions 1 open Choosing storage · asked 14:02 UTC · waiting on you 1. Which database? Postgres recommended Keeps joins SQLite Single file")
  expect(html).not.toContain("<form")
  expect(html).not.toContain("<input")
  expect(html).not.toContain("<textarea")
  expect(html).not.toContain("<button")
  expect(html).toContain('<div id="ask:1" class="tend-callout is-warn">')
  expect(html).toContain('<div id="asked-ask-1">')
  expect(html).toContain('<div id="asked-ask-1-q1">')
  expect(html).toContain('<span class="tend-chip is-warn">1 open</span>')
  expect(html).toMatch(/<ul><li>Postgres <span class="tend-chip">recommended<\/span><div[^>]*>Keeps joins<\/div><\/li><li>SQLite<div[^>]*>Single file<\/div><\/li><\/ul>/)
  expect(html).not.toContain("<script")
  expect(html).not.toContain("data-tend-")
})

test("an ask that went on assuming says what it assumed, and the open count stays quiet when nothing waits", () => {
  const html = asksWidgetHtmlOf([ask("ask:1", { wait: { waits: false, assumption: "Postgres" }, questions: [{ question: "Name?", options: [], answer: { kind: "words" } }] })])
  expect(textOf(html)).toBe("Questions 1 open Choosing storage · asked 14:02 UTC · going on assuming: Postgres 1. Name?")
  expect(html).toContain('<span class="tend-chip">1 open</span>')
  expect(html).not.toContain("<ul>")
})

test("an open ask names the work that relies on its assumption", () => {
  const html = asksWidgetHtmlOf([ask("ask:1", { wait: { waits: false, assumption: "Postgres" }, reliesOn: ["slice 2", "PR #12"] })])
  expect(textOf(html)).toContain("Relies on: slice 2 · PR #12")
  expect(textOf(asksWidgetHtmlOf([ask("ask:2")]))).not.toContain("Relies on")
})

test("line breaks in what the agent wrote and in the answers stay, escaped, each consequence on its own line", () => {
  const html = asksWidgetHtmlOf([
    ask("ask:1", { context: "Doing\nthis", wait: { waits: false, assumption: "one\ntwo" }, questions: [{ question: "Which\nlease?", options: [{ label: "Per worker", consequence: "Keeps it\n<script>alert(1)</script>" }], answer: { kind: "words" } }] }),
    ask("ask:2", { answer: { at: "2026-10-21T14:05:00.000Z", by: { kind: "person" }, values: ["line one\nline two"], delivery: { kind: "delivered", at: "2026-10-21T14:05:00.000Z" } } }),
  ])
  expect(html).toContain("white-space:pre-wrap")
  expect(html).toContain("Keeps it\n&lt;script&gt;alert(1)&lt;/script&gt;")
  expect(html).not.toContain("<script")
  expect(html).toContain("Doing\nthis")
  expect(html).toContain("one\ntwo")
  expect(html).toContain("Which\nlease?")
  expect(html).toContain("line one\nline two")
  expect(html).toMatch(/Per worker <span class="tend-chip">recommended<\/span><div[^>]*>Keeps it/)
})

test("open asks run oldest first and answered ones sit closed beneath, newest first, at most five, each with its answer and how it was delivered", () => {
  const answered = (id: string, at: string, delivery: NonNullable<SessionAsk["answer"]>["delivery"]) =>
    ask(id, { askedAt: "2026-10-21T13:00:00.000Z", answer: { at, by: { kind: "person" }, values: [`value of ${id}`], delivery } })
  const html = asksWidgetHtmlOf([
    ask("ask:late", { askedAt: "2026-10-21T15:00:00.000Z" }),
    ask("ask:early", { askedAt: "2026-10-21T14:00:00.000Z" }),
    answered("a1", "2026-10-21T14:01:00.000Z", { kind: "delivered", at: "2026-10-21T14:01:01.000Z" }),
    answered("a2", "2026-10-21T14:02:00.000Z", { kind: "pending" }),
    answered("a3", "2026-10-21T14:03:00.000Z", { kind: "failed", detail: "the agent is gone" }),
    answered("a4", "2026-10-21T14:04:00.000Z", { kind: "delivered", at: "2026-10-21T14:04:01.000Z" }),
    answered("a5", "2026-10-21T14:05:00.000Z", { kind: "delivered", at: "2026-10-21T14:05:01.000Z" }),
    answered("a6", "2026-10-21T14:06:00.000Z", { kind: "delivered", at: "2026-10-21T14:06:01.000Z" }),
  ])
  expect(html.indexOf('id="ask:early"')).toBeLessThan(html.indexOf('id="ask:late"'))
  expect(html.match(/<details>/g)).toHaveLength(5)
  expect(html).not.toContain("value of a1")
  const order = ["a6", "a5", "a4", "a3", "a2"].map((id) => html.indexOf(`value of ${id}`))
  expect([...order].sort((left, right) => left - right)).toEqual(order)
  expect(html).toContain("Which database? · answered 14:06 UTC")
  expect(html).toContain("Which database? → value of a6")
  expect(html).toContain("not delivered: the agent is gone")
  expect(html).toContain("waiting to deliver")
  expect(html).toContain("delivered")
  expect(html.indexOf("<details>")).toBeGreaterThan(html.indexOf('id="ask:late"'))
})

test("everything an asker wrote is escaped", () => {
  const html = asksWidgetHtmlOf([
    ask("ask:<x>", {
      context: "<script>alert(1)</script>",
      wait: { waits: false, assumption: "<img src=x onerror=1>" },
      reliesOn: ["<i>slice 2</i>"],
      questions: [{ question: "<script>q</script>", options: [{ label: '"><script>l</script>', consequence: "<b>c</b>" }], answer: { kind: "words" } }],
    }),
  ])
  expect(html).not.toContain("<script")
  expect(html).not.toContain("<img")
  expect(html).not.toContain("<b>")
  expect(html).not.toContain("<i>")
  expect(html).toContain("&lt;i&gt;slice 2&lt;/i&gt;")
  expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;")
  expect(html).toContain("&quot;&gt;&lt;script&gt;l&lt;/script&gt;")
})

const heavy = (id: string, over: Partial<SessionAsk> = {}, letter = "&"): SessionAsk => ask(id, {
  context: letter.repeat(2000),
  wait: { waits: false, assumption: letter.repeat(800) },
  reliesOn: Array.from({ length: 10 }, () => letter.repeat(200)),
  questions: Array.from({ length: 5 }, () => ({
    question: letter.repeat(1500),
    answer: { kind: "words" as const },
    options: Array.from({ length: 6 }, () => ({ label: letter.repeat(120), consequence: letter.repeat(800) })),
  })),
  ...over,
})

test("asks at every limit, many of them and heavy with characters that escape, still draw a page under the board's cap, shortened with an ellipsis and with the rest counted", () => {
  const opens = Array.from({ length: 30 }, (_, index) => heavy(`ask:${index}`, { askedAt: `2026-10-21T14:${String(index).padStart(2, "0")}:00.000Z` }))
  const answered = Array.from({ length: 20 }, (_, index) => heavy(`done:${index}`, { answer: { at: `2026-10-21T15:${String(index).padStart(2, "0")}:00.000Z`, by: { kind: "person" }, values: Array.from({ length: 5 }, () => "&".repeat(4000)), delivery: { kind: "delivered", at: "2026-10-21T16:00:00.000Z" } } }))
  const html = asksWidgetHtmlOf([...opens, ...answered])
  expect(html.length).toBeLessThanOrEqual(131_072)
  expect(html).toContain("…")
  expect(html).toContain('id="ask:0"')
  expect(html.match(/<div id="ask:/g)!.length).toBeLessThanOrEqual(8)
  expect(html.match(/<div id="ask:/g)!.length).toBeLessThan(30)
  expect(html).toMatch(/and \d+ more open questions/)
  expect(html).toContain("30 open")
})

test("a single ask at every limit, in words, is shown whole in its place, nothing of it shortened", () => {
  const html = asksWidgetHtmlOf([heavy("ask:1", {}, "w")])
  expect(html.length).toBeLessThanOrEqual(131_072)
  expect(html).not.toContain("more open")
  expect(html).not.toContain("…")
  expect(html).toContain("w".repeat(2000))
  expect(html).toContain("w".repeat(1500))
  expect(html).toContain("w".repeat(800))
})

test("a single ask too heavy with escaping characters for the board is drawn shortened under the cap, still answerable", () => {
  const html = asksWidgetHtmlOf([heavy("ask:1")])
  expect(html.length).toBeLessThanOrEqual(131_072)
  expect(html).toContain("…")
  expect(html).toContain('<div id="asked-ask-1-q5">')
})

const signIn = (id: string, over: Partial<SessionAsk> = {}): SessionAsk => ask(id, {
  raisedBy: { kind: "tend", purpose: { kind: "sign-in", machine: "local", program: "claude-code", account: "own" } },
  context: "Claude Code (your own account) is signed out on this machine.",
  questions: [{ question: "Sign in to Claude Code (your own account): open the sign-in page, sign in there, and paste the code it shows.", options: [], answer: { kind: "secret" } }],
  ...over,
})

test("a sign-in question shows a code field, the button that opens the sign-in page and the Answer button, and carries no address", () => {
  const html = asksWidgetHtmlOf([signIn("ask:s1")])
  expect(html).toContain('<input type="password" name="q0-own"')
  expect(html).toContain("<label>Code ")
  expect(html).toContain('<button type="button" id="open-ask:s1" class="tend-chip">Open the sign-in page</button>')
  expect(html).toContain('<button type="submit">Answer</button>')
  expect(html).not.toContain('type="text"')
  expect(html).not.toContain("http")
})

test("a sign-in question keeps its form beside a question to comment on, and gives no element a comment could answer it through", () => {
  const html = asksWidgetHtmlOf([signIn("ask:s1"), ask("ask:2")])
  expect(html).toContain('<form id="ask:s1"')
  expect(html).not.toContain("asked-ask-s1")
  expect(html.match(/<form /g)).toHaveLength(1)
})

test("an answered sign-in question reads Signed in", () => {
  const html = asksWidgetHtmlOf([signIn("ask:s1", { answer: { at: "2026-10-21T14:05:00.000Z", by: { kind: "person" }, values: ["Signed in"], delivery: { kind: "delivered", at: "2026-10-21T14:05:00.000Z" } } })])
  expect(textOf(html)).toContain("→ Signed in")
  expect(html).not.toContain('type="password"')
})

test("a long field shows its preview over several lines and a control that opens its full text; a short one shows none", () => {
  const preview = `Keeps the lease per worker.\n${"r".repeat(570)}…`
  const html = asksWidgetHtmlOf([ask("ask:1", {
    questions: [{ question: "Which lease?", options: [{ label: "Per worker", consequence: preview }, { label: "Shared", consequence: "One lease" }], answer: { kind: "words" } }],
    files: { "q1.o1.consequence": { type: "file", machine: "local", id: "f1.txt", name: "ask-q1.o1.consequence-1.txt", mimeType: "text/plain", sizeBytes: 5000 } },
  })])
  expect(html).toContain(`<div class="tend-meta" style="white-space:pre-wrap">${preview} <button type="button" id="open-ask:1~q1.o1.consequence" class="tend-chip">Open the full text</button></div>`)
  expect(html.match(/Open the full text/g)).toHaveLength(1)
  expect(html).not.toContain("maxlength=\"4000\"")
})
