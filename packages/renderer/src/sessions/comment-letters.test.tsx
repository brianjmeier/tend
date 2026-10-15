import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../test-support/render"

import { Desk, type BoardAim } from "../../../kit/src/desk"
import type { ChatEntry } from "../chat/chat-session"
import { Entry } from "./Transcript"

afterEach(cleanup)

describe("board comments the person sent, inside the Desk that holds the board", () => {
  const entry = (holder: string): ChatEntry => ({
    kind: "said",
    key: "c1",
    entryId: null,
    said: { letters: [{
      from: { kind: "user" },
      mail: { via: null, press: null, tags: [], revision: 5 },
      content: {
        kind: "board-comments",
        board: { id: "review", name: "Roles page", holder: { kind: "session", id: holder }, revision: 9 },
        comments: [{ id: "bc-1", shape: "doc", element: { selector: "#save", text: "Save" }, body: "Make this the primary action." }],
      },
    }] },
  })
  const opened = (holder: string) => {
    const aims: (BoardAim | null)[] = []
    const view = render(<Desk label="Planner" sessionId="s1" boardOpen={false} chat={<Entry entry={entry(holder)} />} board={(aim) => { aims.push(aim); return <div>Drawing</div> }} />)
    fireEvent.click(view.container.querySelector('[data-turn="said"] [aria-expanded]') as HTMLElement)
    return { view, aims }
  }

  test("each comment opens the board on the element it points at", () => {
    const { view, aims } = opened("s1")
    expect(view.queryByText("Drawing")).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Save" }))
    expect(view.getByText("Drawing")).toBeDefined()
    expect(aims.at(-1)).toMatchObject({ board: "review", shape: "doc", selector: "#save" })
  })

  test("a board this Desk does not hold names the place without opening anything", () => {
    const { view } = opened("s-other")
    expect(view.queryByRole("button", { name: "Save" })).toBeNull()
    expect(view.container.querySelector("[data-comment-place]")!.textContent).toBe("Save")
  })
})
