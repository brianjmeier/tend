
import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../renderer/test-support/render"

import { HeaderState, PageHeader, SessionHeader, SidebarSection, type RefChip } from "./index"

afterEach(cleanup)

const slot = () => document.querySelector("[data-header-state]") as HTMLElement

describe("the header state slot", () => {
  test("prints the red dot and the word; the sentence stays behind the word, spoken but folded", () => {
    const view = render(<HeaderState state="broken" word="view crashed" sentence="stacks is not iterable" />)

    expect(slot().getAttribute("data-header-state")).toBe("broken")
    expect(slot().getAttribute("role")).toBe("alert")
    expect(slot().querySelector('[data-state="broken"]')).not.toBeNull()
    const word = view.getByRole("button", { name: "view crashed" })
    expect(word.title).toBe("stacks is not iterable")
    expect(word.getAttribute("aria-expanded")).toBe("false")
    const sentence = document.getElementById(word.getAttribute("aria-controls")!)!
    expect(sentence.textContent).toBe("stacks is not iterable")
    expect(sentence.classList.contains("sr-only")).toBe(true)
  })

  test("pressing the word opens the sentence for touch and the keyboard; Esc folds it again", () => {
    const view = render(<HeaderState state="broken" word="view crashed" sentence="stacks is not iterable" />)
    const word = view.getByRole("button", { name: "view crashed" })

    fireEvent.click(word)
    expect(word.getAttribute("aria-expanded")).toBe("true")
    const sentence = document.getElementById(word.getAttribute("aria-controls")!)!
    expect(sentence.classList.contains("sr-only")).toBe(false)
    expect(sentence.getAttribute("data-header-state-detail")).toBe("open")

    fireEvent.keyDown(document, { key: "Escape" })
    expect(word.getAttribute("aria-expanded")).toBe("false")
    expect(sentence.classList.contains("sr-only")).toBe(true)
  })

  test("a word with no sentence is not a press", () => {
    const view = render(<HeaderState state="lost" word="daemon lost" />)

    expect(view.queryByRole("button", { name: "daemon lost" })).toBeNull()
    expect(slot().textContent).toContain("daemon lost")
  })

  test("each verb runs its own operation; a running verb is busy and cannot be pressed twice", () => {
    const pressed: string[] = []
    const view = render(
      <HeaderState
        state="broken"
        word="view not loaded"
        sentence="The bundle is not ready yet."
        actions={[
          { label: "Retry", onPress: () => pressed.push("retry") },
          { label: "Use default view", onPress: () => pressed.push("default") },
        ]}
      />,
    )
    fireEvent.click(view.getByRole("button", { name: "Retry" }))
    fireEvent.click(view.getByRole("button", { name: "Use default view" }))
    expect(pressed).toEqual(["retry", "default"])

    view.rerender(
      <HeaderState
        state="broken"
        word="view not loaded"
        sentence="The bundle is not ready yet."
        actions={[{ label: "Retry", onPress: () => pressed.push("retry"), busy: true }]}
      />,
    )
    const retry = view.getByRole("button", { name: "Retry" }) as HTMLButtonElement
    expect(retry.getAttribute("aria-busy")).toBe("true")
    fireEvent.click(retry)
    expect(pressed).toEqual(["retry", "default"])
    expect(retry.disabled).toBe(false)
    retry.focus()
    expect(document.activeElement).toBe(retry)
  })

  test("a verb the caller disables says so, with the reason as its tooltip", () => {
    const view = render(
      <HeaderState
        state="broken"
        word="view invalid"
        actions={[{ label: "Reload", onPress: () => {}, disabled: true, title: "No version is waiting to load." }]}
      />,
    )
    const reload = view.getByRole("button", { name: "Reload" }) as HTMLButtonElement
    expect(reload.disabled).toBe(true)
    expect(reload.title).toBe("No version is waiting to load.")
  })

  test("on the phone the opened sentence pins to the screen's gutter instead of hanging off the slot's edge", () => {
    const view = render(<HeaderState phone state="broken" word="view crashed" sentence="Cannot read properties of undefined (reading 'length')" />)
    slot().getBoundingClientRect = () =>
      ({ left: 45, right: 329, top: 10, bottom: 34, width: 284, height: 24, x: 45, y: 10, toJSON: () => ({}) }) as DOMRect

    fireEvent.click(view.getByRole("button", { name: "view crashed" }))

    const card = document.querySelector("[data-header-state-popover]") as HTMLElement
    expect(card.style.left).toBe("-29px")
    expect(card.style.right).toBe("auto")
    expect(card.style.maxWidth).toBe("calc(100vw - 32px)")
  })

  test("on the desk the opened sentence hangs from the slot's right end", () => {
    const view = render(<HeaderState state="broken" word="view crashed" sentence="stacks is not iterable" />)
    fireEvent.click(view.getByRole("button", { name: "view crashed" }))
    const card = document.querySelector("[data-header-state-popover]") as HTMLElement
    expect(card.style.left).toBe("")
    expect(card.className).toContain("right-0")
  })

  test("a state in motion is a status in the word's amber, its leaf in the wind, with no verb", () => {
    const view = render(<HeaderState state="needs" word="Reconnecting" sentence="dev-brian answered nothing for 20s" busy />)

    expect(slot().getAttribute("role")).toBe("status")
    expect(slot().querySelector("[data-busy]")).not.toBeNull()
    expect(slot().querySelector('[data-state="needs"]')).toBeNull()
    expect(view.queryByRole("button", { name: /Retry|Reload/ })).toBeNull()
  })

  test("a refusal opens beside the verbs so the person sees why nothing changed", () => {
    render(
      <HeaderState
        state="broken"
        word="view invalid"
        sentence="The view module does not default-export a React component."
        actions={[{ label: "Reload", onPress: () => {} }]}
        refusal="The daemon refused the reload: the station has no pending version."
      />,
    )

    const refusal = document.querySelector("[data-header-state-refusal]")!
    expect(refusal.getAttribute("role")).toBe("alert")
    expect(refusal.textContent).toBe("The daemon refused the reload: the station has no pending version.")
    expect(refusal.classList.contains("sr-only")).toBe(false)
  })

  test("the page header stands the slot at its right, before the page's own verbs", () => {
    render(
      <PageHeader title="Pull requests" sub="example-org/monorepo · 11 open" state={{ state: "broken", word: "build failed", sentence: "team.view.tsx:88 — Cannot find name 'PrFact'", actions: [{ label: "Reload", onPress: () => {} }] }}>
        <button type="button">More</button>
      </PageHeader>,
    )

    const header = document.querySelector("[data-page-header]")!
    const order = [...header.querySelectorAll("button")].map((button) => button.textContent?.trim())
    expect(order).toEqual(["build failed", "Reload", "More"])
    expect(header.textContent).toContain("Pull requests")
  })

  test("a slot that leaves under the person's hand hands the focus to its header's title", () => {
    const view = render(
      <PageHeader title="Workers" state={{ state: "broken", word: "view invalid", sentence: "Not a component.", actions: [{ label: "Reload", onPress: () => {} }] }}>
        <button type="button">More</button>
      </PageHeader>,
    )
    const reload = view.getByRole("button", { name: "Reload" })
    reload.focus()
    expect(document.activeElement).toBe(reload)

    view.rerender(
      <PageHeader title="Workers">
        <button type="button">More</button>
      </PageHeader>,
    )

    const title = document.querySelector("[data-page-header] [data-page-title]") as HTMLElement
    expect(title.textContent).toBe("Workers")
    expect(document.activeElement).toBe(title)
  })

  test("a slot that names its home hands the focus there, made focusable if it was not", () => {
    const view = render(
      <>
        <h2 id="region-title">Workers</h2>
        <HeaderState state="broken" word="view not loaded" homeId="region-title" actions={[{ label: "Retry", onPress: () => {} }]} />
      </>,
    )
    view.getByRole("button", { name: "Retry" }).focus()

    view.rerender(<h2 id="region-title">Workers</h2>)

    expect(document.activeElement).toBe(document.getElementById("region-title"))
  })

  test("a slot that leaves while the hand is elsewhere moves nothing", () => {
    const view = render(
      <PageHeader title="Workers" state={{ state: "broken", word: "view invalid", actions: [{ label: "Reload", onPress: () => {} }] }}>
        <button type="button">More</button>
      </PageHeader>,
    )
    const more = view.getByRole("button", { name: "More" })
    more.focus()

    view.rerender(
      <PageHeader title="Workers">
        <button type="button">More</button>
      </PageHeader>,
    )

    expect(document.activeElement).toBe(more)
  })

  test("the sidebar's section wears the cue beside its count, the sentence as its tooltip", () => {
    render(<SidebarSection label="Pull requests" icon="git" count={6} cue={{ state: "broken", word: "view failed", sentence: "Cannot read properties of undefined (reading 'length')" }} />)

    const cue = document.querySelector("[data-section-cue]") as HTMLElement
    expect(cue.getAttribute("data-section-cue")).toBe("broken")
    expect(cue.title).toBe("Cannot read properties of undefined (reading 'length')")
    expect(cue.querySelector('[data-state="broken"]')).not.toBeNull()
    expect(cue.textContent).toBe("view failed")
    expect(cue.nextElementSibling?.getAttribute("data-count")).toBe("")
  })

  test("a section with no grip draws no handle, and its icon, name, count and + stand as before", () => {
    const view = render(<SidebarSection label="Workers" icon="users" count={3} />)

    expect(document.querySelector("[data-carry-grip]")).toBeNull()
    const slot = document.querySelector('[class*="size-[14px]"]') as HTMLElement
    expect(slot.querySelector("svg")).not.toBeNull()
    expect(slot.className).toContain("text-muted")
    expect(view.getByRole("button", { name: "Workers" }).textContent).toBe("Workers")
    expect(document.querySelector("[data-count]")?.textContent).toBe("3")
    expect(view.getByRole("button", { name: "Add to Workers" })).not.toBeNull()
  })

  test("a section given a grip draws its handle in the icon's slot, named and listening", () => {
    const pressed: string[] = []
    render(
      <SidebarSection
        label="Workers"
        icon="users"
        count={3}
        grip={{ label: "Carry Workers", held: false, onPointerDown: () => pressed.push("down"), onKeyDown: () => {} }}
      />,
    )

    const grip = document.querySelector("[data-carry-grip]") as HTMLButtonElement
    expect(grip).not.toBeNull()
    expect(grip.getAttribute("aria-label")).toBe("Carry Workers")
    fireEvent.pointerDown(grip)
    expect(pressed).toEqual(["down"])
  })

  test("pressing the grip does not open the section under it", () => {
    const opened: string[] = []
    render(
      <SidebarSection
        label="Workers"
        icon="users"
        count={3}
        onOpen={() => opened.push("open")}
        grip={{ label: "Carry Workers", held: false, onPointerDown: () => {}, onKeyDown: () => {} }}
      />,
    )

    const grip = document.querySelector("[data-carry-grip]") as HTMLButtonElement
    fireEvent.pointerDown(grip)
    fireEvent.click(grip)
    expect(opened).toEqual([])
  })
})

test("the session header says the callsign the session is reached by, beside its facts", () => {
  render(<SessionHeader name="Fix #212" callsign="amber-otter" meta="prs · dev-brian" state="working" word="working" />)
  expect(document.querySelector("[data-session-callsign]")?.textContent).toBe("amber-otter")
})

describe("the session header's ref chips", () => {
  const header = (ref: RefChip) =>
    render(<SessionHeader name="Fix #212" callsign="amber-otter" meta="prs · dev-brian" state="working" word="working" refs={[ref]} />)

  test("a ref chip with a url and no desk is a link", () => {
    header({ label: "#212", icon: "external", href: "https://github.com/acme/tend/pull/212" })
    const chip = document.querySelector("[data-ref-chip]") as HTMLAnchorElement
    expect(chip.tagName).toBe("A")
    expect(chip.href).toBe("https://github.com/acme/tend/pull/212")
    expect(chip.textContent).toBe("#212")
  })

  test("a link chip's plain press goes through the shell's door; ⌘ asks for beside", () => {
    const pressed: string[] = []
    header({ label: "#212", icon: "external", href: "https://github.com/acme/tend/pull/212", onJump: (how) => pressed.push(how) })
    const chip = document.querySelector("[data-ref-chip]") as HTMLAnchorElement
    fireEvent.click(chip)
    fireEvent.click(chip, { metaKey: true })
    expect(pressed).toEqual(["replace", "beside"])
  })

  test("a ref chip that names a desk stays a button", () => {
    header({ label: "THE-4853", icon: "git", onJump: () => {} })
    expect((document.querySelector("[data-ref-chip]") as HTMLElement).tagName).toBe("BUTTON")
  })
})

for (const count of [0, 1, 6]) {
  test(`sidebar station describes ${count} listed items separately from attention without adding a focus stop`, () => {
    const view = render(<SidebarSection label="Custom station" icon="leaf" count={count} needsYou={2} add={false} />)
    const button = view.getByRole("button", { name: "Custom station" })
    const description = document.getElementById(button.getAttribute("aria-describedby") ?? "")
    expect(description?.textContent).toBe(`${count} listed ${count === 1 ? "item" : "items"}. 2 need you`)
    const badge = view.container.querySelector("[data-count]") as HTMLElement
    expect(badge.textContent).toBe(String(count))
    expect(badge.title).toBe(`${count} listed ${count === 1 ? "item" : "items"}`)
    expect(badge.tabIndex).toBe(-1)
  })
}
