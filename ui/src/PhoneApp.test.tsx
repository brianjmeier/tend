/**
 * The board on the phone: one column, three depths. The same app, the same
 * fake client — only the document wears the phone's shell mark, so the
 * layout hook reads phone without a viewport to measure.
 */

import "./test-dom"

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import { TendApp } from "./App"
import {
  readBoardPreferences,
  reloadBoardPreferences,
} from "./board-preferences"
import {
  createFakeTendClient,
  type TendBoardContext,
  type TendBoardMachinePin,
  type TendBoardSession,
  type TendClientState,
} from "./client"

beforeEach(() => {
  window.localStorage.clear()
  reloadBoardPreferences()
  document.documentElement.dataset.shell = "mobile"
})
afterEach(() => {
  cleanup()
  delete document.documentElement.dataset.shell
  window.localStorage.clear()
  reloadBoardPreferences()
})

const aSession = (
  id: string,
  displayName: string,
  alive = true,
): TendBoardSession => ({
  id,
  displayName,
  alive,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
})

/** A conversation holding one whiteboard. */
const aBoardSession = (id: string, displayName: string): TendBoardSession => ({
  ...aSession(id, displayName),
  conversation: {
    program: "pi",
    status: "idle",
    revision: 1,
    epoch: 1,
    pendingRequests: 0,
    boards: { plan: { name: "rollout", revision: 1, shapes: [] } },
  },
})

const aContext = (
  id: string,
  title: string,
  sessions: readonly TendBoardSession[] = [],
): TendBoardContext => ({
  id,
  title,
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions,
  frame: null,
})

const ready = (
  contexts: readonly TendBoardContext[],
  machinePins: readonly TendBoardMachinePin[] = [],
): TendClientState => ({
  status: "ready",
  settings: { appearance: "dark", contextsDirectory: "/tmp/contexts" },
  snapshot: { revision: 1, contexts, machinePins },
})

const twoContexts = () =>
  ready(
    [
      aContext("prs", "Pull Requests", [
        aSession("s-1", "#3129 · fixing"),
        aSession("s-2", "#3117", false),
      ]),
      aContext("workers", "Workers", [aBoardSession("s-3", "Worker one")]),
    ],
    [{ contextId: "prs", pinned: "dev-brian", declared: "dev-brian" }],
  )

/** A popped history entry, as the browser fires it — the test DOM has no
    PopStateEvent of its own, so the state rides a plain event. */
const popped = (state: unknown): Event =>
  Object.assign(new window.Event("popstate"), { state })

const attachment = {
  attach: async () => {},
  write: async () => {},
  resize: async () => {},
  detach: async () => {},
}

describe("Home on the phone", () => {
  test("lists every context as a row — no tabs, no tree, no search", async () => {
    const view = render(
      <TendApp client={createFakeTendClient(twoContexts())} />,
    )
    await waitFor(() =>
      expect(
        view
          .getAllByRole("listitem")
          .map((row) => row.getAttribute("data-phone-context-id")),
      ).toEqual(["prs", "workers"]),
    )
    expect(view.queryByRole("tablist")).toBeNull()
    expect(view.container.querySelector(".workspace-tree")).toBeNull()
    expect(view.queryByRole("searchbox")).toBeNull()
    expect(view.getByRole("main").getAttribute("data-phone-depth")).toBe("0")
  })

  test("Home's bar says which door the page came through — home, in the harness", () => {
    const view = render(
      <TendApp client={createFakeTendClient(twoContexts())} />,
    )
    expect(view.container.querySelector("[data-link]")?.getAttribute("data-link")).toBe("home")
  })

  test("a row prints its count, its machine, and what its sessions stamp", () => {
    const view = render(
      <TendApp client={createFakeTendClient(twoContexts())} />,
    )
    const row = view.getByRole("listitem", { name: "Open Pull Requests" })
    expect(row.textContent).toContain("2 sessions")
    expect(row.textContent).toContain("dev-brian")
    expect(row.querySelector('[aria-label="running"]')).not.toBeNull()
    expect(row.textContent).not.toContain("running")
    expect(row.textContent).toContain("1 resting")
  })
})

describe("a context on the phone", () => {
  test("a tapped row opens the context alone, wearing its own title bar", async () => {
    const view = render(
      <TendApp client={createFakeTendClient(twoContexts())} />,
    )
    fireEvent.click(view.getByRole("listitem", { name: "Open Workers" }))
    await waitFor(() =>
      expect(view.getByRole("main").getAttribute("data-phone-depth")).toBe("1"),
    )
    expect(view.container.querySelectorAll("[data-context-id]").length).toBe(1)
    expect(
      view.container.querySelector('[data-context-id="workers"] .context-region__header h2')
        ?.textContent,
    ).toBe("Workers")
    expect(view.getByRole("button", { name: "Back to Home" })).toBeDefined()
    /* The opening is the workspace's own memory. */
    expect(readBoardPreferences().workspace?.active).toBe("workers")
  })

  test("back returns to Home's rows", async () => {
    const view = render(
      <TendApp client={createFakeTendClient(twoContexts())} />,
    )
    fireEvent.click(view.getByRole("listitem", { name: "Open Workers" }))
    await waitFor(() => view.getByRole("button", { name: "Back to Home" }))
    fireEvent.click(view.getByRole("button", { name: "Back to Home" }))
    await waitFor(() =>
      expect(view.getByRole("main").getAttribute("data-phone-depth")).toBe("0"),
    )
    expect(view.getAllByRole("listitem").length).toBe(2)
  })
})

describe("a session on the phone", () => {
  test("opens on the stage alone, with the context as the way back", async () => {
    const view = render(
      <TendApp client={createFakeTendClient(twoContexts(), { attachment })} />,
    )
    fireEvent.click(view.getByRole("listitem", { name: "Open Workers" }))
    await waitFor(() => view.getByRole("button", { name: "Open Worker one" }))
    fireEvent.click(view.getByRole("button", { name: "Open Worker one" }))
    await waitFor(() =>
      expect(view.getByRole("main").getAttribute("data-phone-depth")).toBe("2"),
    )
    expect(view.getByRole("region", { name: "Worker one on stage" })).toBeDefined()
    const status = view.getByLabelText("idle")
    expect(status.getAttribute("title")).toBe("idle")
    expect(status.textContent).toBe("")
    /* No rail beside the stage: the context's region is not on screen. */
    expect(view.container.querySelector("[data-context-id]")).toBeNull()
    const back = view.getByRole("button", { name: "Back to Workers" })
    expect(back.textContent).toContain("Workers")
    fireEvent.click(back)
    await waitFor(() =>
      expect(view.getByRole("main").getAttribute("data-phone-depth")).toBe("1"),
    )
    expect(view.container.querySelector('[data-context-id="workers"]')).not.toBeNull()
  })

  test("the phone page locks page zoom while leaving the board's touch surface intact", async () => {
    const html = await Bun.file(new URL("../mobile.html", import.meta.url)).text()
    expect(html).toContain(
      'content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover"',
    )
    expect(html).toContain("touch-manipulation")
    expect(html).toContain("h-[100dvh]")
  })

  test("the hardware back walks up one depth", async () => {
    const view = render(
      <TendApp client={createFakeTendClient(twoContexts(), { attachment })} />,
    )
    fireEvent.click(view.getByRole("listitem", { name: "Open Workers" }))
    await waitFor(() => view.getByRole("button", { name: "Open Worker one" }))
    fireEvent.click(view.getByRole("button", { name: "Open Worker one" }))
    await waitFor(() =>
      expect(view.getByRole("main").getAttribute("data-phone-depth")).toBe("2"),
    )
    window.dispatchEvent(popped({ tendDepth: 1 }))
    await waitFor(() =>
      expect(view.getByRole("main").getAttribute("data-phone-depth")).toBe("1"),
    )
    window.dispatchEvent(popped(null))
    await waitFor(() =>
      expect(view.getByRole("main").getAttribute("data-phone-depth")).toBe("0"),
    )
  })
})

describe("the board companion on the phone", () => {
  const depth = (view: ReturnType<typeof render>) =>
    view.getByRole("main").getAttribute("data-phone-depth")

  test("a card's boards mark opens the whiteboard alone, and back returns to the context", async () => {
    const view = render(
      <TendApp client={createFakeTendClient(twoContexts(), { attachment })} />,
    )
    fireEvent.click(view.getByRole("listitem", { name: "Open Workers" }))
    const mark = await waitFor(() =>
      view.getByRole("button", { name: "Open the board of Worker one" }),
    )
    expect(mark.textContent).toBe("1 board")
    fireEvent.click(mark)
    await waitFor(() => expect(depth(view)).toBe("3"))
    expect(view.getByRole("region", { name: "Worker one — board" })).toBeDefined()
    expect(view.getByRole("img", { name: "rollout" })).toBeDefined()
    /* The companion is measured off the frame — the test window is a
       tablet's width — so only that one was chosen is pinned here. */
    expect(view.getByRole("toolbar", { name: "Tools" }).getAttribute("data-companion")).toBe(
      view.getByRole("region", { name: "Worker one — board" }).getAttribute("data-board-companion"),
    )
    const back = view.getByRole("button", { name: "Back to Workers" })
    fireEvent.click(back)
    await waitFor(() => expect(depth(view)).toBe("1"))
    expect(view.container.querySelector('[data-context-id="workers"]')).not.toBeNull()
  })

  test("the conversation's bar opens the board, and back returns to the conversation", async () => {
    const view = render(
      <TendApp client={createFakeTendClient(twoContexts(), { attachment })} />,
    )
    fireEvent.click(view.getByRole("listitem", { name: "Open Workers" }))
    await waitFor(() => view.getByRole("button", { name: "Open Worker one" }))
    fireEvent.click(view.getByRole("button", { name: "Open Worker one" }))
    await waitFor(() => expect(depth(view)).toBe("2"))
    const press = view.getByRole("button", { name: "Open the board of Worker one" })
    expect(press.getAttribute("data-boards-press")).toBe("1")
    fireEvent.click(press)
    await waitFor(() => expect(depth(view)).toBe("3"))
    const back = view.getByRole("button", { name: "Back to Worker one" })
    fireEvent.click(back)
    await waitFor(() => expect(depth(view)).toBe("2"))
    expect(view.getByRole("region", { name: "Worker one on stage" })).toBeDefined()
  })

  test("the hardware back from the board walks up as well", async () => {
    const view = render(
      <TendApp client={createFakeTendClient(twoContexts(), { attachment })} />,
    )
    fireEvent.click(view.getByRole("listitem", { name: "Open Workers" }))
    const mark = await waitFor(() =>
      view.getByRole("button", { name: "Open the board of Worker one" }),
    )
    fireEvent.click(mark)
    await waitFor(() => expect(depth(view)).toBe("3"))
    window.dispatchEvent(popped({ tendDepth: 2 }))
    await waitFor(() => expect(depth(view)).toBe("2"))
  })
})

describe("the tablet", () => {
  test("Home's rows stand beside the chosen context", async () => {
    const originalMatchMedia = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query === "(min-width: 720px)",
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true,
    })) as typeof window.matchMedia
    try {
      const view = render(
        <TendApp client={createFakeTendClient(twoContexts(), { attachment })} />,
      )
      expect(view.container.querySelector("[data-tablet-home]")).not.toBeNull()
      expect(view.getAllByRole("listitem").length).toBe(2)
      fireEvent.click(view.getByRole("listitem", { name: "Open Workers" }))
      await waitFor(() =>
        expect(view.container.querySelector('[data-context-id="workers"]')).not.toBeNull(),
      )
      /* The rows are still there, the chosen one marked. */
      expect(view.getAllByRole("listitem").length).toBe(2)
      expect(
        view.getByRole("listitem", { name: "Open Workers" }).getAttribute("aria-current"),
      ).toBe("true")
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })
})
