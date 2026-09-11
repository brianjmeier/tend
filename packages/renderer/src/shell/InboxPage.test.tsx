import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"

import type { TendInboxItem } from "../../../protocol/src/client"
import { InboxPage } from "./InboxPage"

const NOW = new Date(2026, 8, 3, 12, 0, 0).getTime()

const item = (id: string, overrides: Partial<TendInboxItem> = {}): TendInboxItem => ({
  id,
  kind: "needs",
  title: id,
  what: "asks a question",
  source: "Workers · Extract › deadline worker",
  contextId: "workers",
  at: new Date(NOW - 41 * 60_000).toISOString(),
  read: false,
  needsYou: true,
  unresolved: true,
  target: { kind: "session", id },
  ...overrides,
})

afterEach(cleanup)

describe("the Inbox page", () => {
  test("prints the subtitle, the buckets and the rows; a click opens the target and marks it read", () => {
    const opened: string[] = []
    const read: string[] = []
    const yesterday = new Date(NOW - 30 * 3_600_000).toISOString()
    const view = render(
      <InboxPage
        items={[
          item("deadline worker", { what: "asks: two scopes for THE-4335 — which one?" }),
          item("#3075", { kind: "pr", at: yesterday, target: { kind: "desk", contextId: "prs", key: "3075" } }),
        ]}
        now={NOW}
        onOpen={(each, how) => opened.push(`${each.id}:${how}`)}
        onRead={(each) => read.push(each.id)}
        onReadAll={() => read.push("all")}
        onRetry={() => {}}
      />,
    )
    expect(view.getByText("2 unread · 2 need you")).toBeDefined()
    expect(view.getByText("Today")).toBeDefined()
    expect(view.getByText("Earlier")).toBeDefined()
    expect(view.getByText("41m")).toBeDefined()
    /* The word says needs you; the sentence is the question alone, no 'asks:' (review 4.2). */
    expect(view.getByText("two scopes for THE-4335 — which one?")).toBeDefined()
    expect(view.queryByText(/^asks:/)).toBeNull()
    fireEvent.click(view.getByText("deadline worker"))
    expect(opened).toEqual(["deadline worker:replace"])
    fireEvent.click(view.getAllByRole("button", { name: "Open beside" })[0]!)
    expect(opened).toEqual(["deadline worker:replace", "deadline worker:beside"])
    fireEvent.click(view.getAllByRole("button", { name: "Mark read" })[1]!)
    expect(read).toEqual(["#3075"])
    fireEvent.click(view.getByRole("button", { name: "Mark all read" }))
    expect(read).toEqual(["#3075", "all"])
  })

  test("Needs you keeps a read request until it settles and hides the ones that came back; the empty lines name the filter", () => {
    const props = { now: NOW, onOpen: () => {}, onRead: () => {}, onReadAll: () => {}, onRetry: () => {} }
    const view = render(
      <InboxPage
        items={[item("a", { read: true }), item("b", { kind: "returned", needsYou: false, unresolved: false })]}
        {...props}
      />,
    )
    expect(view.getByText("b")).toBeDefined()
    /* The filters are one choice among two (TDA-40): radios, the chosen
       one washed, neither bordered. */
    fireEvent.click(view.getByRole("radio", { name: "Needs you" }))
    expect(view.getByRole("radio", { name: "Needs you" }).getAttribute("aria-checked")).toBe("true")
    expect(view.queryByText("b")).toBeNull()
    /* Read is not resolved (D-06): the opened request is still actionable. */
    expect(view.getByText("a")).toBeDefined()
    fireEvent.click(view.getByRole("radio", { name: "All" }))
    expect(view.getByText("a")).toBeDefined()
    view.unmount()
    const settled = render(<InboxPage items={[item("a", { read: true, unresolved: false })]} {...props} />)
    fireEvent.click(settled.getByRole("radio", { name: "Needs you" }))
    expect(settled.getByText("Nothing needs you")).toBeDefined()
  })

  test("a read request wears one word and keeps its Reply; a settled one prints settled and offers none; Mark all read never resolves", () => {
    const replied: string[] = []
    const reply = { action: "answer", input: { request: "a", answer: "yes" } }
    const view = render(
      <InboxPage
        items={[item("a", { read: true, reply }), item("b", { read: true, unresolved: false, reply })]}
        now={NOW}
        onOpen={() => {}}
        onRead={() => {}}
        onReadAll={() => {}}
        onRetry={() => {}}
        onReply={(each) => replied.push(each.id)}
      />,
    )
    /* Everything is read, and one still needs you: the count says so and
       Mark all read has nothing left to mark — reading never resolved it. */
    expect(view.getByText("0 unread · 1 need you")).toBeDefined()
    expect((view.getByRole("button", { name: "Mark all read" }) as HTMLButtonElement).disabled).toBe(true)
    expect(view.getByText("needs you")).toBeDefined()
    /* Read is the dot and the weight, never a second word (review 4.3). */
    expect(view.queryByText("read")).toBeNull()
    expect(view.getByText("settled")).toBeDefined()
    expect(view.getAllByRole("button", { name: "Reply" })).toHaveLength(1)
    fireEvent.click(view.getByRole("button", { name: "Reply" }))
    expect(replied).toEqual(["a"])
    fireEvent.click(view.getByRole("radio", { name: "Needs you" }))
    expect(view.getByText("a")).toBeDefined()
    expect(view.queryByText("b")).toBeNull()
  })

  test("a row whose target left the snapshot wears 'gone' — the one word — and keeps the real verbs: Open · Mark read, no Retry", () => {
    const opened: string[] = []
    const read: string[] = []
    const view = render(
      <InboxPage
        items={[item("review worker", { target: { kind: "session", id: "c-review" } })]}
        contexts={[{ id: "workers", sessions: [{ id: "c-deadline" }] }]}
        now={NOW}
        onOpen={(each, how) => opened.push(`${each.id}:${how}`)}
        onRead={(each) => read.push(each.id)}
        onReadAll={() => {}}
        onRetry={() => {}}
      />,
    )
    expect(view.getByText("gone")).toBeDefined()
    expect(view.queryByText("needs you")).toBeNull()
    expect(view.queryByText("unavailable")).toBeNull()
    /* Gone is the word, not the filter: the row is still open, so Needs you still lists it. */
    expect(view.getByText("1 unread · 1 need you")).toBeDefined()
    expect(view.queryByRole("button", { name: "Retry" })).toBeNull()
    expect(view.queryByRole("button", { name: "Reply" })).toBeNull()
    fireEvent.click(view.getByText("review worker"))
    fireEvent.click(view.getByRole("button", { name: "Open beside" }))
    expect(opened).toEqual(["review worker:replace", "review worker:beside"])
    fireEvent.click(view.getByRole("button", { name: "Mark read" }))
    expect(read).toEqual(["review worker"])
  })

  test("a failed launch offers Retry instead of open beside", () => {
    const retried: string[] = []
    const view = render(
      <InboxPage
        items={[item("fix lane for #3202", { kind: "failed", needsYou: false, target: { kind: "page", contextId: "prs" } })]}
        now={NOW}
        onOpen={() => {}}
        onRead={() => {}}
        onReadAll={() => {}}
        onRetry={(each) => retried.push(each.id)}
      />,
    )
    expect(view.queryByRole("button", { name: "Open beside" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Retry" }))
    expect(retried).toEqual(["fix lane for #3202"])
  })
})
