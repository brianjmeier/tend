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

const nameOf = (sessionId: string): string => `name of ${sessionId}`

const textOf = (html: string): string => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()

test("an open ask that waits reads as waiting on the person, with its options, the recommended first, and a field for their own words", () => {
  const html = asksWidgetHtmlOf([ask("ask:1")], nameOf)
  expect(textOf(html)).toBe("Questions 1 open Choosing storage · asked 14:02 UTC · waiting on you 1. Which database? Postgres — Keeps joins recommended SQLite — Single file Answer")
  expect(html).toContain('<form id="ask:1"')
  expect(html).toContain('<span class="tend-chip is-warn">1 open</span>')
  expect(html).toContain('<input type="radio" name="q0" value="Postgres">')
  expect(html).toContain('name="q0-own"')
  expect(html).toContain('placeholder="Or answer in your own words"')
  expect(html).not.toContain("<script")
  expect(html).not.toContain("data-tend-")
})

test("an ask that went on assuming says what it assumed, and the open count stays quiet when nothing waits", () => {
  const html = asksWidgetHtmlOf([ask("ask:1", { wait: { waits: false, assumption: "Postgres" }, questions: [{ question: "Name?", options: [], answer: { kind: "words" } }] })], nameOf)
  expect(textOf(html)).toBe("Questions 1 open Choosing storage · asked 14:02 UTC · going on assuming: Postgres 1. Name? Answer")
  expect(html).toContain('<span class="tend-chip">1 open</span>')
  expect(html).not.toContain('type="radio"')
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
  ], nameOf)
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
      questions: [{ question: "<script>q</script>", options: [{ label: '"><script>l</script>', consequence: "<b>c</b>" }], answer: { kind: "words" } }],
    }),
  ], nameOf)
  expect(html).not.toContain("<script")
  expect(html).not.toContain("<img")
  expect(html).not.toContain("<b>")
  expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;")
  expect(html).toContain("&quot;&gt;&lt;script&gt;l&lt;/script&gt;")
})

const heavy = (id: string, over: Partial<SessionAsk> = {}): SessionAsk => ask(id, {
  context: "&".repeat(600),
  wait: { waits: false, assumption: "&".repeat(300) },
  questions: Array.from({ length: 5 }, () => ({
    question: "&".repeat(600),
    answer: { kind: "words" as const },
    options: Array.from({ length: 6 }, () => ({ label: "&".repeat(80), consequence: "&".repeat(200) })),
  })),
  ...over,
})

test("asks at every limit, many of them and heavy with characters that escape, still draw a page under the board's cap, shortened with an ellipsis and with the rest counted", () => {
  const opens = Array.from({ length: 30 }, (_, index) => heavy(`ask:${index}`, { askedAt: `2026-10-21T14:${String(index).padStart(2, "0")}:00.000Z` }))
  const answered = Array.from({ length: 20 }, (_, index) => heavy(`done:${index}`, { answer: { at: `2026-10-21T15:${String(index).padStart(2, "0")}:00.000Z`, by: { kind: "person" }, values: Array.from({ length: 5 }, () => "&".repeat(4000)), delivery: { kind: "delivered", at: "2026-10-21T16:00:00.000Z" } } }))
  const html = asksWidgetHtmlOf([...opens, ...answered], nameOf)
  expect(html.length).toBeLessThanOrEqual(131_072)
  expect(html).toContain("…")
  expect(html).toContain('id="ask:0"')
  expect(html.match(/<form /g)!.length).toBeLessThanOrEqual(8)
  expect(html.match(/<form /g)!.length).toBeLessThan(30)
  expect(html).toMatch(/and \d+ more open questions/)
  expect(html).toContain("30 open")
})

test("a single ask at every limit is shown whole in its place, nothing of it shortened", () => {
  const html = asksWidgetHtmlOf([heavy("ask:1")], nameOf)
  expect(html.length).toBeLessThanOrEqual(131_072)
  expect(html).not.toContain("more open")
  expect(html).toContain("&amp;".repeat(600))
  expect(html).toContain("&amp;".repeat(300))
  expect(html).toContain("&amp;".repeat(200))
})

const signIn = (id: string, over: Partial<SessionAsk> = {}): SessionAsk => ask(id, {
  raisedBy: { kind: "tend", purpose: { kind: "sign-in", machine: "local", program: "claude-code", account: "own" } },
  context: "Claude Code (your own account) is signed out on this machine.",
  questions: [{ question: "Sign in to Claude Code (your own account): open the sign-in page, sign in there, and paste the code it shows.", options: [], answer: { kind: "secret" } }],
  ...over,
})

test("a sign-in question shows a code field, the button that opens the sign-in page and the Answer button, and carries no address", () => {
  const html = asksWidgetHtmlOf([signIn("ask:s1")], nameOf)
  expect(html).toContain('<input type="password" name="q0-own"')
  expect(html).toContain("<label>Code ")
  expect(html).toContain('<button type="button" id="open-ask:s1" class="tend-chip">Open the sign-in page</button>')
  expect(html).toContain('<button type="submit">Answer</button>')
  expect(html).not.toContain('type="text"')
  expect(html).not.toContain("http")
})

test("an answered sign-in question reads Signed in", () => {
  const html = asksWidgetHtmlOf([signIn("ask:s1", { answer: { at: "2026-10-21T14:05:00.000Z", by: { kind: "person" }, values: ["Signed in"], delivery: { kind: "delivered", at: "2026-10-21T14:05:00.000Z" } } })], nameOf)
  expect(textOf(html)).toContain("→ Signed in")
  expect(html).not.toContain('type="password"')
})
