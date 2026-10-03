
import "../testing/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, renderHook } from "../../../../packages/renderer/test-support/render"

import { restoreRegion, tuckRegion } from "tend/kit"

import { FIRST_DESK, settleLayout, writeArrangement, type DeskArrangement, type DeskCapacity } from "./desk-arrangement"
import { useDeskStanding } from "./desk-standing"

afterEach(cleanup)

const whole: DeskCapacity = { files: true, board: true, chat: true }
const even: DeskArrangement = {
  opened: ["files", "board", "chat"],
  layout: { sizes: { files: 6, board: 4, chat: 3 }, tucked: [] },
}
const chatOnTheRail: DeskArrangement = settleLayout(even, { sizes: even.layout.sizes, tucked: ["chat"] })

const stand = ({ revision, remembered, given, rememberDesk }: { readonly revision: number; readonly remembered?: string; readonly given?: DeskArrangement; readonly rememberDesk?: (bytes: string) => void }) =>
  renderHook(
    (props: { readonly revision: number }) =>
      useDeskStanding({
        remembered,
        first: FIRST_DESK,
        revision: props.revision,
        capacity: whole,
        given,
        onArrangement: undefined,
        rememberDesk,
        tablet: false,
      }),
    { initialProps: { revision } },
  )

describe("the tucked conversation's activity dot", () => {
  test("a chat tucked at revision 3 keeps that baseline while its desk is closed, then clears it when restored", () => {
    const writes: string[] = []
    const desk = stand({ revision: 3, remembered: writeArrangement(even), rememberDesk: (bytes) => writes.push(bytes) })
    act(() => desk.result.current.arrange(tuckRegion(desk.result.current.regions, "chat")))
    expect(JSON.parse(writes.at(-1)!)?.chatTuckedAt).toBe(3)
    desk.unmount()

    const reopened = stand({ revision: 5, remembered: writes.at(-1), rememberDesk: (bytes) => writes.push(bytes) })
    expect(reopened.result.current.standingOf("chat")).toBe("tucked")
    expect(reopened.result.current.chatActivity).toBe(true)
    act(() => reopened.result.current.open("chat"))
    expect(reopened.result.current.chatActivity).toBe(false)
    expect(JSON.parse(writes.at(-1)!)?.chatTuckedAt).toBeUndefined()
    reopened.unmount()

    const seen = stand({ revision: 6, remembered: writes.at(-1) })
    expect(seen.result.current.chatActivity).toBe(false)
  })

  test("it wears the dot only once the revision has moved past the one it was tucked at, and loses it when it comes back", () => {
    const desk = stand({ revision: 3, remembered: writeArrangement(even) })
    expect(desk.result.current.chatActivity).toBe(false)
    act(() => desk.result.current.arrange(tuckRegion(desk.result.current.regions, "chat")))
    expect(desk.result.current.standingOf("chat")).toBe("tucked")
    expect(desk.result.current.chatActivity).toBe(false)
    desk.rerender({ revision: 4 })
    expect(desk.result.current.chatActivity).toBe(true)
    act(() => desk.result.current.arrange(restoreRegion(desk.result.current.regions, "chat", desk.result.current.opened)))
    expect(desk.result.current.standingOf("chat")).toBe("standing")
    expect(desk.result.current.chatActivity).toBe(false)
    desk.rerender({ revision: 5 })
    expect(desk.result.current.chatActivity).toBe(false)
    act(() => desk.result.current.arrange(tuckRegion(desk.result.current.regions, "chat")))
    expect(desk.result.current.chatActivity).toBe(false)
    desk.rerender({ revision: 6 })
    expect(desk.result.current.chatActivity).toBe(true)
  })

  test("a desk that OPENS with the conversation already on the rail (remembered, DK-08) counts from the revision it opened at", () => {
    const desk = stand({ revision: 3, remembered: writeArrangement(chatOnTheRail) })
    expect(desk.result.current.standingOf("chat")).toBe("tucked")
    expect(desk.result.current.chatActivity).toBe(false)
    desk.rerender({ revision: 4 })
    expect(desk.result.current.chatActivity).toBe(true)
    act(() => desk.result.current.open("chat"))
    expect(desk.result.current.chatActivity).toBe(false)
  })

  test("the same for an arrangement lent from outside with the conversation on its rail", () => {
    const desk = stand({ revision: 10, given: chatOnTheRail })
    expect(desk.result.current.standingOf("chat")).toBe("tucked")
    expect(desk.result.current.chatActivity).toBe(false)
    desk.rerender({ revision: 11 })
    expect(desk.result.current.chatActivity).toBe(true)
  })

  test("a lent arrangement that puts the conversation on the rail AFTER the desk opened counts from that moment — the rail is read off the desk as drawn, not off a tuck this desk made", () => {
    const desk = renderHook(
      (props: { readonly revision: number; readonly given: DeskArrangement }) =>
        useDeskStanding({
          remembered: undefined,
          first: FIRST_DESK,
          revision: props.revision,
          capacity: whole,
          given: props.given,
          onArrangement: undefined,
          rememberDesk: undefined,
          tablet: false,
        }),
      { initialProps: { revision: 10, given: even } },
    )
    expect(desk.result.current.standingOf("chat")).toBe("standing")
    desk.rerender({ revision: 10, given: chatOnTheRail })
    expect(desk.result.current.standingOf("chat")).toBe("tucked")
    expect(desk.result.current.chatActivity).toBe(false)
    desk.rerender({ revision: 12, given: chatOnTheRail })
    expect(desk.result.current.chatActivity).toBe(true)
    desk.rerender({ revision: 12, given: even })
    expect(desk.result.current.chatActivity).toBe(false)
    desk.rerender({ revision: 13, given: chatOnTheRail })
    expect(desk.result.current.chatActivity).toBe(false)
    desk.rerender({ revision: 14, given: chatOnTheRail })
    expect(desk.result.current.chatActivity).toBe(true)
  })
})
