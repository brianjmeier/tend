/**
 * The comment chrome, drawn from props: pins in every state at their own
 * place, named for what they are, a finger's hit zone, a dot over a small
 * shape; a composer that adds, rewrites, resolves, reopens and deletes
 * through the verbs it is handed, beside its pin or as the phone's sheet;
 * a panel that lists the batch, sends it to one session, hides the
 * resolved until asked, and prints the daemon's refusal.
 */

import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "../../test-support/render"

import type { BoardComment } from "../../../boards/src/board-comments"
import { CommentBar, CommentComposer, CommentPanel, CommentPins, COMPOSER_MAX_PX, PANEL_FLOAT_PX, PANEL_RESERVE_PX, panelReserveOf, PIN_SMALL_PX, type PinView } from "./BoardComments"
import { PIN_PX } from "./board-comment-layout"

afterEach(cleanup)

const names = { session: (id: string) => (id === "sess-plan" ? "Design agent" : id), station: (id: string) => id }
const NOW = Date.parse("2026-09-23T12:00:00Z")
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()

const draft: BoardComment = {
  id: "bc-1", target: { shape: "page", element: { selector: "#title", text: "Good ideas need room." }, at: { x: 450, y: 40 } },
  author: "user", body: "Make this heading shorter.", state: "draft", revision: 3, createdAt: ago(9),
}
const sent: BoardComment = {
  id: "bc-2", target: { shape: "note", at: { x: 150, y: 250 } }, author: "user", body: "Rename it to Parse.", state: "sent", revision: 3,
  createdAt: ago(8), sentAt: ago(5), to: "sess-plan",
  replies: [{ author: { session: "sess-plan" }, body: "Done — renamed.", at: ago(2) }],
}
const resolved: BoardComment = {
  ...sent, id: "bc-3", body: "Move it left.", state: "resolved", resolvedAt: ago(1), resolvedBy: { session: "sess-plan" }, replies: undefined,
}

const pins: PinView[] = [
  { id: "bc-1", number: 1, left: 100, top: 100, state: "draft", replies: 0, label: "Good ideas need room.", removed: false },
  { id: "bc-2", number: 2, left: 300, top: 200, state: "sent", replies: 1, label: "Rename it", removed: false },
  { id: "bc-3", number: 3, left: 500, top: 300, state: "resolved", replies: 0, label: "note · removed", removed: true },
]

describe("the pins", () => {
  test("every pin stands with its bottom-left corner on its anchor, says in its name what it is — its state, its replies, a shape removed, an element changed — and opens on a press", () => {
    const opened: string[] = []
    const view = render(<CommentPins pins={pins} open="bc-2" onOpen={(id) => opened.push(id)} />)
    const first = view.getByRole("button", { name: "Comment 1 (draft): Good ideas need room." })
    expect(first.style.left).toBe("100px")
    expect(first.style.top).toBe(`${100 - PIN_PX}px`)
    expect(first.getAttribute("data-state")).toBe("draft")
    expect(first.textContent).toBe("1")
    const second = view.getByRole("button", { name: "Comment 2 (sent · 1 reply): Rename it" })
    expect(second.getAttribute("aria-pressed")).toBe("true")
    const badge = second.querySelector("[data-replies]") as HTMLElement
    expect(badge.textContent).toBe("1")
    /* The count is legible: the sheet's fact size, never smaller. */
    expect(badge.className).toContain("text-fact")
    expect(badge.className).not.toMatch(/text-\[\d+px\]/)
    const third = view.getByRole("button", { name: "Comment 3 (resolved · shape removed): note · removed" })
    expect(third.getAttribute("title")).toContain("removed")
    expect(third.querySelector("svg")).not.toBeNull()
    fireEvent.click(first)
    expect(opened).toEqual(["bc-1"])
    /* Pins are chrome over the sheet: the sheet never sees their press. */
    expect(view.container.querySelector("[data-comment-pins]")?.className).toContain("pointer-events-none")
    expect(first.className).toContain("pointer-events-auto")
    /* A mouse's pin has no hit zone beyond itself. */
    expect(first.className).not.toContain("before:size-11")
    /* A stale one says so, by name and by title. */
    view.rerender(<CommentPins pins={[{ ...pins[0]!, state: "sent", stale: true }]} onOpen={() => {}} />)
    const stale = view.getByRole("button", { name: "Comment 1 (sent · element changed): Good ideas need room." })
    expect(stale.getAttribute("title")).toContain("element has changed")
    expect(stale.hasAttribute("data-stale")).toBe(true)
  })

  test("under a finger every pin takes a 44px hit zone; over a shape too small to share the room it draws as a dot; the comment being written stands as a pin that is not yet a button", () => {
    const opened: string[] = []
    const view = render(<CommentPins touch pins={[pins[0]!, { ...pins[1]!, small: true }, { id: "new", number: 4, left: 700, top: 400, state: "draft", replies: 0, label: "Rename it", removed: false, provisional: true }]} onOpen={(id) => opened.push(id)} />)
    const first = view.getByRole("button", { name: "Comment 1 (draft): Good ideas need room." })
    expect(first.className).toContain("before:size-11")
    expect(first.style.width).toBe(`${PIN_PX}px`)
    const dot = view.getByRole("button", { name: "Comment 2 (sent · 1 reply): Rename it" })
    expect(dot.style.width).toBe(`${PIN_SMALL_PX}px`)
    expect(dot.style.top).toBe(`${200 - PIN_SMALL_PX}px`)
    expect(dot.hasAttribute("data-small")).toBe(true)
    /* A dot has no number and no badge to swallow the shape with; its name says it all. */
    expect(dot.textContent).toBe("")
    expect(dot.querySelector("[data-replies]")).toBeNull()
    expect(dot.className).toContain("before:size-11")
    fireEvent.click(dot)
    expect(opened).toEqual(["bc-2"])
    const coming = view.getByRole("img", { name: "New comment (draft): Rename it" })
    expect(coming.getAttribute("data-comment-pin")).toBe("new")
    expect(coming.hasAttribute("data-provisional")).toBe(true)
    expect(coming.style.left).toBe("700px")
    expect(view.queryByRole("button", { name: /New comment/ })).toBeNull()
  })

  test("the panel takes a band of its own on a wide sheet, and the pins keep out of it; a narrow sheet keeps its drawing whole", () => {
    expect(panelReserveOf(1140)).toBe(PANEL_RESERVE_PX)
    expect(panelReserveOf(2.5 * PANEL_RESERVE_PX)).toBe(PANEL_RESERVE_PX)
    /* The iPad's sheet beside its chat, the phone: the bar instead. */
    expect(panelReserveOf(665)).toBe(0)
    expect(panelReserveOf(390)).toBe(0)
    const view = render(<CommentPins pins={pins} reserve={PANEL_RESERVE_PX} onOpen={() => {}} />)
    const layer = view.container.querySelector("[data-comment-pins]") as HTMLElement
    expect(layer.style.right).toBe(`${PANEL_RESERVE_PX}px`)
    expect(layer.className).toContain("overflow-hidden")
  })
})

describe("the composer", () => {
  const verbs = () => {
    const it = { added: [] as string[], rewritten: [] as string[], replied: [] as string[], deleted: 0, resolved: [] as boolean[], closed: 0 }
    return {
      it,
      props: {
        names, now: NOW, busy: false,
        onAdd: (body: string) => it.added.push(body),
        onRewrite: (body: string) => it.rewritten.push(body),
        onReply: (body: string) => { it.replied.push(body) },
        onDelete: () => { it.deleted += 1 },
        onResolve: (on: boolean) => it.resolved.push(on),
        onClose: () => { it.closed += 1 },
      },
    }
  }
  const beside = { kind: "beside" as const, anchor: { left: 100, top: 300 }, room: { width: 1000, height: 600 } }

  test("a new comment: its words go out as a draft on Add or ⌘↩, trimmed; empty words never do; Esc closes", () => {
    const { it, props } = verbs()
    const view = render(<CommentComposer place={beside} number={4} label="Good ideas need room." detail="#title" {...props} />)
    const dialog = view.getByRole("dialog", { name: "New comment" })
    /* Beside its pin, to the right, level with it. */
    expect(dialog.style.left).toBe(`${100 + PIN_PX + 12}px`)
    expect(dialog.style.top).toBe(`${300 - PIN_PX}px`)
    expect(dialog.textContent).toContain("Good ideas need room.")
    expect(dialog.textContent).toContain("Draft · not sent")
    const add = view.getByRole("button", { name: "Add" }) as HTMLButtonElement
    expect(add.disabled).toBe(true)
    const editor = view.getByLabelText("Comment") as HTMLTextAreaElement
    expect(document.activeElement).toBe(editor)
    fireEvent.change(editor, { target: { value: "   " } })
    expect(add.disabled).toBe(true)
    fireEvent.change(editor, { target: { value: "  Make it shorter.  " } })
    fireEvent.keyDown(editor, { key: "Enter", metaKey: true })
    expect(it.added).toEqual(["Make it shorter."])
    fireEvent.change(editor, { target: { value: "Second" } })
    fireEvent.click(view.getByRole("button", { name: "Add" }))
    expect(it.added).toEqual(["Make it shorter.", "Second"])
    fireEvent.keyDown(editor, { key: "Escape" })
    expect(it.closed).toBeGreaterThan(0)
  })

  test("a draft: its words stand in the editor; Save rewrites, an unchanged Save only closes, Delete deletes", () => {
    const { it, props } = verbs()
    const view = render(<CommentComposer place={beside} number={1} label="Good ideas need room." detail="#title" comment={draft} {...props} />)
    const editor = view.getByLabelText("Comment") as HTMLTextAreaElement
    expect(editor.value).toBe(draft.body)
    fireEvent.click(view.getByRole("button", { name: "Save" }))
    expect(it.rewritten).toEqual([])
    expect(it.closed).toBe(1)
    fireEvent.change(editor, { target: { value: "Make this heading much shorter." } })
    fireEvent.click(view.getByRole("button", { name: "Save" }))
    expect(it.rewritten).toEqual(["Make this heading much shorter."])
    fireEvent.click(view.getByRole("button", { name: "Delete draft" }))
    expect(it.deleted).toBe(1)
    expect(view.queryByRole("button", { name: "Resolve" })).toBeNull()
  })

  test("a sent comment: the words, where it went and when, the replies threaded under it by name and age; Resolve; a resolved one reopens", () => {
    const { it, props } = verbs()
    const view = render(<CommentComposer place={beside} number={2} label="Rename it" detail="note · rect" comment={sent} {...props} />)
    const dialog = view.getByRole("dialog", { name: "Comment 2" })
    expect(view.queryByLabelText("Comment")).toBeNull()
    expect(dialog.textContent).toContain("Rename it to Parse.")
    expect(dialog.textContent).toContain("sent to Design agent · 5m ago")
    const replies = within(view.getByRole("list", { name: "Replies" })).getAllByRole("listitem")
    expect(replies).toHaveLength(1)
    expect(replies[0]?.textContent).toContain("Design agent")
    expect(replies[0]?.textContent).toContain("2m ago")
    expect(replies[0]?.textContent).toContain("Done — renamed.")
    fireEvent.click(view.getByRole("button", { name: "Resolve" }))
    expect(it.resolved).toEqual([true])
    fireEvent.click(view.getByRole("button", { name: "Delete comment" }))
    expect(it.deleted).toBe(1)
    view.rerender(<CommentComposer place={beside} number={3} label="Move it" detail="note · rect" comment={resolved} {...props} error="The board holds no comment bc-3." />)
    expect(view.getByRole("dialog", { name: "Comment 3" }).textContent).toContain("resolved by Design agent 1m ago")
    fireEvent.click(view.getByRole("button", { name: "Reopen" }))
    expect(it.resolved).toEqual([true, false])
    expect(view.getByRole("alert").textContent).toBe("The board holds no comment bc-3.")
  })

  test("words are never lost: as the composer goes with words not yet handed out, a new comment's go out as a draft and a draft's rewrite as its rewrite; Add's and Save's never go out twice; a refusal hands them back", () => {
    const { it, props } = verbs()
    const view = render(<><button type="button">elsewhere</button><CommentComposer place={beside} number={4} label="Good ideas need room." detail="#title" {...props} /></>)
    fireEvent.change(view.getByLabelText("Comment"), { target: { value: "A thought, half typed" } })
    /* A press outside closes it, and the words go out as a draft. */
    fireEvent.pointerDown(view.getByText("elsewhere"))
    expect(it.closed).toBe(1)
    view.rerender(<button type="button">elsewhere</button>)
    expect(it.added).toEqual(["A thought, half typed"])
    /* Added by hand, then gone: not added again. */
    view.rerender(<CommentComposer place={beside} number={4} label="Good ideas need room." detail="#title" {...props} />)
    fireEvent.change(view.getByLabelText("Comment"), { target: { value: "Whole" } })
    fireEvent.click(view.getByRole("button", { name: "Add" }))
    view.rerender(<></>)
    expect(it.added).toEqual(["A thought, half typed", "Whole"])
    /* Refused, then gone: the words go out again rather than nowhere. */
    view.rerender(<CommentComposer place={beside} number={4} label="Good ideas need room." detail="#title" {...props} />)
    fireEvent.change(view.getByLabelText("Comment"), { target: { value: "Once more" } })
    fireEvent.click(view.getByRole("button", { name: "Add" }))
    view.rerender(<CommentComposer place={beside} number={4} label="Good ideas need room." detail="#title" {...props} error="The board already holds 200 comments." />)
    view.rerender(<></>)
    expect(it.added).toEqual(["A thought, half typed", "Whole", "Once more", "Once more"])
    /* Empty words go nowhere; a verb in flight keeps its own words. */
    view.rerender(<CommentComposer place={beside} number={4} label="Good ideas need room." detail="#title" {...props} />)
    view.rerender(<></>)
    view.rerender(<CommentComposer place={beside} number={4} label="Good ideas need room." detail="#title" {...props} busy />)
    view.rerender(<></>)
    expect(it.added).toHaveLength(4)
    /* A draft rewritten, then gone: its rewrite goes out; unchanged, nothing does. */
    view.rerender(<CommentComposer place={beside} number={1} label="Good ideas need room." detail="#title" comment={draft} {...props} />)
    fireEvent.change(view.getByLabelText("Comment"), { target: { value: "Make this heading much shorter." } })
    view.rerender(<></>)
    expect(it.rewritten).toEqual(["Make this heading much shorter."])
    view.rerender(<CommentComposer place={beside} number={1} label="Good ideas need room." detail="#title" comment={draft} {...props} />)
    view.rerender(<></>)
    expect(it.rewritten).toHaveLength(1)
    expect(it.added).toHaveLength(4)
  })

  test("a draft rewritten by another hand while it stands open here takes the field, and nothing goes out for words this hand never wrote; once typed in, the field is this hand's and its words go out", () => {
    const { it, props } = verbs()
    const view = render(<CommentComposer place={beside} number={1} label="Good ideas need room." detail="#title" comment={draft} {...props} />)
    const editor = view.getByLabelText("Comment") as HTMLTextAreaElement
    expect(editor.value).toBe("Make this heading shorter.")
    /* The iPad rewrites the draft; the desk's field follows. */
    const fromTheIpad = { ...draft, body: "Make this heading shorter, and warmer." }
    view.rerender(<CommentComposer place={beside} number={1} label="Good ideas need room." detail="#title" comment={fromTheIpad} {...props} />)
    expect(editor.value).toBe("Make this heading shorter, and warmer.")
    /* Save with nothing typed only closes; closing hands nothing back:
       the iPad's words are never reverted by a hand that wrote none. */
    fireEvent.click(view.getByRole("button", { name: "Save" }))
    expect(it.rewritten).toEqual([])
    expect(it.closed).toBe(1)
    view.rerender(<></>)
    expect(it.rewritten).toEqual([])
    /* Typed in here, the field is this hand's: another hand's rewrite no
       longer takes it, and the words go out as the composer goes. */
    view.rerender(<CommentComposer place={beside} number={1} label="Good ideas need room." detail="#title" comment={fromTheIpad} {...props} />)
    fireEvent.change(view.getByLabelText("Comment"), { target: { value: "Make it one line." } })
    view.rerender(<CommentComposer place={beside} number={1} label="Good ideas need room." detail="#title" comment={{ ...draft, body: "Two lines at most." }} {...props} />)
    expect((view.getByLabelText("Comment") as HTMLTextAreaElement).value).toBe("Make it one line.")
    view.rerender(<></>)
    expect(it.rewritten).toEqual(["Make it one line."])
    /* This hand's Save landed (the draft reads as the field does): the
       field is the draft's again, and follows the next hand's rewrite. */
    view.rerender(<CommentComposer place={beside} number={1} label="Good ideas need room." detail="#title" comment={draft} {...props} />)
    fireEvent.change(view.getByLabelText("Comment"), { target: { value: "Landed." } })
    fireEvent.click(view.getByRole("button", { name: "Save" }))
    expect(it.rewritten).toEqual(["Make it one line.", "Landed."])
    view.rerender(<CommentComposer place={beside} number={1} label="Good ideas need room." detail="#title" comment={{ ...draft, body: "Landed." }} {...props} />)
    view.rerender(<CommentComposer place={beside} number={1} label="Good ideas need room." detail="#title" comment={{ ...draft, body: "Landed, then warmed." }} {...props} />)
    expect((view.getByLabelText("Comment") as HTMLTextAreaElement).value).toBe("Landed, then warmed.")
    view.rerender(<></>)
    expect(it.rewritten).toEqual(["Make it one line.", "Landed."])
  })

  test("a thread's answer, written and not sent, is handed back as it is written and stands in the field when the thread opens again; sent, it is forgotten", () => {
    const { it, props } = verbs()
    const remembered: string[] = []
    const lands = (body: string, landed: () => void) => { it.replied.push(body); landed() }
    const view = render(<CommentComposer place={beside} number={2} label="Rename it" detail="note · rect" comment={sent} {...props} onReply={lands} onUnsent={(words) => remembered.push(words)} />)
    fireEvent.change(view.getByLabelText("Reply"), { target: { value: "Keep the kicker" } })
    expect(remembered).toEqual(["Keep the kicker"])
    view.rerender(<></>)
    expect(it.replied).toEqual([])
    view.rerender(<CommentComposer place={beside} number={2} label="Rename it" detail="note · rect" comment={sent} {...props} onReply={lands} unsent="Keep the kicker" onUnsent={(words) => remembered.push(words)} />)
    expect((view.getByLabelText("Reply") as HTMLTextAreaElement).value).toBe("Keep the kicker")
    fireEvent.click(view.getByRole("button", { name: "Reply" }))
    expect(it.replied).toEqual(["Keep the kicker"])
    expect(remembered).toEqual(["Keep the kicker", ""])
    expect((view.getByLabelText("Reply") as HTMLTextAreaElement).value).toBe("")
  })

  test("beside its pin the composer is bounded by the room, so a long thread scrolls inside it and its Reply field and buttons stay on the sheet", () => {
    const { props } = verbs()
    const long: BoardComment = { ...sent, replies: Array.from({ length: 12 }, (_, index) => ({ author: { session: "sess-plan" } as const, body: `Reply ${index + 1}, at some length so the thread runs long.`, at: ago(1) })) }
    const view = render(<CommentComposer place={beside} number={2} label="Rename it" detail="note · rect" comment={long} {...props} />)
    const dialog = view.getByRole("dialog", { name: "Comment 2" })
    /* Never as tall as the sheet: a composer that tall could only be laid
       over what it is about. The room's height when that is less. */
    expect(dialog.style.maxHeight).toBe(`${COMPOSER_MAX_PX}px`)
    expect(COMPOSER_MAX_PX).toBeLessThan(600 - 16)
    view.rerender(<CommentComposer place={{ ...beside, room: { width: 1000, height: 300 } }} number={2} label="Rename it" detail="note · rect" comment={long} {...props} />)
    expect(dialog.style.maxHeight).toBe(`${300 - 16}px`)
    view.rerender(<CommentComposer place={beside} number={2} label="Rename it" detail="note · rect" comment={long} {...props} />)
    expect(dialog.className).toContain("min-h-0")
    expect(dialog.className).toContain("overflow-hidden")
    /* The thread is what scrolls, and what gives way; the field and the
       buttons keep their room. */
    const thread = dialog.querySelector("[data-thread]") as HTMLElement
    expect(thread.className).toContain("overflow-y-auto")
    expect(thread.className).toContain("min-h-0")
    expect(thread.className).toContain("flex-auto")
    expect(thread.contains(view.getByRole("list", { name: "Replies" }))).toBe(true)
    expect(view.getByLabelText("Reply").className).toContain("shrink-0")
    expect(view.getByRole("button", { name: "Reply" }).closest(".shrink-0")).not.toBeNull()
    /* A room too small still leaves the composer usable. */
    view.rerender(<CommentComposer place={{ ...beside, room: { width: 400, height: 100 } }} number={2} label="Rename it" detail="note · rect" comment={long} {...props} />)
    expect(Number.parseFloat(dialog.style.maxHeight)).toBeGreaterThanOrEqual(120)
    /* The phone's sheet keeps its own bound. */
    view.rerender(<CommentComposer place={{ kind: "sheet" }} number={2} label="Rename it" detail="note · rect" comment={long} {...props} />)
    expect(dialog.className).toContain("max-h-[calc(100dvh-56px)]")
  })

  test("on the phone it is a bottom sheet under a scrim, and a press on the scrim closes it; a press on a pin does not", () => {
    const { it, props } = verbs()
    const view = render(
      <>
        <button type="button" data-comment-pin="bc-9">pin</button>
        <CommentComposer place={{ kind: "sheet" }} number={4} label="Good ideas need room." detail="#title" {...props} />
      </>,
    )
    const dialog = view.getByRole("dialog", { name: "New comment" })
    expect(dialog.className).toContain("fixed")
    expect(dialog.className).toContain("bottom-0")
    expect(dialog.style.left).toBe("")
    fireEvent.pointerDown(view.getByText("pin"))
    expect(it.closed).toBe(0)
    fireEvent.pointerDown(document.querySelector("[data-scrim]")!)
    expect(it.closed).toBe(1)
  })
})

describe("the panel", () => {
  const rows = [
    { comment: draft, number: 1, label: "Good ideas need room." },
    { comment: sent, number: 2, label: "Rename it" },
    { comment: resolved, number: 3, label: "Rename it" },
  ]
  const verbs = () => {
    const it = { sent: [] as (readonly string[])[], opened: [] as string[], deleted: [] as string[], closed: 0, shown: [] as boolean[], chosen: [] as string[], held: [] as [string, boolean][] }
    return {
      it,
      props: {
        names, rows, showResolved: false,
        onShowResolved: (on: boolean) => it.shown.push(on),
        onSend: (ids: readonly string[]) => { it.sent.push(ids) },
        onExclude: (id: string, held: boolean) => { it.held.push([id, held]) },
        onOpen: (id: string) => it.opened.push(id),
        onDelete: (id: string) => it.deleted.push(id),
        onClose: () => { it.closed += 1 },
      },
    }
  }

  test("lists the drafts then the sent, hides the resolved until the switch, sends the drafts it shows ticked to the one session by id, opens and removes rows", () => {
    const { it, props } = verbs()
    const second: BoardComment = { ...draft, id: "bc-4", body: "And the kicker." }
    const view = render(<CommentPanel layout="side" {...props} rows={[...rows, { comment: second, number: 4, label: "Good ideas need room." }]} recipient={{ to: "sess-plan", options: [{ id: "sess-plan", name: "Design agent" }] }} />)
    const panel = view.getByRole("complementary", { name: "Board comments" })
    expect(within(panel).getByRole("region", { name: "Drafts" }).textContent).toContain("Make this heading shorter.")
    expect(within(panel).getByRole("region", { name: "Sent" }).textContent).toContain("1 reply")
    expect(within(panel).queryByRole("region", { name: "Resolved" })).toBeNull()
    expect(panel.querySelector("[data-resolved-hidden]")?.textContent).toBe("1 resolved, hidden")
    expect(panel.textContent).toContain("To Design agent")
    expect(panel.textContent).toContain("All drafts go in one message.")
    /* Every draft is ticked to go; the send names exactly those ids. */
    const send = view.getByRole("button", { name: "Send comments (2)" }) as HTMLButtonElement
    expect(send.disabled).toBe(false)
    fireEvent.click(send)
    expect(it.sent).toEqual([["bc-1", "bc-4"]])
    /* Unticking one holds it back — fewer at once, when one message would be too big. */
    fireEvent.click(within(panel).getByRole("checkbox", { name: "Send draft 4" }))
    expect(it.held).toEqual([["bc-4", true]])
    view.rerender(<CommentPanel layout="side" {...props} rows={[...rows, { comment: second, number: 4, label: "Good ideas need room." }]} excluded={new Set(["bc-4"])} recipient={{ to: "sess-plan", options: [{ id: "sess-plan", name: "Design agent" }] }} />)
    expect(panel.textContent).toContain("1 of 2 drafts in one message.")
    fireEvent.click(view.getByRole("button", { name: "Send comments (1)" }))
    expect(it.sent).toEqual([["bc-1", "bc-4"], ["bc-1"]])
    view.rerender(<CommentPanel layout="side" {...props} rows={[...rows, { comment: second, number: 4, label: "Good ideas need room." }]} excluded={new Set(["bc-1", "bc-4"])} recipient={{ to: "sess-plan", options: [{ id: "sess-plan", name: "Design agent" }] }} />)
    expect((view.getByRole("button", { name: "Send comments (0)" }) as HTMLButtonElement).disabled).toBe(true)
    expect(panel.textContent).toContain("Every draft held back.")
    view.rerender(<CommentPanel layout="side" {...props} recipient={{ to: "sess-plan", options: [{ id: "sess-plan", name: "Design agent" }] }} />)
    fireEvent.click(view.getByRole("button", { name: "Open comment 2: Rename it" }))
    expect(it.opened).toEqual(["bc-2"])
    fireEvent.click(view.getByRole("button", { name: "Remove draft 1" }))
    expect(it.deleted).toEqual(["bc-1"])
    fireEvent.click(view.getByRole("switch", { name: "Show resolved" }))
    expect(it.shown).toEqual([true])
    view.rerender(<CommentPanel layout="side" {...props} showResolved recipient={{ to: "sess-plan", options: [] }} />)
    expect(within(panel).getByRole("region", { name: "Resolved" }).textContent).toContain("Move it left.")
    fireEvent.click(view.getByRole("button", { name: "Close comments" }))
    expect(it.closed).toBe(1)
  })

  test("the keyboard's place in the list survives every re-render: a reply landing, a draft unticked — the rows are the same elements", () => {
    const { it, props } = verbs()
    const to = { to: "sess-plan", options: [{ id: "sess-plan", name: "Design agent" }] }
    const view = render(<CommentPanel layout="side" {...props} recipient={to} />)
    const row = view.getByRole("button", { name: "Open comment 2: Rename it" })
    row.focus()
    expect(document.activeElement).toBe(row)
    /* A reply lands on the stream: the row is re-rendered, not remade. */
    const replied: BoardComment = { ...sent, replies: [...(sent.replies ?? []), { author: { session: "sess-plan" }, body: "And the kicker.", at: ago(1) }] }
    view.rerender(<CommentPanel layout="side" {...props} rows={[rows[0]!, { comment: replied, number: 2, label: "Rename it" }, rows[2]!]} recipient={to} />)
    expect(view.getByRole("button", { name: "Open comment 2: Rename it" })).toBe(row)
    expect(document.activeElement).toBe(row)
    expect(row.textContent).toContain("2 replies")
    /* A draft unticked with Space: the checkbox keeps focus, and the next
       Space ticks it again. */
    const tick = view.getByRole("checkbox", { name: "Send draft 1" }) as HTMLInputElement
    tick.focus()
    fireEvent.click(tick)
    expect(it.held).toEqual([["bc-1", true]])
    view.rerender(<CommentPanel layout="side" {...props} rows={[rows[0]!, { comment: replied, number: 2, label: "Rename it" }, rows[2]!]} excluded={new Set(["bc-1"])} recipient={to} />)
    expect(view.getByRole("checkbox", { name: "Send draft 1" })).toBe(tick)
    expect(document.activeElement).toBe(tick)
    expect(tick.checked).toBe(false)
    fireEvent.click(tick)
    expect(it.held).toEqual([["bc-1", true], ["bc-1", false]])
  })

  test("a station's board chooses its recipient among the sessions that may draw there; nothing sends until one is chosen; the refusal and the word both print", () => {
    const { it, props } = verbs()
    const options = [{ id: "s1", name: "Planner" }, { id: "s2", name: "Builder" }]
    const refusal = 'The session "s9" does not exist here; your drafts are kept.'
    const view = render(<CommentPanel layout="side" {...props} recipient={{ options, onChoose: (id) => it.chosen.push(id) }} error={refusal} />)
    expect((view.getByRole("button", { name: "Send comments (1)" }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(view.getByLabelText("Comment recipient"), { target: { value: "s2" } })
    expect(it.chosen).toEqual(["s2"])
    expect(view.getByRole("alert").textContent).toBe(refusal)
    view.rerender(<CommentPanel layout="side" {...props} recipient={{ to: "s2", options, onChoose: () => {} }} sent="Sent to Builder" />)
    expect((view.getByRole("button", { name: "Send comments (1)" }) as HTMLButtonElement).disabled).toBe(false)
    expect(view.getByRole("status").textContent).toBe("Sent to Builder")
    /* No session at all: said plainly. */
    view.rerender(<CommentPanel layout="side" {...props} rows={[]} recipient={{ options: [] }} />)
    expect(view.getByRole("complementary").textContent).toContain("No session can take these comments.")
    expect(view.getByRole("complementary").textContent).toContain("Press a shape, or an element inside a page")
  })

  test("the phone's bar counts the drafts and sends; its list is the panel as a sheet", () => {
    let sent = 0
    let listed = 0
    const view = render(<CommentBar drafts={2} toName="Design agent" bottom={206} onSend={() => { sent += 1 }} onList={() => { listed += 1 }} />)
    const bar = view.container.querySelector("[data-comment-bar]") as HTMLElement
    expect(bar.style.bottom).toBe("206px")
    expect(bar.textContent).toContain("2 drafts · to Design agent")
    fireEvent.click(view.getByRole("button", { name: "Send comments (2)" }))
    fireEvent.click(view.getByRole("button", { name: "Comment list" }))
    expect([sent, listed]).toEqual([1, 1])
    view.rerender(<CommentBar drafts={0} bottom={206} onSend={() => {}} onList={() => {}} />)
    expect((view.getByRole("button", { name: "Send comments (0)" }) as HTMLButtonElement).disabled).toBe(true)
    cleanup()
    const { props } = verbs()
    const sheet = render(<CommentPanel layout="sheet" {...props} recipient={{ to: "sess-plan", options: [] }} />)
    expect(sheet.getByRole("complementary", { name: "Board comments" }).className).toContain("fixed")
    expect(document.querySelector("[data-scrim]")).not.toBeNull()
  })

  test("a sheet too narrow for the band, on the desk or the iPad: the list stands afloat inside the sheet where the bar stood — never over the chat or the sidebar, under no scrim", () => {
    const { props } = verbs()
    const view = render(<CommentPanel layout="float" bottom={62} {...props} recipient={{ to: "sess-plan", options: [] }} />)
    const panel = view.getByRole("complementary", { name: "Board comments" })
    expect(panel.getAttribute("data-comment-panel")).toBe("float")
    expect(panel.className).toContain("absolute")
    expect(panel.className).not.toContain("fixed")
    expect(panel.className).not.toContain("inset-x-0")
    expect(panel.className).toContain("right-3")
    expect(panel.style.bottom).toBe("62px")
    expect(panel.style.width).toBe(`${PANEL_FLOAT_PX}px`)
    expect(panel.className).toContain("max-w-[calc(100%-24px)]")
    /* Never up into the tabs. */
    expect(panel.style.maxHeight).toBe("calc(100% - 122px)")
    expect(document.querySelector("[data-scrim]")).toBeNull()
    /* The Send button is in the list's own foot, beside its rows. */
    expect(within(panel).getByRole("button", { name: "Send comments (1)" })).not.toBeNull()
  })
})
