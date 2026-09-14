import "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { DefaultConversationWidget } from "../../../kit/src/conversation"
import type { ConversationContentRef } from "../../../protocol/src/conversation-pages"
import { ConversationWidgets } from "./ConversationWidgets"

afterEach(cleanup)
test("opaque widget keys stay in their placement and complete accepted lines remain discoverable", () => {
  const widgets = [{ key: "anything", placement: "aboveEditor" as const, lines: Array.from({ length: 15 }, (_, i) => `Line ${i}`) }, { key: "", placement: "belowEditor" as const, lines: ["Lower widget"] }]
  const view = render(<ConversationWidgets widgets={widgets} placement="aboveEditor" component={DefaultConversationWidget} sessionId="s" epoch={1} onOpen={() => {}} />)
  expect(view.queryByText("Lower widget")).toBeNull()
  expect(view.container.textContent?.includes("Line 14")).toBe(false)
  fireEvent.click(view.getByRole("button", { name: "Show complete widget" }))
  expect(view.container.textContent?.includes("Line 14")).toBe(true)
  view.rerender(<ConversationWidgets widgets={widgets} placement="belowEditor" component={DefaultConversationWidget} sessionId="s" epoch={1} onOpen={() => {}} />)
  expect(view.getByText("Lower widget")).toBeDefined()
})

test("deferred widget content opens the existing reference only from the upper boundary", () => {
  const content = { id: "opaque-full-widgets" } as ConversationContentRef
  let opened: ConversationContentRef | null = null
  const view = render(<ConversationWidgets widgets={[]} placement="aboveEditor" component={DefaultConversationWidget} sessionId="s" epoch={1} deferred={content} onOpen={value => { opened = value }} />)
  fireEvent.click(view.getByRole("button", { name: "Open complete widgets" }))
  expect<ConversationContentRef | null>(opened).toBe(content)
  view.rerender(<ConversationWidgets widgets={[]} placement="belowEditor" component={DefaultConversationWidget} sessionId="s" epoch={1} deferred={content} onOpen={() => {}} />)
  expect(view.queryByRole("button")).toBeNull()
})
