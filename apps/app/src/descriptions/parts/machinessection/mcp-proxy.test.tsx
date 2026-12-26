import "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import { refusal } from "../../../../../../packages/client/src/index";
import {
  answered,
  failed,
  fakeClient,
  waiting,
} from "../../../../../../packages/client/src/fake";
import {
  MCP_PROXY_REGISTERS as REGISTERS,
  MCP_PROXY_SERVERS_LIST,
  mcpProxyServersIn,
  mcpProxyServersRead,
  mcpProxyServersRefusal,
  SettingId,
  TendyId,
  type Json,
  type ListedSetting,
  type McpProxySecret,
  type McpProxyServer,
  tendJobListed,
} from "../../../../../../packages/protocol/src/index";
import type { Outside } from "../../../transcript/markdown";
import { FIXTURE_NOW } from "../../../../../../packages/view/src/fake";
import { Surface } from "../../description";
import { GARDEN_IN_VIEW } from "../../live";
import { windowOf } from "../../window";
import { SETTINGS } from "../../../shipped/settings";
import { recordedPresses } from "../../../../test-support/descriptions/seen-live";
import {
  portsFor,
  windowFactsOn,
} from "../../../../test-support/descriptions/ports";
import { RESTING_APPEARANCE } from "../../../../test-support/appearance";
import { LANDED_LABEL } from "../../../settings/mcp-proxy";
import {
  boardOf,
  drawnSettings,
  openedOn,
  settingsData,
  type Opened,
} from "../../../../test-support/settings-page";
import { atJob } from "../../../../test-support/settings-page";
import { drawnOnBoard } from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const HOME = TendyId.spelled("t-home");
const LANDING =
  "http://127.0.0.1:7253/tend/mcp-proxy/signed-in?code=c-1&state=s-1";
const STRANGER =
  "http://127.0.0.1:7253/tend/mcp-proxy/signed-in?code=c-9&state=s-other";

const daemon = (
  first: readonly McpProxyServer[],
  listing: "answers" | "fails" | "write waits",
) => {
  let servers: readonly McpProxyServer[] = first;
  const signed = new Set<string>();
  const keptFor = new Set<string>();
  const sentFor = new Map<string, string>();
  const secretOf = (server: McpProxyServer): McpProxySecret => {
    if (server.signIn.kind === "registers") return { kind: "unasked" };
    if (!keptFor.has(server.name)) return { kind: "missing" };
    return { kind: "kept", sentTo: sentFor.get(server.name) ?? null };
  };
  const listedHere = (): ListedSetting[] => [
    {
      setting: {
        id: SettingId.spelled("mcpProxy.servers"),
        path: [],
        label: "MCP servers",
        control: MCP_PROXY_SERVERS_LIST,
        value: servers,
      },
      heading: "Tend",
      job: tendJobListed("machines"),
      chosen: servers.length > 0,
      from: servers.length > 0 ? { kind: "machine" } : { kind: "default" },
      above: { kind: "default" },
      critical: null,
      passes: null,
      aboveValue: null,
      default: [],
      items: servers.map((value) => ({ value, from: { kind: "machine" } })),
    },
  ];
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered([]),
      "settings.listHere": () => answered(listedHere()),
      "settings.changeHere": (choice) => {
        if (listing === "write waits") return waiting("call-1", "mac");
        const refusal = mcpProxyServersRefusal(
          mcpProxyServersRead(choice.value ?? []),
          [{ id: "shelf", redefines: null }],
        );
        if (refusal !== null)
          return answered({
            kind: "refused",
            refusal: {
              kind: { kind: "invalid" },
              why: `mcpProxy.servers cannot take that value: ${refusal}`,
            },
          });
        servers = mcpProxyServersIn(choice.value ?? []);
        return answered({ kind: "done", done: { written: choice.id } });
      },
      "mcpProxy.tools": ({ server }) =>
        signed.has(server)
          ? answered(server === "shelves" ? MANY : TOOLS)
          : failed(
              400,
              "invalid",
              `The MCP server "${server}" is signed out on mac: sign in under MCP servers in mac's settings.`,
            ),
      "mcpProxy.list": () =>
        listing === "fails"
          ? failed(503, "unreachable", "The proxy is down.")
          : answered(
              servers.map((one) => ({
                ...one,
                pinned: [...one.pinned],
                signedIn: signed.has(one.name),
                secret: secretOf(one),
              })),
            ),
      "mcpProxy.signIn.begin": ({ server }) =>
        answered({
          key: `k-${server}`,
          url: `https://${server}.example.test/authorize?state=s-1`,
        }),
      "mcpProxy.signIn.complete": ({ key, landing }) => {
        if (!landing.includes("state=s-1"))
          return answered({
            kind: "refused",
            refusal: {
              kind: { kind: "invalid" },
              why: "That address belongs to another sign-in: press Sign in again.",
            },
          });
        signed.add(key.slice(2));
        return answered({ kind: "done", done: { signedIn: key.slice(2) } });
      },
      "mcpProxy.client.keep": ({ server }) => {
        keptFor.add(server);
        sentFor.delete(server);
        return answered({ kind: "done", done: { kept: server } });
      },
      "mcpProxy.signOut": ({ server }) => {
        signed.delete(server);
        return answered({ kind: "done", done: { signedOut: server } });
      },
    },
  });
  const called = (name: string) =>
    client.calls.filter((call) => call.name === name).map((call) => call.input);
  return { client, called, signed, keptFor, sentFor };
};

const TOOLS = [
  { name: "search", description: "Finds notes" },
  { name: "write", description: "Writes a note" },
];

const MANY = Array.from({ length: 20 }, (_, at) => ({
  name: `shelf_${String(at).padStart(2, "0")}`,
  description: at === 7 ? "Moves a book between shelves" : "Lists a shelf",
}));

const NOTES: McpProxyServer = {
  name: "notes",
  url: "https://notes.example/mcp",
  pinned: [],
  signIn: REGISTERS,
};

const MAC = settingsData(HOME, [], "mac", []);

const openedBy = (client: ReturnType<typeof daemon>["client"]): Opened => ({
  call: client.call,
  opensOn: atJob("machines"),
  appearance: RESTING_APPEARANCE,
  updates: null,
  onShown: () => {},
});

const opened = async (client: ReturnType<typeof daemon>["client"]) =>
  (await act(async () => drawnSettings(MAC, openedBy(client)))).view;

const serverRow = (name: string): HTMLElement =>
  document.querySelector(`[data-mcp-proxy-server="${name}"]`) as HTMLElement;

const press = (element: HTMLElement): Promise<void> =>
  act(async () => void fireEvent.click(element));

describe("MCP servers in this machine's settings", () => {
  test("a list the daemon refuses says why, and not that it is still reading", async () => {
    const refusing = daemon([NOTES], "fails");
    await opened(refusing.client);
    await waitFor(() =>
      expect(document.body.textContent).toContain("The proxy is down."),
    );
    expect(document.body.textContent).not.toContain("Reading the servers.");
  });

  test("a server's row says its whole address and the tools pinned for it; one with none says nothing of them", async () => {
    const shown = daemon(
      [
        NOTES,
        {
          name: "boards",
          url: "https://boards.example/mcp",
          pinned: ["list_boards", "open_board"],
          signIn: REGISTERS,
        },
      ],
      "answers",
    );
    await opened(shown.client);
    await waitFor(() => expect(serverRow("boards")).not.toBeNull());
    expect([
      within(serverRow("boards"))
        .getByText("https://boards.example/mcp")
        .className.includes("truncate"),
      within(serverRow("boards")).queryByText(
        "pinned list_boards, open_board",
      ) !== null,
      serverRow("notes").textContent?.includes("pinned"),
    ]).toEqual([false, true, false]);
  });

  test("Sign in shows progress immediately, opens the browser once, and draws the sign-in part with the page's link", async () => {
    const handed: string[] = [];
    const words: Outside = {
      open: (href) => void handed.push(href),
      copy: async () => {},
      file: async () => ({ kind: "opened" }),
    };
    const shown = daemon([NOTES], "answers");
    const base = portsFor(
      { data: MAC, now: FIXTURE_NOW, here: HOME, inView: GARDEN_IN_VIEW },
      recordedPresses(shown.client.call).presses,
      () => {},
    );
    await act(async () =>
      render(
        <Surface
          text={SETTINGS}
          ports={{
            ...base,
            writer: "tend",
            settings: openedOn(openedBy(shown.client)),
            window: windowOf({
              ...windowFactsOn(shown.client.call, []),
              outside: words,
            }),
          }}
        />,
      ),
    );
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    const release = shown.client.holds();
    const row = within(serverRow("notes"));
    await press(row.getByRole("button", { name: "Sign in" }));
    const pending = row.getByRole("button", {
      name: /Opening browser/,
    }) as HTMLButtonElement;
    expect(pending.disabled).toBe(true);
    expect(pending.querySelector("[data-loader]")).not.toBeNull();
    expect(handed).toEqual([]);
    await act(async () => release());
    const url = "https://notes.example.test/authorize?state=s-1";
    expect(handed).toEqual([url]);
    expect(row.queryByRole("button", { name: "Sign in" })).toBeNull();
    expect(row.getByText("Waiting for return address")).toBeDefined();
    expect(
      (
        row.getByRole("button", {
          name: "Finish signing in",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(row.getByLabelText(LANDED_LABEL)).toBeDefined();
    expect(fireEvent.click(row.getByRole("link", { name: url }))).toBe(false);
    expect(handed).toEqual([url, url]);
  });

  test("signing out while a browser request is pending cancels the late link", async () => {
    const shown = daemon([NOTES], "answers");
    shown.signed.add("notes");
    await opened(shown.client);
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    const row = within(serverRow("notes"));
    const release = shown.client.holds();
    await press(row.getByRole("button", { name: "Sign in again" }));
    await press(row.getByRole("button", { name: "Sign out" }));
    await act(async () => release());
    expect(row.queryByLabelText(LANDED_LABEL)).toBeNull();
    expect(row.getByRole("button", { name: "Sign in" })).toBeDefined();
  });

  test("a server says whether it is signed in, and its Sign in press takes the address the sign-in landed on, asked of the machine named", async () => {
    const shown = daemon([NOTES], "answers");
    await opened(shown.client);
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    expect([
      serverRow("notes").dataset.mcpProxySignedIn,
      within(serverRow("notes")).getByText("signed out").textContent,
      serverRow("notes").getAttribute("aria-busy"),
    ]).toEqual(["no", "signed out", "false"]);
    await press(
      within(serverRow("notes")).getByRole("button", { name: "Sign in" }),
    );
    const landing = (await within(serverRow("notes")).findByLabelText(
      LANDED_LABEL,
    )) as HTMLInputElement;
    expect(landing.type).toBe("password");
    expect(landing.closest("[data-sign-in-part]")).not.toBeNull();
    expect(
      within(serverRow("notes"))
        .getByRole("link", {
          name: "https://notes.example.test/authorize?state=s-1",
        })
        .getAttribute("href"),
    ).toBe("https://notes.example.test/authorize?state=s-1");
    await act(
      async () =>
        void fireEvent.change(landing, { target: { value: LANDING } }),
    );
    await act(async () => void fireEvent.keyDown(landing, { key: "Enter" }));
    await waitFor(() =>
      expect(serverRow("notes").dataset.mcpProxySignedIn).toBe("yes"),
    );
    expect([
      shown.called("mcpProxy.signIn.begin"),
      shown.called("mcpProxy.signIn.complete"),
    ]).toEqual([
      [{ machine: "mac", server: "notes", start: "join" }],
      [{ machine: "mac", key: "k-notes", landing: LANDING }],
    ]);
    expect(
      within(serverRow("notes")).getByRole("button", { name: "Sign in again" }),
    ).toBeDefined();
    await press(
      within(serverRow("notes")).getByRole("button", { name: "Sign out" }),
    );
    await waitFor(() =>
      expect(serverRow("notes").dataset.mcpProxySignedIn).toBe("no"),
    );
    expect(shown.called("mcpProxy.signOut")).toEqual([
      { machine: "mac", server: "notes" },
    ]);
  });

  test("an address from another sign-in is refused in the daemon's words, the field stays open, and Restart sign-in asks to begin afresh", async () => {
    const shown = daemon([NOTES], "answers");
    await opened(shown.client);
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    await press(
      within(serverRow("notes")).getByRole("button", { name: "Sign in" }),
    );
    const landing = await within(serverRow("notes")).findByLabelText(
      LANDED_LABEL,
    );
    await act(
      async () =>
        void fireEvent.change(landing, { target: { value: STRANGER } }),
    );
    await press(
      within(serverRow("notes")).getByRole("button", {
        name: "Finish signing in",
      }),
    );
    await waitFor(() =>
      expect(
        [...document.querySelectorAll('[role="alert"]')].map(
          (one) => one.textContent,
        ),
      ).toContain(
        "That address belongs to another sign-in: press Sign in again.",
      ),
    );
    const row = within(serverRow("notes"));
    expect(
      row.queryByRole("link", { name: /Open the sign-in page/ }),
    ).toBeNull();
    expect([
      serverRow("notes").dataset.mcpProxySignedIn,
      within(serverRow("notes")).queryByLabelText(LANDED_LABEL) !== null,
    ]).toEqual(["no", true]);
    await press(row.getByRole("button", { name: "Restart sign-in" }));
    expect(shown.called("mcpProxy.signIn.begin")).toEqual([
      { machine: "mac", server: "notes", start: "join" },
      { machine: "mac", server: "notes", start: "afresh" },
    ]);
  });

  test("Sign in after Cancel begins that server's sign-in afresh, so a broken page does not come back", async () => {
    const shown = daemon([NOTES], "answers");
    await opened(shown.client);
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    const row = within(serverRow("notes"));
    await press(row.getByRole("button", { name: "Sign in" }));
    await row.findByLabelText(LANDED_LABEL);
    await press(row.getByRole("button", { name: "Cancel" }));
    await press(row.getByRole("button", { name: "Sign in" }));
    await row.findByLabelText(LANDED_LABEL);
    await press(row.getByRole("button", { name: "Cancel" }));
    await press(row.getByRole("button", { name: "Sign in" }));
    expect(shown.called("mcpProxy.signIn.begin")).toEqual([
      { machine: "mac", server: "notes", start: "join" },
      { machine: "mac", server: "notes", start: "afresh" },
      { machine: "mac", server: "notes", start: "afresh" },
    ]);
  });

  const entry = (): HTMLElement =>
    document.querySelector(
      "[data-mcp-proxy-servers] [data-list-entry]",
    ) as HTMLElement;

  test("adding a server asks its name and address, trimmed as typed, and says its tools are pinned once it is added and signed in; a refused name is said on the form, and removing one writes the list without it", async () => {
    const shown = daemon([NOTES], "answers");
    const view = await opened(shown.client);
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    await press(view.getByRole("button", { name: "Add a server" }));
    expect(
      within(entry())
        .getAllByRole("textbox")
        .map((one) => one.getAttribute("aria-label")),
    ).toEqual(["Name", "Address"]);
    const name = within(entry()).getByRole("textbox", { name: "Name" });
    await act(
      async () => void fireEvent.change(name, { target: { value: "shelf" } }),
    );
    await act(
      async () =>
        void fireEvent.change(
          within(entry()).getByRole("textbox", { name: "Address" }),
          { target: { value: " https://boards.example/mcp  " } },
        ),
    );
    expect(within(entry()).getByRole("status").textContent).toBe(
      "Its tools are offered once it is added and signed in.",
    );
    await press(within(entry()).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(within(entry()).getByRole("alert").textContent).toBe(
        'mcpProxy.servers cannot take that value: a toolkit already uses "shelf" for other tools',
      ),
    );
    await act(
      async () => void fireEvent.change(name, { target: { value: "boards " } }),
    );
    await press(within(entry()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(serverRow("boards")).not.toBeNull());
    expect(entry()).toBeNull();
    await press(
      within(serverRow("notes")).getByRole("button", { name: "Remove notes" }),
    );
    await waitFor(() => expect(serverRow("notes")).toBeNull());
    expect(
      shown
        .called("settings.changeHere")
        .map((one) => (one as { value: Json }).value),
    ).toEqual([
      [
        NOTES,
        {
          name: "shelf",
          url: "https://boards.example/mcp",
          pinned: [],
          signIn: REGISTERS,
        },
      ],
      [
        NOTES,
        {
          name: "boards",
          url: "https://boards.example/mcp",
          pinned: [],
          signIn: REGISTERS,
        },
      ],
      [
        {
          name: "boards",
          url: "https://boards.example/mcp",
          pinned: [],
          signIn: REGISTERS,
        },
      ],
    ]);
  });

  test("a server added after one whose list could not be read again is written beside it, not over it", async () => {
    const here = daemon([NOTES], "answers");
    const unread = { next: false };
    await opened({
      ...here.client,
      call: async (name, input) => {
        if (name === "settings.listHere" && unread.next) {
          unread.next = false;
          return refusal("unreachable", "Tend is busy");
        }
        return here.client.call(name, input);
      },
    });
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    const add = async (name: string): Promise<void> => {
      await press(
        within(document.body).getByRole("button", { name: "Add a server" }),
      );
      const form = within(
        document.querySelector("[data-list-entry]") as HTMLElement,
      );
      const type = (label: string, value: string) =>
        fireEvent.change(form.getByRole("textbox", { name: label }), {
          target: { value },
        });
      type("Name", name);
      type("Address", `https://${name}.example/mcp`);
      await press(form.getByRole("button", { name: "Save" }));
    };
    unread.next = true;
    await add("alpha");
    await add("beta");
    const last = here.called("settings.changeHere").at(-1) as {
      readonly value: readonly { readonly name: string }[];
    };
    expect(last.value.map((one) => one.name)).toEqual([
      "notes",
      "alpha",
      "beta",
    ]);
  });

  test("a new server saved with no address sends nothing, and its Address says so on that field", async () => {
    const shown = daemon([NOTES], "answers");
    const view = await opened(shown.client);
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    await press(view.getByRole("button", { name: "Add a server" }));
    await act(
      async () =>
        void fireEvent.change(
          within(entry()).getByRole("textbox", { name: "Name" }),
          { target: { value: "boards" } },
        ),
    );
    await act(
      async () =>
        void fireEvent.change(
          within(entry()).getByRole("textbox", { name: "Address" }),
          { target: { value: "  " } },
        ),
    );
    await press(within(entry()).getByRole("button", { name: "Save" }));
    const said = [...entry().querySelectorAll("[data-field-said]")].map(
      (one) => [
        one.closest("[data-field]")!.getAttribute("data-field"),
        one.textContent,
      ],
    );
    expect([shown.called("settings.changeHere"), said]).toEqual([
      [],
      [["url", "Nothing is typed yet."]],
    ]);
  });

  test("a signed-in server's tools are pinned from the tools it lists, with no name typed, and Save writes the server with them", async () => {
    const shown = daemon(
      [
        NOTES,
        {
          name: "boards",
          url: "https://boards.example/mcp",
          pinned: [],
          signIn: REGISTERS,
        },
      ],
      "answers",
    );
    shown.signed.add("notes");
    await opened(shown.client);
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    await press(
      within(serverRow("notes")).getByRole("button", { name: "Edit" }),
    );
    await waitFor(() =>
      expect(
        within(entry())
          .getAllByRole("switch")
          .map((one) => one.getAttribute("aria-label")),
      ).toEqual(["Pin search", "Pin write"]),
    );
    expect(within(entry()).getByText("Finds notes")).toBeDefined();
    await press(within(entry()).getByRole("switch", { name: "Pin write" }));
    await press(within(entry()).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(
        within(serverRow("notes")).getByText("pinned write"),
      ).toBeDefined(),
    );
    expect(shown.called("mcpProxy.tools")).toEqual([
      { machine: "mac", server: "notes" },
    ]);
    expect(
      shown
        .called("settings.changeHere")
        .map((one) => (one as { value: Json }).value),
    ).toEqual([
      [
        { ...NOTES, pinned: ["write"] },
        {
          name: "boards",
          url: "https://boards.example/mcp",
          pinned: [],
          signIn: REGISTERS,
        },
      ],
    ]);
  });

  test("a server with more tools than a screenful offers a filter as the folder picker does; the pinned stay listed first, and pins are kept in the order they were pinned", async () => {
    const SHELVES: McpProxyServer = {
      name: "shelves",
      url: "https://shelves.example/mcp",
      pinned: ["shelf_12"],
      signIn: REGISTERS,
    };
    const shown = daemon([SHELVES], "answers");
    shown.signed.add("shelves");
    await opened(shown.client);
    await waitFor(() => expect(serverRow("shelves")).not.toBeNull());
    await press(
      within(serverRow("shelves")).getByRole("button", { name: "Edit" }),
    );
    const pins = (): readonly string[] =>
      within(entry())
        .getAllByRole("switch")
        .map((one) => one.getAttribute("aria-label") ?? "");
    await waitFor(() => expect(pins()).toHaveLength(20));
    expect(pins().slice(0, 2)).toEqual(["Pin shelf_12", "Pin shelf_00"]);
    const filter = within(entry()).getByRole("searchbox", {
      name: "Filter the tools shelves lists",
    });
    await act(
      async () => void fireEvent.change(filter, { target: { value: "book" } }),
    );
    expect(pins()).toEqual(["Pin shelf_12", "Pin shelf_07"]);
    await press(within(entry()).getByRole("switch", { name: "Pin shelf_07" }));
    await act(
      async () =>
        void fireEvent.change(filter, { target: { value: "nothing like it" } }),
    );
    expect([pins(), within(entry()).getByRole("status").textContent]).toEqual([
      ["Pin shelf_12", "Pin shelf_07"],
      "No other tool shelves lists matches nothing like it.",
    ]);
    await act(
      async () => void fireEvent.change(filter, { target: { value: "" } }),
    );
    await press(within(entry()).getByRole("switch", { name: "Pin shelf_03" }));
    await press(within(entry()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(entry()).toBeNull());
    expect(
      shown
        .called("settings.changeHere")
        .map((one) => (one as { value: Json }).value),
    ).toEqual([[{ ...SHELVES, pinned: ["shelf_12", "shelf_07", "shelf_03"] }]]);
  });

  test("a server with a screenful of tools or fewer has no filter", async () => {
    const shown = daemon([NOTES], "answers");
    shown.signed.add("notes");
    await opened(shown.client);
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    await press(
      within(serverRow("notes")).getByRole("button", { name: "Edit" }),
    );
    await waitFor(() =>
      expect(within(entry()).getAllByRole("switch")).toHaveLength(2),
    );
    expect(within(entry()).queryByRole("searchbox")).toBeNull();
  });

  test("a signed-out server says in the daemon's words why it offers no tools, and a tool pinned before is still shown pinned", async () => {
    const shown = daemon([{ ...NOTES, pinned: ["search"] }], "answers");
    await opened(shown.client);
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    await press(
      within(serverRow("notes")).getByRole("button", { name: "Edit" }),
    );
    await waitFor(() =>
      expect(within(entry()).getByRole("status").textContent).toBe(
        'The MCP server "notes" is signed out on mac: sign in under MCP servers in mac\'s settings.',
      ),
    );
    expect(
      within(entry())
        .getByRole("switch", { name: "Pin search" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      within(entry()).getByText("notes does not list it now"),
    ).toBeDefined();
  });

  test("a saved server's name is shown, not typed, since its sign-in is kept by it: its address is edited and the server is written under the same name, still signed in", async () => {
    const shown = daemon([NOTES], "answers");
    shown.signed.add("notes");
    await opened(shown.client);
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    await press(
      within(serverRow("notes")).getByRole("button", { name: "Edit" }),
    );
    const name = entry().querySelector('[data-field="name"]') as HTMLElement;
    expect([
      within(entry())
        .getAllByRole("textbox")
        .map((one) => one.getAttribute("aria-label")),
      name.textContent,
    ]).toEqual([
      ["Address"],
      "NamenotesIts sign-in is kept by this name: to rename it, remove it and add it again.",
    ]);
    expect(document.activeElement).toBe(
      within(entry()).getByRole("textbox", { name: "Address" }),
    );
    await act(
      async () =>
        void fireEvent.change(
          within(entry()).getByRole("textbox", { name: "Address" }),
          { target: { value: "https://notes.example/mcp/v2" } },
        ),
    );
    await press(within(entry()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(entry()).toBeNull());
    expect(
      shown
        .called("settings.changeHere")
        .map((one) => (one as { value: Json }).value),
    ).toEqual([[{ ...NOTES, url: "https://notes.example/mcp/v2" }]]);
    expect(serverRow("notes").dataset.mcpProxySignedIn).toBe("yes");
  });

  test("Escape closes a server's form and focus goes back to that server's Edit; Add a server gets it back after a cancel", async () => {
    const shown = daemon(
      [
        NOTES,
        {
          name: "boards",
          url: "https://boards.example/mcp",
          pinned: [],
          signIn: REGISTERS,
        },
      ],
      "answers",
    );
    await opened(shown.client);
    await waitFor(() => expect(serverRow("boards")).not.toBeNull());
    await press(
      within(serverRow("boards")).getByRole("button", { name: "Edit" }),
    );
    expect(entry().contains(document.activeElement)).toBe(true);
    await act(
      async () =>
        void fireEvent.keyDown(document.activeElement as HTMLElement, {
          key: "Escape",
        }),
    );
    expect(entry()).toBeNull();
    expect(document.activeElement).toBe(
      within(serverRow("boards")).getByRole("button", { name: "Edit" }),
    );
    await press(
      within(
        document.querySelector("[data-mcp-proxy-servers]") as HTMLElement,
      ).getByRole("button", { name: "Add a server" }),
    );
    await press(within(entry()).getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(
      within(
        document.querySelector("[data-mcp-proxy-servers]") as HTMLElement,
      ).getByRole("button", { name: "Add a server" }),
    );
  });

  test("every press in the rows carries a glyph, the sign-in page's address being words, not a press", async () => {
    const shown = daemon([NOTES], "answers");
    shown.signed.add("notes");
    const view = await opened(shown.client);
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    await press(view.getByRole("button", { name: "Add a server" }));
    await press(
      within(serverRow("notes")).getByRole("button", { name: "Sign in again" }),
    );
    const presses = [
      ...(
        document.querySelector("[data-mcp-proxy-servers]") as HTMLElement
      ).querySelectorAll("button, a"),
    ];
    expect(presses.length).toBeGreaterThan(5);
    expect(
      presses
        .filter((one) => one.closest("[data-sign-in-part] p") === null)
        .filter((one) => one.querySelector("svg") === null)
        .map((one) => one.textContent),
    ).toEqual([]);
  });

  const CHAT_SECRET = "test-secret-not-real";

  const CHAT: McpProxyServer = {
    name: "chat",
    url: "https://chat.example/mcp",
    pinned: [],
    signIn: {
      kind: "brought",
      clientId: "chat-client-1",
      callback: "http://127.0.0.1:7911/chat/landed",
    },
  };

  const typed = (label: string, value: string): Promise<void> =>
    act(
      async () =>
        void fireEvent.change(within(entry()).getByLabelText(label), {
          target: { value },
        }),
    );

  test("an existing server can switch to a given client without losing pins or putting its secret in settings", async () => {
    const original = { ...NOTES, pinned: ["search"] };
    const shown = daemon([original], "answers");
    await opened(shown.client);
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    await press(
      within(serverRow("notes")).getByRole("button", { name: "Edit" }),
    );
    await press(
      within(entry()).getByRole("radio", { name: "With a given client" }),
    );
    const callback = "http://127.0.0.1:7253/tend/mcp-proxy/signed-in";
    expect(
      (within(entry()).getByLabelText("Callback address") as HTMLInputElement)
        .value,
    ).toBe(callback);
    await typed("Client id", "sample-client");
    await typed("Client secret", CHAT_SECRET);
    expect(shown.called("settings.changeHere")).toEqual([]);
    await press(within(entry()).getByRole("button", { name: "Save" }));
    expect(
      shown
        .called("settings.changeHere")
        .map((one) => (one as { value: Json }).value),
    ).toEqual([
      [
        {
          ...original,
          signIn: { kind: "brought", clientId: "sample-client", callback },
        },
      ],
    ]);
    expect(shown.called("mcpProxy.client.keep")).toEqual([
      {
        machine: "mac",
        server: "notes",
        secret: CHAT_SECRET,
        expected: {
          url: NOTES.url,
          signIn: { kind: "brought", clientId: "sample-client", callback },
        },
      },
    ]);
    expect(document.body.innerHTML).not.toContain(CHAT_SECRET);
    expect(shown.called("mcpProxy.signIn.begin")).toEqual([]);
  });

  test("a cancelled change keeps the draft and never asks for the secret separately", async () => {
    const shown = daemon([NOTES], "answers");
    const { view } = await act(async () =>
      drawnOnBoard(
        'root = Stack("stack", [MachinesSection()])',
        MAC,
        HOME,
        shown.client.call,
        boardOf(shown.client.call, HOME, RESTING_APPEARANCE, null),
      ),
    );
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    await press(
      within(serverRow("notes")).getByRole("button", { name: "Edit" }),
    );
    await press(
      within(entry()).getByRole("radio", { name: "With a given client" }),
    );
    await typed("Client id", "sample-client");
    await typed("Client secret", CHAT_SECRET);
    await press(within(entry()).getByRole("button", { name: "Save" }));
    await press(
      within(await view.findByRole("alertdialog")).getByRole("button", {
        name: "Cancel",
      }),
    );
    expect(view.queryByRole("alertdialog")).toBeNull();
    expect(
      (within(entry()).getByLabelText("Client secret") as HTMLInputElement)
        .value,
    ).toBe(CHAT_SECRET);
    expect([
      ...shown.called("settings.changeHere"),
      ...shown.called("mcpProxy.client.keep"),
    ]).toEqual([]);
  });

  test("when writing the server waits for a link, its client secret never goes out ahead of it", async () => {
    const shown = daemon([NOTES], "write waits");
    await opened(shown.client);
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    await press(
      within(serverRow("notes")).getByRole("button", { name: "Edit" }),
    );
    await press(
      within(entry()).getByRole("radio", { name: "With a given client" }),
    );
    await typed("Client id", "sample-client");
    await typed("Client secret", CHAT_SECRET);
    await press(within(entry()).getByRole("button", { name: "Save" }));
    expect(shown.called("settings.changeHere")).toHaveLength(1);
    expect(shown.called("mcpProxy.client.keep")).toEqual([]);
  });

  test("a server that brings its client asks its id, callback address and secret; Save writes the server without the secret, and the secret is kept on the machine named", async () => {
    const shown = daemon([NOTES], "answers");
    const view = await opened(shown.client);
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    await press(view.getByRole("button", { name: "Add a server" }));
    expect(
      within(entry())
        .getAllByRole("radio")
        .map((one) => one.textContent),
    ).toEqual(["Registers itself", "With a given client"]);
    await press(
      within(entry()).getByRole("radio", { name: "With a given client" }),
    );
    expect(
      within(entry())
        .getAllByRole("textbox")
        .map((one) => one.getAttribute("aria-label")),
    ).toEqual(["Name", "Address", "Client id", "Callback address"]);
    await typed("Name", "chat");
    await typed("Address", "https://chat.example/mcp");
    await typed("Client id", "chat-client-1");
    await typed("Callback address", "http://127.0.0.1:7911/chat/landed");
    const secret = within(entry()).getByLabelText(
      "Client secret",
    ) as HTMLInputElement;
    expect([secret.type, secret.autocomplete]).toEqual([
      "password",
      "new-password",
    ]);
    expect(
      [...entry().querySelectorAll("[data-field]")].map((one) =>
        one.getAttribute("data-field"),
      ),
    ).toEqual([
      "name",
      "url",
      "signIn.kind",
      "signIn.clientId",
      "signIn.callback",
      "secret",
      "pinned",
    ]);
    expect(secret.className).toBe(
      within(entry()).getByLabelText("Callback address").className,
    );
    await typed("Client secret", CHAT_SECRET);
    await press(within(entry()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(serverRow("chat")).not.toBeNull());
    expect(
      shown
        .called("settings.changeHere")
        .map((one) => (one as { value: Json }).value),
    ).toEqual([[NOTES, CHAT]]);
    expect(shown.called("mcpProxy.client.keep")).toEqual([
      {
        machine: "mac",
        server: "chat",
        secret: CHAT_SECRET,
        expected: { url: CHAT.url, signIn: CHAT.signIn },
      },
    ]);
    await waitFor(() =>
      expect(
        within(serverRow("chat")).getByText("client secret kept"),
      ).toBeDefined(),
    );
    expect([
      JSON.stringify(shown.called("settings.changeHere")).includes(CHAT_SECRET),
      document.body.innerHTML.includes(CHAT_SECRET),
    ]).toEqual([false, false]);
  });

  test("a secret typed in a form that is cancelled, or saved for a server that registers itself, is dropped and never kept for the next server added", async () => {
    const shown = daemon([], "answers");
    const view = await opened(shown.client);
    const givenClient = async (): Promise<HTMLInputElement> => {
      await press(await view.findByRole("button", { name: "Add a server" }));
      await press(
        within(entry()).getByRole("radio", { name: "With a given client" }),
      );
      return within(entry()).getByLabelText(
        "Client secret",
      ) as HTMLInputElement;
    };
    await givenClient();
    await typed("Client secret", CHAT_SECRET);
    await press(within(entry()).getByRole("button", { name: "Cancel" }));
    const afterCancel = (await givenClient()).value;
    await typed("Client secret", CHAT_SECRET);
    await press(
      within(entry()).getByRole("radio", { name: "Registers itself" }),
    );
    await typed("Name", "notes");
    await typed("Address", "https://notes.example/mcp");
    await press(within(entry()).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    const afterRegisters = (await givenClient()).value;
    expect([
      afterCancel,
      afterRegisters,
      shown.called("mcpProxy.client.keep"),
    ]).toEqual(["", "", []]);
  });

  test("a brought client saved with no secret sends nothing, and the secret's field says so under itself", async () => {
    const shown = daemon([], "answers");
    const view = await opened(shown.client);
    await press(await view.findByRole("button", { name: "Add a server" }));
    await press(
      within(entry()).getByRole("radio", { name: "With a given client" }),
    );
    await typed("Name", "chat");
    await typed("Address", "https://chat.example/mcp");
    await typed("Client id", "chat-client-1");
    await typed("Callback address", "http://127.0.0.1:7911/chat/landed");
    await press(within(entry()).getByRole("button", { name: "Save" }));
    const said = [...entry().querySelectorAll("[data-field-said]")].map(
      (one) => [
        one.closest("[data-field]")!.getAttribute("data-field"),
        one.textContent,
      ],
    );
    expect([
      shown.called("settings.changeHere"),
      shown.called("mcpProxy.client.keep"),
      said,
    ]).toEqual([
      [],
      [],
      [["secret", "Paste the secret the client's app was given."]],
    ]);
  });

  test("an unsaved secret never follows a row to another OAuth client", async () => {
    const shown = daemon([CHAT], "answers");
    await opened(shown.client);
    await waitFor(() => expect(serverRow("chat")).not.toBeNull());
    await press(
      within(serverRow("chat")).getByRole("button", {
        name: "Keep the client secret",
      }),
    );
    await act(
      async () =>
        void fireEvent.change(
          within(serverRow("chat")).getByLabelText("Client secret"),
          { target: { value: CHAT_SECRET } },
        ),
    );
    await press(
      within(serverRow("chat")).getByRole("button", { name: "Edit" }),
    );
    await typed("Address", "https://different.example/mcp");
    await press(within(entry()).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(
        within(serverRow("chat")).getByText("https://different.example/mcp"),
      ).toBeDefined(),
    );
    expect(
      within(serverRow("chat")).queryByLabelText("Client secret"),
    ).toBeNull();
    expect(shown.called("mcpProxy.client.keep")).toEqual([]);
  });

  test("a row says whether its client's secret is kept and never shows it; a missing one is kept from the row, and a kept one is replaced by entering a new one", async () => {
    const shown = daemon([CHAT], "answers");
    await opened(shown.client);
    await waitFor(() => expect(serverRow("chat")).not.toBeNull());
    expect(
      within(serverRow("chat")).getByText("no client secret kept"),
    ).toBeDefined();
    await press(
      within(serverRow("chat")).getByRole("button", {
        name: "Keep the client secret",
      }),
    );
    const field = within(serverRow("chat")).getByLabelText(
      "Client secret",
    ) as HTMLInputElement;
    expect(field.type).toBe("password");
    await act(
      async () =>
        void fireEvent.change(field, { target: { value: CHAT_SECRET } }),
    );
    await press(
      within(serverRow("chat")).getByRole("button", {
        name: "Keep the secret",
      }),
    );
    await waitFor(() =>
      expect(
        within(serverRow("chat")).getByText("client secret kept"),
      ).toBeDefined(),
    );
    expect(
      within(serverRow("chat")).queryByLabelText("Client secret"),
    ).toBeNull();
    await press(
      within(serverRow("chat")).getByRole("button", {
        name: "Replace the client secret",
      }),
    );
    expect(
      (
        within(serverRow("chat")).getByLabelText(
          "Client secret",
        ) as HTMLInputElement
      ).value,
    ).toBe("");
    await act(
      async () =>
        void fireEvent.change(
          within(serverRow("chat")).getByLabelText("Client secret"),
          { target: { value: `${CHAT_SECRET}-2` } },
        ),
    );
    await act(
      async () =>
        void fireEvent.keyDown(
          within(serverRow("chat")).getByLabelText("Client secret"),
          { key: "Enter" },
        ),
    );
    await waitFor(() =>
      expect(
        within(serverRow("chat")).queryByLabelText("Client secret"),
      ).toBeNull(),
    );
    expect(shown.called("mcpProxy.client.keep")).toEqual([
      {
        machine: "mac",
        server: "chat",
        secret: CHAT_SECRET,
        expected: { url: CHAT.url, signIn: CHAT.signIn },
      },
      {
        machine: "mac",
        server: "chat",
        secret: `${CHAT_SECRET}-2`,
        expected: { url: CHAT.url, signIn: CHAT.signIn },
      },
    ]);
    expect(document.body.innerHTML.includes(CHAT_SECRET)).toBe(false);
  });

  test("once a kept secret has been sent, the row names the one host it goes to, and keeping it again forgets that host", async () => {
    const shown = daemon([CHAT], "answers");
    shown.keptFor.add("chat");
    shown.sentFor.set("chat", "chat.example");
    await opened(shown.client);
    await waitFor(() =>
      expect(
        within(serverRow("chat")).getByText(
          "client secret kept, sent only to chat.example",
        ),
      ).toBeDefined(),
    );
    await press(
      within(serverRow("chat")).getByRole("button", {
        name: "Replace the client secret",
      }),
    );
    await act(
      async () =>
        void fireEvent.change(
          within(serverRow("chat")).getByLabelText("Client secret"),
          { target: { value: CHAT_SECRET } },
        ),
    );
    await press(
      within(serverRow("chat")).getByRole("button", {
        name: "Keep the secret",
      }),
    );
    await waitFor(() =>
      expect(
        within(serverRow("chat")).getByText("client secret kept"),
      ).toBeDefined(),
    );
  });

  test("on a board, Cancel on keeping a client secret keeps its field open with what was typed, and keeps nothing", async () => {
    const shown = daemon([CHAT], "answers");
    const { view } = await act(async () =>
      drawnOnBoard(
        'root = Stack("stack", [MachinesSection()])',
        MAC,
        HOME,
        shown.client.call,
        boardOf(shown.client.call, HOME, RESTING_APPEARANCE, null),
      ),
    );
    await waitFor(() => expect(serverRow("chat")).not.toBeNull());
    await press(
      within(serverRow("chat")).getByRole("button", {
        name: "Keep the client secret",
      }),
    );
    await act(
      async () =>
        void fireEvent.change(
          within(serverRow("chat")).getByLabelText("Client secret"),
          { target: { value: CHAT_SECRET } },
        ),
    );
    await press(
      within(serverRow("chat")).getByRole("button", {
        name: "Keep the secret",
      }),
    );
    await press(
      within(await waitFor(() => view.getByRole("alertdialog"))).getByRole(
        "button",
        { name: "Cancel" },
      ),
    );
    expect([
      (
        within(serverRow("chat")).getByLabelText(
          "Client secret",
        ) as HTMLInputElement
      ).value,
      shown.called("mcpProxy.client.keep"),
      view.queryByRole("alertdialog"),
    ]).toEqual([CHAT_SECRET, [], null]);
  });

  test("a server that registers itself says nothing of a client's secret", async () => {
    const shown = daemon([NOTES], "answers");
    await opened(shown.client);
    await waitFor(() => expect(serverRow("notes")).not.toBeNull());
    expect([
      serverRow("notes").textContent?.includes("secret"),
      within(serverRow("notes")).queryByRole("button", {
        name: /client secret/,
      }),
    ]).toEqual([false, null]);
  });
});

test("on a board, a server's Sign in asks first naming the server and the machine, and begins nothing until Change is pressed", async () => {
  const shown = daemon([NOTES], "answers");
  const { view } = await act(async () =>
    drawnOnBoard(
      'root = Stack("stack", [MachinesSection()])',
      MAC,
      HOME,
      shown.client.call,
      boardOf(shown.client.call, HOME, RESTING_APPEARANCE, null),
    ),
  );
  await waitFor(() => expect(serverRow("notes")).not.toBeNull());
  await press(
    within(serverRow("notes")).getByRole("button", { name: "Sign in" }),
  );
  const asking = view.getByRole("alertdialog");
  const before = shown.called("mcpProxy.signIn.begin");
  await press(within(asking).getByRole("button", { name: "Change" }));
  await waitFor(() =>
    expect(shown.called("mcpProxy.signIn.begin")).toEqual([
      { machine: "mac", server: "notes", start: "join" },
    ]),
  );
  expect([
    asking.getAttribute("aria-label"),
    asking.textContent?.includes(
      "Every Tendy on this machine reaches the server as you.",
    ),
    before,
  ]).toEqual(["Sign in to notes on this machine?", true, []]);
});
