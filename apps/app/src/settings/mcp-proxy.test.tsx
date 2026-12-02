import "../../test-support/dom"

import { renderOnTheMac } from "../../test-support/reach"
import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { answered, failed, fakeClient } from "../../../../packages/client/src/fake"
import { MCP_PROXY_REGISTERS as REGISTERS, MCP_PROXY_SERVERS_LIST, mcpProxyServersIn, mcpProxyServersRead, mcpProxyServersRefusal, SettingId, TendyId, type Json, type ListedSetting, type McpProxySecret, type McpProxyServer } from "../../../../packages/protocol/src/index"
import { manualClock } from "../../../../packages/world/src/fake"
import { TimersContext } from "../kit/timers"
import { WordsContext, type Words } from "../transcript/markdown"
import { NO_TENDY_REFS } from "../transcript/tendy-refs"
import { RESTING_APPEARANCE } from "../../test-support/appearance"
import { TEST_VIEWER } from "../../test-support/picker"
import { LANDED_LABEL } from "./mcp-proxy"
import { SettingsPage } from "../descriptions/parts/settings/settings-page"

afterEach(cleanup)

const HOME = TendyId.spelled("t-home")
const LANDING = "http://127.0.0.1:7253/tend/mcp-proxy/signed-in?code=c-1&state=s-1"
const STRANGER = "http://127.0.0.1:7253/tend/mcp-proxy/signed-in?code=c-9&state=s-other"

const secretOf = (server: McpProxyServer): McpProxySecret => (server.signIn.kind === "registers" ? "unasked" : "missing")

const daemon = (first: readonly McpProxyServer[], listing: "answers" | "fails") => {
  let servers: readonly McpProxyServer[] = first
  const signed = new Set<string>()
  const listedHere = (): ListedSetting[] => [
    {
      setting: { id: SettingId.spelled("mcpProxy.servers"), path: [], label: "MCP servers", control: MCP_PROXY_SERVERS_LIST, value: servers },
      heading: "Tend",
      chosen: servers.length > 0,
      from: servers.length > 0 ? { kind: "machine" } : { kind: "default" },
      above: { kind: "default" },
      default: [],
      items: servers.map((value) => ({ value, from: { kind: "machine" } })),
    },
  ]
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered([]),
      "settings.listHere": () => answered(listedHere()),
      "settings.writeHere": (choice) => {
        const refusal = mcpProxyServersRefusal(mcpProxyServersRead(choice.value ?? []), ["shelf"])
        if (refusal !== null) return answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: `mcpProxy.servers cannot take that value: ${refusal}` } })
        servers = mcpProxyServersIn(choice.value ?? [])
        return answered({ kind: "done", done: { written: choice.id } })
      },
      "mcpProxy.tools": ({ server }) => (signed.has(server) ? answered(server === "shelves" ? MANY : TOOLS) : failed(400, "invalid", `The MCP server "${server}" is signed out on mac: sign in under MCP servers in mac's settings.`)),
      "mcpProxy.list": () => (listing === "fails" ? failed(503, "unreachable", "The proxy is down.") : answered(servers.map((one) => ({ ...one, pinned: [...one.pinned], signedIn: signed.has(one.name), secret: secretOf(one) })))),
      "mcpProxy.signIn.begin": ({ server }) => answered({ key: `k-${server}`, url: `https://${server}.example.test/authorize?state=s-1` }),
      "mcpProxy.signIn.complete": ({ key, landing }) => {
        if (!landing.includes("state=s-1")) return answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: "That address belongs to another sign-in: press Sign in again." } })
        signed.add(key.slice(2))
        return answered({ kind: "done", done: { signedIn: key.slice(2) } })
      },
      "mcpProxy.signOut": ({ server }) => {
        signed.delete(server)
        return answered({ kind: "done", done: { signedOut: server } })
      },
    },
  })
  const called = (name: string) => client.calls.filter((call) => call.name === name).map((call) => call.input)
  return { client, called, signed }
}

const TOOLS = [
  { name: "search", description: "Finds notes" },
  { name: "write", description: "Writes a note" },
]

const MANY = Array.from({ length: 20 }, (_, at) => ({ name: `shelf_${String(at).padStart(2, "0")}`, description: at === 7 ? "Moves a book between shelves" : "Lists a shelf" }))

const NOTES: McpProxyServer = { name: "notes", url: "https://notes.example/mcp", pinned: [], signIn: REGISTERS }

const settingsOf = (client: ReturnType<typeof daemon>["client"]) => (
  <TimersContext.Provider value={manualClock(0)}>
    <SettingsPage title="Settings" first="machine" onShown={() => {}} call={client.call} here="mac" home={HOME} gardens={[]} appearance={RESTING_APPEARANCE} heard={null} secrets={{ given: "given", notGiven: "not given" }} machines={[{ value: "mac", label: "This machine" }]} daemons={new Map()} roles={[]} mapRoles={[]} now={0} viewer={TEST_VIEWER} onHealth={() => {}} onKit={() => {}} updates={null} overlay={null} repositoryBack={() => "Use the way back"} reviewers={null} />
  </TimersContext.Provider>
)

const opened = async (client: ReturnType<typeof daemon>["client"]) => {
  const view = await act(async () => renderOnTheMac(settingsOf(client)))
  return view
}

const serverRow = (name: string): HTMLElement => document.querySelector(`[data-mcp-proxy-server="${name}"]`) as HTMLElement

const press = (element: HTMLElement): Promise<void> => act(async () => void fireEvent.click(element))

describe("MCP servers in this machine's settings", () => {
  test("a list the daemon refuses says why, and not that it is still reading", async () => {
    const refusing = daemon([NOTES], "fails")
    await opened(refusing.client)
    await waitFor(() => expect(document.body.textContent).toContain("The proxy is down."))
    expect(document.body.textContent).not.toContain("Reading the servers.")
  })

  test("a server's row says its whole address and the tools pinned for it; one with none says nothing of them", async () => {
    const shown = daemon([NOTES, { name: "boards", url: "https://boards.example/mcp", pinned: ["list_boards", "open_board"], signIn: REGISTERS }], "answers")
    await opened(shown.client)
    await waitFor(() => expect(serverRow("boards")).not.toBeNull())
    expect([within(serverRow("boards")).getByText("https://boards.example/mcp").className.includes("truncate"), within(serverRow("boards")).queryByText("pinned list_boards, open_board") !== null, serverRow("notes").textContent?.includes("pinned")]).toEqual([false, true, false])
  })

  test("a server's Open the sign-in page hands the page to the person's browser by the app's own way out, and the window itself follows no link", async () => {
    const handed: string[] = []
    const words: Words = { open: (href) => void handed.push(href), copy: async () => {}, file: async () => ({ kind: "opened" }), notice: () => {}, tendies: NO_TENDY_REFS, machine: null }
    const shown = daemon([NOTES], "answers")
    await act(async () => renderOnTheMac(<WordsContext.Provider value={words}>{settingsOf(shown.client)}</WordsContext.Provider>))
    await waitFor(() => expect(serverRow("notes")).not.toBeNull())
    await press(within(serverRow("notes")).getByRole("button", { name: "Sign in" }))
    const followed = fireEvent.click(await within(serverRow("notes")).findByRole("link", { name: /Open the sign-in page/ }))
    expect([handed, followed]).toEqual([["https://notes.example.test/authorize?state=s-1"], false])
  })

  test("a server says whether it is signed in, and its Sign in press takes the address the sign-in landed on, asked of the machine named", async () => {
    const shown = daemon([NOTES], "answers")
    await opened(shown.client)
    await waitFor(() => expect(serverRow("notes")).not.toBeNull())
    expect([serverRow("notes").dataset.mcpProxySignedIn, within(serverRow("notes")).getByText("signed out").textContent, serverRow("notes").getAttribute("aria-busy")]).toEqual(["no", "signed out", "false"])
    await press(within(serverRow("notes")).getByRole("button", { name: "Sign in" }))
    const landing = (await within(serverRow("notes")).findByLabelText(LANDED_LABEL)) as HTMLInputElement
    expect(landing.type).toBe("password")
    expect(within(serverRow("notes")).getByRole("link", { name: /Open the sign-in page/ }).getAttribute("href")).toBe("https://notes.example.test/authorize?state=s-1")
    await act(async () => void fireEvent.change(landing, { target: { value: LANDING } }))
    await act(async () => void fireEvent.keyDown(landing, { key: "Enter" }))
    await waitFor(() => expect(serverRow("notes").dataset.mcpProxySignedIn).toBe("yes"))
    expect([shown.called("mcpProxy.signIn.begin"), shown.called("mcpProxy.signIn.complete")]).toEqual([[{ machine: "mac", server: "notes" }], [{ machine: "mac", key: "k-notes", landing: LANDING }]])
    expect(within(serverRow("notes")).getByRole("button", { name: "Sign in again" })).toBeDefined()
    await press(within(serverRow("notes")).getByRole("button", { name: "Sign out" }))
    await waitFor(() => expect(serverRow("notes").dataset.mcpProxySignedIn).toBe("no"))
    expect(shown.called("mcpProxy.signOut")).toEqual([{ machine: "mac", server: "notes" }])
  })

  test("an address from another sign-in is refused in the daemon's words, and the field stays open", async () => {
    const shown = daemon([NOTES], "answers")
    await opened(shown.client)
    await waitFor(() => expect(serverRow("notes")).not.toBeNull())
    await press(within(serverRow("notes")).getByRole("button", { name: "Sign in" }))
    const landing = await within(serverRow("notes")).findByLabelText(LANDED_LABEL)
    await act(async () => void fireEvent.change(landing, { target: { value: STRANGER } }))
    await press(within(serverRow("notes")).getByRole("button", { name: "Finish signing in" }))
    await waitFor(() => expect(document.querySelector('[role="alert"]')?.textContent).toBe("That address belongs to another sign-in: press Sign in again."))
    expect([serverRow("notes").dataset.mcpProxySignedIn, within(serverRow("notes")).queryByLabelText(LANDED_LABEL) !== null]).toEqual(["no", true])
  })

  const entry = (): HTMLElement => document.querySelector("[data-mcp-proxy-servers] [data-list-entry]") as HTMLElement

  test("adding a server asks its name and address, trimmed as typed, and says its tools are pinned once it is added and signed in; a refused name is said on the form, and removing one writes the list without it", async () => {
    const shown = daemon([NOTES], "answers")
    const view = await opened(shown.client)
    await waitFor(() => expect(serverRow("notes")).not.toBeNull())
    await press(view.getByRole("button", { name: "Add a server" }))
    expect(within(entry()).getAllByRole("textbox").map((one) => one.getAttribute("aria-label"))).toEqual(["Name", "Address"])
    const name = within(entry()).getByRole("textbox", { name: "Name" })
    await act(async () => void fireEvent.change(name, { target: { value: "shelf" } }))
    await act(async () => void fireEvent.change(within(entry()).getByRole("textbox", { name: "Address" }), { target: { value: " https://boards.example/mcp  " } }))
    expect(within(entry()).getByRole("status").textContent).toBe("Its tools are offered once it is added and signed in.")
    await press(within(entry()).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(within(entry()).getByRole("alert").textContent).toBe('mcpProxy.servers cannot take that value: an MCP server cannot be named "shelf": a toolkit of Tend\'s is called that'))
    await act(async () => void fireEvent.change(name, { target: { value: "boards " } }))
    await press(within(entry()).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(serverRow("boards")).not.toBeNull())
    expect(entry()).toBeNull()
    await press(within(serverRow("notes")).getByRole("button", { name: "Remove notes" }))
    await waitFor(() => expect(serverRow("notes")).toBeNull())
    expect(shown.called("settings.writeHere").map((one) => (one as { value: Json }).value)).toEqual([
      [NOTES, { name: "shelf", url: "https://boards.example/mcp", pinned: [], signIn: REGISTERS }],
      [NOTES, { name: "boards", url: "https://boards.example/mcp", pinned: [], signIn: REGISTERS }],
      [{ name: "boards", url: "https://boards.example/mcp", pinned: [], signIn: REGISTERS }],
    ])
  })

  test("a new server saved with no address sends nothing, and its Address says so on that field", async () => {
    const shown = daemon([NOTES], "answers")
    const view = await opened(shown.client)
    await waitFor(() => expect(serverRow("notes")).not.toBeNull())
    await press(view.getByRole("button", { name: "Add a server" }))
    await act(async () => void fireEvent.change(within(entry()).getByRole("textbox", { name: "Name" }), { target: { value: "boards" } }))
    await act(async () => void fireEvent.change(within(entry()).getByRole("textbox", { name: "Address" }), { target: { value: "  " } }))
    await press(within(entry()).getByRole("button", { name: "Save" }))
    const said = [...entry().querySelectorAll("[data-field-said]")].map((one) => [one.closest("[data-field]")!.getAttribute("data-field"), one.textContent])
    expect([shown.called("settings.writeHere"), said]).toEqual([[], [["url", "Nothing is typed yet."]]])
  })

  test("a signed-in server's tools are pinned from the tools it lists, with no name typed, and Save writes the server with them", async () => {
    const shown = daemon([NOTES, { name: "boards", url: "https://boards.example/mcp", pinned: [], signIn: REGISTERS }], "answers")
    shown.signed.add("notes")
    await opened(shown.client)
    await waitFor(() => expect(serverRow("notes")).not.toBeNull())
    await press(within(serverRow("notes")).getByRole("button", { name: "Edit" }))
    await waitFor(() => expect(within(entry()).getAllByRole("switch").map((one) => one.getAttribute("aria-label"))).toEqual(["Pin search", "Pin write"]))
    expect(within(entry()).getByText("Finds notes")).toBeDefined()
    await press(within(entry()).getByRole("switch", { name: "Pin write" }))
    await press(within(entry()).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(within(serverRow("notes")).getByText("pinned write")).toBeDefined())
    expect(shown.called("mcpProxy.tools")).toEqual([{ machine: "mac", server: "notes" }])
    expect(shown.called("settings.writeHere").map((one) => (one as { value: Json }).value)).toEqual([[{ ...NOTES, pinned: ["write"] }, { name: "boards", url: "https://boards.example/mcp", pinned: [], signIn: REGISTERS }]])
  })

  test("a server with more tools than a screenful offers a filter as the folder picker does; the pinned stay listed first, and pins are kept in the order they were pinned", async () => {
    const SHELVES: McpProxyServer = { name: "shelves", url: "https://shelves.example/mcp", pinned: ["shelf_12"], signIn: REGISTERS }
    const shown = daemon([SHELVES], "answers")
    shown.signed.add("shelves")
    await opened(shown.client)
    await waitFor(() => expect(serverRow("shelves")).not.toBeNull())
    await press(within(serverRow("shelves")).getByRole("button", { name: "Edit" }))
    const pins = (): readonly string[] => within(entry()).getAllByRole("switch").map((one) => one.getAttribute("aria-label") ?? "")
    await waitFor(() => expect(pins()).toHaveLength(20))
    expect(pins().slice(0, 2)).toEqual(["Pin shelf_12", "Pin shelf_00"])
    const filter = within(entry()).getByRole("searchbox", { name: "Filter the tools shelves lists" })
    await act(async () => void fireEvent.change(filter, { target: { value: "book" } }))
    expect(pins()).toEqual(["Pin shelf_12", "Pin shelf_07"])
    await press(within(entry()).getByRole("switch", { name: "Pin shelf_07" }))
    await act(async () => void fireEvent.change(filter, { target: { value: "nothing like it" } }))
    expect([pins(), within(entry()).getByRole("status").textContent]).toEqual([["Pin shelf_12", "Pin shelf_07"], "No other tool shelves lists matches nothing like it."])
    await act(async () => void fireEvent.change(filter, { target: { value: "" } }))
    await press(within(entry()).getByRole("switch", { name: "Pin shelf_03" }))
    await press(within(entry()).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(entry()).toBeNull())
    expect(shown.called("settings.writeHere").map((one) => (one as { value: Json }).value)).toEqual([[{ ...SHELVES, pinned: ["shelf_12", "shelf_07", "shelf_03"] }]])
  })

  test("a server with a screenful of tools or fewer has no filter", async () => {
    const shown = daemon([NOTES], "answers")
    shown.signed.add("notes")
    await opened(shown.client)
    await waitFor(() => expect(serverRow("notes")).not.toBeNull())
    await press(within(serverRow("notes")).getByRole("button", { name: "Edit" }))
    await waitFor(() => expect(within(entry()).getAllByRole("switch")).toHaveLength(2))
    expect(within(entry()).queryByRole("searchbox")).toBeNull()
  })

  test("a signed-out server says in the daemon's words why it offers no tools, and a tool pinned before is still shown pinned", async () => {
    const shown = daemon([{ ...NOTES, pinned: ["search"] }], "answers")
    await opened(shown.client)
    await waitFor(() => expect(serverRow("notes")).not.toBeNull())
    await press(within(serverRow("notes")).getByRole("button", { name: "Edit" }))
    await waitFor(() => expect(within(entry()).getByRole("status").textContent).toBe("The MCP server \"notes\" is signed out on mac: sign in under MCP servers in mac's settings."))
    expect(within(entry()).getByRole("switch", { name: "Pin search" }).getAttribute("aria-checked")).toBe("true")
    expect(within(entry()).getByText("notes does not list it now")).toBeDefined()
  })

  test("a saved server's name is shown, not typed, since its sign-in is kept by it: its address is edited and the server is written under the same name, still signed in", async () => {
    const shown = daemon([NOTES], "answers")
    shown.signed.add("notes")
    await opened(shown.client)
    await waitFor(() => expect(serverRow("notes")).not.toBeNull())
    await press(within(serverRow("notes")).getByRole("button", { name: "Edit" }))
    const name = entry().querySelector('[data-field="name"]') as HTMLElement
    expect([within(entry()).getAllByRole("textbox").map((one) => one.getAttribute("aria-label")), name.textContent]).toEqual([["Address"], "NamenotesIts sign-in is kept by this name: to rename it, remove it and add it again."])
    expect(document.activeElement).toBe(within(entry()).getByRole("textbox", { name: "Address" }))
    await act(async () => void fireEvent.change(within(entry()).getByRole("textbox", { name: "Address" }), { target: { value: "https://notes.example/mcp/v2" } }))
    await press(within(entry()).getByRole("button", { name: "Save" }))
    await waitFor(() => expect(entry()).toBeNull())
    expect(shown.called("settings.writeHere").map((one) => (one as { value: Json }).value)).toEqual([[{ ...NOTES, url: "https://notes.example/mcp/v2" }]])
    expect(serverRow("notes").dataset.mcpProxySignedIn).toBe("yes")
  })

  test("Escape closes a server's form and focus goes back to that server's Edit; Add a server gets it back after a cancel", async () => {
    const shown = daemon([NOTES, { name: "boards", url: "https://boards.example/mcp", pinned: [], signIn: REGISTERS }], "answers")
    await opened(shown.client)
    await waitFor(() => expect(serverRow("boards")).not.toBeNull())
    await press(within(serverRow("boards")).getByRole("button", { name: "Edit" }))
    expect(entry().contains(document.activeElement)).toBe(true)
    await act(async () => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" }))
    expect(entry()).toBeNull()
    expect(document.activeElement).toBe(within(serverRow("boards")).getByRole("button", { name: "Edit" }))
    await press(within(document.querySelector("[data-mcp-proxy-servers]") as HTMLElement).getByRole("button", { name: "Add a server" }))
    await press(within(entry()).getByRole("button", { name: "Cancel" }))
    expect(document.activeElement).toBe(within(document.querySelector("[data-mcp-proxy-servers]") as HTMLElement).getByRole("button", { name: "Add a server" }))
  })

  test("every press in the rows carries a glyph", async () => {
    const shown = daemon([NOTES], "answers")
    shown.signed.add("notes")
    const view = await opened(shown.client)
    await waitFor(() => expect(serverRow("notes")).not.toBeNull())
    await press(view.getByRole("button", { name: "Add a server" }))
    await press(within(serverRow("notes")).getByRole("button", { name: "Sign in again" }))
    const presses = [...(document.querySelector("[data-mcp-proxy-servers]") as HTMLElement).querySelectorAll("button, a")]
    expect(presses.length).toBeGreaterThan(5)
    expect(presses.filter((one) => one.querySelector("svg") === null).map((one) => one.textContent)).toEqual([])
  })
})
