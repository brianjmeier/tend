import "../../test-support/dom"
import { WINDOW_REACH } from "../kit/offered"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"

import { answered, fakeClient, type Script } from "../../../../packages/client/src/fake"
import { PageId, TendyId, ThreadId, type LiveLine, type Thread } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { FIXTURE_NOW, fixture, fixtureBodies } from "../../../../packages/view/src/fake"
import { manualClock, seqIds } from "../../../../packages/world/src/fake"
import { RESTING_APPEARANCE } from "../../test-support/appearance"
import { DESK_SCREENS } from "../../test-support/screens"
import { answersBodies } from "../../test-support/pages"
import { GardenApp, HOME_OPENING } from "../garden-app"
import { fakeScroll } from "../../test-support/scroll"
import { pickingNothing } from "../../test-support/files"
import { NOWHERE } from "../shell/tabs"
import { revealInBrowser } from "../files/downloads"
import { NO_ALERTS } from "../asks/alerts"
import { fakeVisibility } from "../../test-support/visibility"
import { memoryNotes } from "../../test-support/starts"
import { fakeStored } from "../stored/fake"

afterEach(cleanup)

const OTTER = TendyId.spelled("t-dusk-otter")
const HANDOFF = PageId.spelled("handoff")

const SCRIPT: Script = {
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "comments.send": () => answered({ sent: 3 }),
  "comments.reply": () => answered({ replied: 1 }),
  "comments.resolve": () => answered({ resolved: 1 }),
  "boards.page": answersBodies(fixtureBodies()),
}

const mountedWith = (live: readonly LiveLine[], data: Data) => {
  const client = fakeClient({ live, reachable: true, script: SCRIPT, stream: [data] })
  render(
    <GardenApp
      stashes={() => NOWHERE}
      stored={fakeStored()}
      starts={memoryNotes().notes}
      client={client}
      clock={manualClock(FIXTURE_NOW)}
      every={() => () => {}}
      opening={HOME_OPENING}
      viewer={{ timeZone: "UTC", locale: "en-US" }}
      outside={{ open: () => {}, copy: async () => {}, file: async () => ({ kind: "opened" }) }}
      leaves={{ random: () => 0, still: () => false }}
      appearance={RESTING_APPEARANCE}
      ids={seqIds()}
      scroll={fakeScroll()} visibility={fakeVisibility()}
      files={pickingNothing}
      reveal={revealInBrowser}
      alerts={NO_ALERTS}
      updates={null} overlay={null}
      screens={DESK_SCREENS}
      reach={WINDOW_REACH}
    />,
  )
  return { client, sent: (name: string) => client.calls.filter((call) => call.name === name).map((call) => call.input) }
}

const mounted = () => mountedWith([], fixture())

const canvas = (): HTMLElement => (document.querySelector("[data-commentable]")?.closest("[role=tabpanel]") ?? null) as HTMLElement
const willow = (): HTMLElement => {
  const line = within(document.body).getAllByRole("tree", { name: "Gardens" }).reverse().map((tree) => within(tree).queryByRole("treeitem", { name: /Willow/ })).find((one) => one !== null)
  if (line === undefined || line === null) throw new Error("no tree named Gardens lists Willow yet")
  return line
}

const openOtter = async () => {
  fireEvent.click(await waitFor(() => willow()))
  await waitFor(() => expect(canvas()).not.toBeNull())
}

const box = (name: string) => within(canvas()).getByRole("textbox", { name }) as HTMLTextAreaElement

const keyed = (words: string, name: string) => {
  fireEvent.change(box(name), { target: { value: words } })
  fireEvent.keyDown(box(name), { key: "Enter", metaKey: true })
}

const draftWords = () => [...canvas().querySelectorAll("[data-draft] p")].map((each) => (each.textContent ?? "").slice((each.textContent ?? "").indexOf(": ") + 2))

const pageCard = (): HTMLElement => canvas().querySelector<HTMLElement>("[data-commentable]")!.closest<HTMLElement>("[data-card]")!

const threadsAfter = (data: Data, threads: readonly Thread[]): Data => ({ ...data, threads: [...data.threads, ...threads] })

const sentThread = (id: string, resolved: Thread["resolved"], replies: Thread["replies"]): Thread => ({
  id: ThreadId.spelled(id),
  tendy: OTTER,
  about: { kind: "page", page: HANDOFF, on: { kind: "element", selector: "p:nth-of-type(1)", quote: "The invoice lines now round half to even." } },
  body: "Who asked?",
  at: "2026-11-11T11:28:00.000Z",
  replies,
  resolved,
})

describe("comments on a Tendy's page, on the fake's data", () => {
  test("by keyboard alone: comment on two blocks and the page, send them as one letter, then answer, resolve and reopen the thread", async () => {
    const { client, sent } = mounted()
    await openOtter()
    act(() => pageCard().focus({ preventScroll: true }))
    const targets = () => [...canvas().querySelectorAll<HTMLElement>("[data-comment-target]")]
    targets()[0]!.focus({ preventScroll: true })
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" })
    fireEvent.keyDown(document.activeElement!, { key: "Enter" })
    fireEvent.keyDown(document.activeElement!, { key: "m" })
    keyed("Who asked?", "Comment")
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" })
    fireEvent.keyDown(document.activeElement!, { key: "Enter" })
    fireEvent.keyDown(document.activeElement!, { key: "m" })
    keyed("Credits too?", "Comment")
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    fireEvent.keyDown(document.activeElement!, { key: "m" })
    keyed("Clear handoff.", "Comment")
    expect(draftWords()).toEqual(["Clear handoff.", "Who asked?", "Credits too?"])
    fireEvent.click(within(canvas().querySelector("[data-send-line]") as HTMLElement).getByRole("button", { name: "Send" }))
    await waitFor(() => expect(canvas().querySelector("[data-send-line]")).toBeNull())
    const letters = sent("comments.send") as readonly { readonly letter: { readonly to: string; readonly comments: readonly unknown[] } }[]
    expect(letters.map(({ letter }) => [letter.to, letter.comments.length])).toEqual([[OTTER, 3]])
    await act(async () => client.show(threadsAfter(fixture(), [sentThread("th-sent", null, [
            { from: { kind: "tendy", tendy: OTTER }, body: "Finance did.", at: "2026-11-11T11:29:00.000Z" },
            { from: { kind: "tend" }, body: "Delivered.", at: "2026-11-11T11:29:00.000Z" },
          ])])))
    expect(within(canvas()).getByRole("button", { name: "Comments 1" }).getAttribute("aria-expanded")).toBe("true")
    expect([...canvas().querySelectorAll("[data-said-by]")].map((said) => said.getAttribute("data-said-by"))).toEqual(["you", "Willow", "Tend"])
    keyed("Thanks.", "Reply")
    fireEvent.click(within(canvas()).getByRole("button", { name: "Resolve" }))
    await waitFor(() => expect(sent("comments.resolve")).toEqual([{ thread: "th-sent", resolved: true }]))
    await act(async () => client.show(threadsAfter(fixture(), [sentThread("th-sent", { by: { kind: "person" }, at: "2026-11-11T11:30:00.000Z" }, [])])))
    fireEvent.click(within(canvas()).getByRole("button", { name: /Resolved/ }))
    expect(canvas().querySelector('[data-resolved-thread="th-sent"]')!.textContent).toContain("Resolved by you at 11:30 AM")
    fireEvent.click(within(canvas()).getByRole("button", { name: "Reopen" }))
    await waitFor(() => expect(sent("comments.resolve")).toEqual([{ thread: "th-sent", resolved: true }, { thread: "th-sent", resolved: false }]))
    expect(sent("comments.reply")).toEqual([{ thread: "th-sent", body: "Thanks." }])
  })

  test("drafts survive stepping out and back and a lost connection, and nothing is sent", async () => {
    const { client, sent } = mounted()
    await openOtter()
    fireEvent.click(pageCard())
    fireEvent.click(within(canvas()).getByRole("button", { name: /^Comment on / }))
    keyed("Kept for later.", "Comment")
    fireEvent.click(within(within(document.body).getByRole("navigation", { name: "Where you are" })).getByRole("button", { name: "Home" }))
    await waitFor(() => expect(canvas()).toBeNull())
    client.reaches(false)
    await act(async () => client.breaks("the daemon ended the data stream"))
    fireEvent.click(await waitFor(() => willow()))
    await waitFor(() => expect(draftWords()).toEqual(["Kept for later."]))
    expect(within(canvas().querySelector("[data-send-line]") as HTMLElement).getByText("1 comment not sent")).toBeDefined()
    expect(sent("comments.send")).toEqual([])
  })
})

describe("a comment letter's place opens the page at its thread", () => {
  const NOTES = PageId.spelled("notes")
  const about = (thread: Thread) => ({ id: thread.id, about: thread.about, body: thread.body })
  const lettered = (threads: readonly Thread[]): LiveLine => ({
    kind: "stand",
    epoch: "e-1",
    n: 1,
    page: { rows: [{ n: 0, at: "2026-11-11T11:28:00.000Z", row: { kind: "mail", from: { kind: "tend" }, words: "The person left comments.", about: { kind: "comments", threads: threads.map(about) } } }], older: null, newer: null },
    open: [],
    queued: [],
  })

  test("a press on a place of the page drawn beside opens its thread there; a page it holds that nothing draws names its place in words and opens nothing", async () => {
    const shown = sentThread("th-shown", null, [])
    const elsewhere = { ...sentThread("th-elsewhere", null, []), about: { kind: "page" as const, page: NOTES, on: { kind: "page" as const } }, body: "Shorter?" }
    const held = threadsAfter(fixture(), [shown, elsewhere])
    mountedWith([lettered([shown, elsewhere]), lettered([shown, elsewhere])], { ...held, pages: [...held.pages, { tendy: OTTER, page: NOTES, format: "markdown", revision: 1 }] })
    await openOtter()
    fireEvent.click(within(document.body).getByRole("button", { name: "Say something to Willow (S)" }))
    fireEvent.click(await waitFor(() => within(document.body).getByRole("button", { name: /2 comments on/ })))
    expect(canvas().querySelector('[data-thread="th-shown"]')).toBeNull()
    const places = [...document.querySelectorAll<HTMLElement>("[data-letter-comments] [data-comment-place]")]
    expect(places.map((place) => [place.tagName, place.textContent])).toEqual([
      ["BUTTON", "The invoice lines now round half to even."],
      ["SPAN", "The whole page"],
    ])
    fireEvent.click(places[0]!)
    await waitFor(() => expect(canvas().querySelector('[data-thread="th-shown"]')).not.toBeNull())
  })
})
