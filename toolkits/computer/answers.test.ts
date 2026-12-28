import { afterEach, expect, test } from "bun:test";
import type { Answer, Json } from "tend";
import { garden } from "tend/testing";
import {
  allows,
  calmMac,
  personsSettings,
  playMac,
  role,
  text,
  type Answers,
  type PlayedMac,
} from "./fixtures";
import computer from "./index";

const played: PlayedMac[] = [];
afterEach(() => {
  for (const mac of played.splice(0)) expect(mac.misfits).toEqual([]);
});

/** The driver's own words at the end of every act, since Tend has it wait for no window. */
const NOT_WAITED =
  '\n\n⏭️ Window changes not observed: post_action_wait "none" returned without waiting. A later window change may be reported on the same caller\'s next action for that process.';
const UNSURE = { verified: false, effect: "unverifiable" } as const;
const CHROME_KEY =
  'Chromium and Electron apps often drop background key events, so this one may not have arrived. If the window shows no change, retry with delivery_mode:"foreground" and window_id.';

type Says = readonly [words: string, facts: { readonly [key: string]: Json }];

/** What a Tendy hears of an act the driver answers so, after a look that held these words alone, or all rows. */
const heard = async (
  [name, input, tool]: readonly [
    string,
    { readonly [key: string]: Json },
    string,
  ],
  [words, facts]: Says,
  look: { readonly find?: string } = {},
  isError = false,
): Promise<string> => {
  const g = garden({
    toolkits: [computer, personsSettings("", "not listed")],
    roles: [role("driver", ["computer"])],
  });
  const answers: Answers = (asked) =>
    asked.tool === tool
      ? { ...text(`${words}${NOT_WAITED}`, facts), isError }
      : calmMac(asked);
  const mac = playMac(
    g.world.processes,
    "/opt/tend",
    { screen: true, accessibility: true },
    answers,
  );
  played.push(mac);
  const tend = g.wear("driver");
  allows(g, tend, ["Notes"]);
  await tend.call("computer.look", { window: 7, ...look });
  const answer: Answer = await tend.call(`computer.${name}`, {
    window: 7,
    ...input,
  });
  if (answer.kind === "refused") return answer.refusal.why;
  return answer.kind === "done" ? String(answer.done.said) : answer.kind;
};

const AT = { element: "s00000001:1" };
const THEIRS =
  /pid 70|AX[A-Z]|accessibility|foreground|post_action|gave no reason|native|not observed|✅|📨/;

const KEY = ["key", { keys: ["Return"] }, "press_key"] as const;
const SHORTCUT = ["key", { keys: ["command", "f"] }, "hotkey"] as const;
const CLICK = ["click", AT, "click"] as const;
const MENU = ["menu", { path: ["File", "Export…"] }, "invoke_menu"] as const;
const SET = ["set", { ...AT, value: "Porto" }, "set_value"] as const;

test.each([
  [
    "a key",
    KEY,
    ["✅ Pressed return on pid 70.", { path: "key_events", ...UNSURE }],
    "Key sent: return.",
  ],
  [
    "a shortcut",
    SHORTCUT,
    [
      "Pressed cmd+f on pid 70. Read the window before sending it again.",
      { path: "key_events", ...UNSURE },
    ],
    "Key sent: command+f.",
  ],
  [
    "a click",
    CLICK,
    ['✅ Performed AXPress on [1] AXButton "Add".', { path: "ax", ...UNSURE }],
    "Click sent.",
  ],
  [
    "a double click",
    ["click", { x: 240, y: 120, count: 2 }, "click"],
    [
      '✅ Posted double-click to pid 70 (background CGEvent routed to the pid; the hardware pointer was not moved, so apps that read the pointer position may not receive it at the target; not driver-verified — confirm via screenshot and retry with delivery_mode:"foreground" if nothing changed).',
      UNSURE,
    ],
    "Double click sent.",
  ],
  [
    "a right click",
    ["click", { ...AT, button: "right" }, "click"],
    ['✅ Performed AXShowMenu on [1] AXButton "Add".', UNSURE],
    "Right click sent.",
  ],
  [
    "a menu",
    MENU,
    [
      "Resolved the live native menu path and dispatched its final accessibility action; verify the command's semantic effect from fresh state.",
      {},
    ],
    "Menu choice sent: File > Export….",
  ],
  [
    "a value",
    SET,
    [
      "📨 Sent (unverified) AXValue on [1] AXTextField. AXValue read-back is not trusted for web content; verify the renderer via screenshot or use the browser page tools.",
      { path: "ax", ...UNSURE, escalation: { recommended: "px" } },
    ],
    "Value sent.",
  ],
] as const)(
  "%s that was sent is answered as sent, in Tend's words and by its name",
  async (_what, act, says, words) => {
    const said = await heard(act, says as Says);
    expect(said).toStartWith(words);
    expect(said).not.toMatch(THEIRS);
    expect(said).not.toContain("not have arrived");
  },
);

test("text the driver saw arrive is told by its length", async () => {
  const said = await heard(
    ["type", { ...AT, text: "oat milk" }, "type_text"],
    [
      "✅ Inserted 8 char(s) into [1] AXTextField via accessibility.",
      { verified: true, effect: "confirmed", route: "accessibility" },
    ],
  );
  expect(said).toStartWith("All 8 characters were typed.");
  expect(said).not.toMatch(THEIRS);
});

test.each([
  ["a key", KEY],
  ["a shortcut", SHORTCUT],
] as const)(
  "%s that Chrome may have dropped is answered as sent, and as one that may not have arrived",
  async (_what, act) => {
    const said = await heard(act, [
      `✅ Pressed it on pid 70. ${CHROME_KEY}`,
      { path: "key_events", ...UNSURE },
    ]);
    expect(said).toStartWith("Key sent: ");
    expect(said.match(/may not have arrived/g)).toHaveLength(1);
    expect(said).not.toMatch(THEIRS);
  },
);

test("that the app came to the front meanwhile is told in whole sentences", async () => {
  const said = await heard(SET, [
    "✅ Set AXValue on [1] AXTextField. Value already matched; write was idempotent. Note: the app made itself the active app during this call; Cua Driver made the user's app active again.",
    { verified: true, effect: "confirmed" },
  ]);
  expect(said.split("\n\n")[1]).toBe(
    "Note: the app made itself the active app during this call; Tend's driver made the user's app active again.",
  );
});

test("what the driver warns of after a click is kept, and its way to the front is not", async () => {
  const said = await heard(CLICK, [
    '✅ Performed AXPress on [1] AXButton "Add".\n⚠️ The page did not change after this background press. Some web controls act only for a focused page. Check the window before retrying; if it did not react, retry with delivery_mode:"foreground".',
    { path: "ax", verified: false, effect: "suspected_noop" },
  ]);
  expect(said).toStartWith("Click sent.");
  expect(said).toContain("The page did not change");
  expect(said).not.toMatch(THEIRS);
  expect(said).not.toContain("computer.takeOver");
});

/** The driver leads with what matters, or ends its first line with it. */
test.each([
  [
    "a menu that may still be open",
    MENU,
    "The File menu this call opened may still be open: press escape on the window before other input. Invoked File > Export… through accessibility with the app in the background (not activated); verify the command's semantic effect from fresh state.",
    "The File menu this call opened may still be open: press escape on the window before other input.",
  ],
  [
    "a save that may not have run",
    MENU,
    "Pressed File > Save through accessibility with the app in the background (not activated), but /tmp/list.txt did not change on disk within 2 s. The document may have had no unsaved changes, or the save did not run; verify from fresh state.",
    "/tmp/list.txt did not change on disk within 2 s. The document may have had no unsaved changes, or the save did not run",
  ],
  [
    "a page that did not change",
    CLICK,
    '✅ Performed AXPress on [1] AXButton "Add. Now". ⚠️ The page did not change after this background press.',
    "The page did not change after this background press.",
  ],
  [
    "a window that closed",
    CLICK,
    'Performed AXPress on [1] AXButton "OK"; its window 7 closed, although the app returned AX error -25204. Read the app\'s windows before acting again.',
    "its window 7 closed",
  ],
  [
    "a field that did not take the keyboard",
    CLICK,
    '📨 Clicked [1] AXTextField "Town" at its centre (220, 110), but neither that click nor an AXFocused write gave it keyboard focus; the application still reports another element focused.',
    "That field did not take the keyboard",
  ],
  [
    "a document that may keep its old text",
    SET,
    "✅ Set AXValue on [1] AXTextArea. Warning: the document is not marked edited, so saving or closing it may keep the old content.",
    "Warning: the document is not marked edited, so saving or closing it may keep the old content.",
  ],
  [
    "a value of which a part arrived",
    SET,
    "📨 Sent (unverified) 5 character(s) into [1] AXTextField through the app's own editing pipeline. Only 3 of 5 character(s) were observed in the control.",
    "Only 3 of 5 character(s) were observed in the control.",
  ],
  [
    "a drop that waited",
    CLICK,
    "✅ Something new of a later driver. It has a warning of its own.",
    "It has a warning of its own.",
  ],
] as const)(
  "%s is told, wherever the driver says it",
  async (_what, act, words, told) => {
    const said = await heard(act, [words, UNSURE]);
    expect(said).toContain(told);
    expect(said).not.toMatch(
      /not activated|semantic effect|Performed AX|Set AX|editing pipeline|✅|📨/,
    );
  },
);

test.each([
  [
    CLICK,
    '✅ Focused [1] AXTextField "Town": a text control has no AXPress, so the click set keyboard focus, confirmed by AX read-back.',
  ],
  [
    CLICK,
    '✅ Selected nearest AXRow for [1] AXCell "Oats"; confirmed AXSelected=true.',
  ],
  [CLICK, "✅ PX hit-test pressed the background element via AX."],
  [
    CLICK,
    "PX hit-test pressed the AXMenuItem under the point via AX: it is an item of an open web popup, which a background pointer click would close without choosing.",
  ],
  [
    CLICK,
    '✅ Focused [1] AXTextField "Town" with a pointer click at its centre (220, 110): the AXFocused write did not stick; focus confirmed by AX read-back.',
  ],
  [
    CLICK,
    "✅ Posted click at screen-point (220,110) for pid 70 (foreground: exact window activated, hardware pointer moved to the target, HID event tap; not driver-verified — confirm via screenshot).",
  ],
  [
    CLICK,
    '✅ Posted a click at the center of [1] AXLink "Oats": this web content does not advertise AXPress, so the press would be a no-op (not driver-verified).',
  ],
  [
    MENU,
    "Pressed File > Save through accessibility with the app in the background (not activated).",
  ],
  [
    SET,
    "✅ '4' is already selected in AXPopUpButton [1] \"Town\"; nothing was changed.",
  ],
  [
    SET,
    "✅ Typed 5 character(s) into [1] AXTextField through the app's own editing pipeline. Delivery is not readable through AX.",
  ],
  [
    SET,
    "✅ Set AXValue on [1] AXTextArea after focusing it (the first write was not applied). A net-zero key edit (space, backspace) was sent so the document registers the change and saves it; an accessibility write alone does not.",
  ],
  [
    SET,
    "📨 Sent (unverified) AXValue on [1] AXTextField. Read-back did not confirm the value; verify via screenshot.",
  ],
  [
    SET,
    "📨 Sent (unverified) AXValue on [1] AXTextField. Value is not readable through AX; could not confirm.",
  ],
  [
    CLICK,
    "✅ Posted right-click to pid 70 (background: the app was told it is active through the AppKit activation event (not raised; the user's window keeps focus) and the click was posted to the pid as NSEvent-built mouse events; the first click after activation can only make its window key, and GTK may show the effect only after the next input; not driver-verified — confirm via screenshot).",
  ],
  [
    SHORTCUT,
    "Pressed cmd+f on pid 70. Read the window before sending it again.",
  ],
  [
    SHORTCUT,
    "cmd+f is the key equivalent of Edit > Find. Key events do not reach a background app's menus, so no keys were sent. Invoked Edit > Find through accessibility with the app in the background (not activated); verify the command's semantic effect from fresh state.",
  ],
  [
    SET,
    "✅ Set AXValue on [1] AXTextField. Value already matched; write was idempotent. Committed via AXConfirm. Typed value retained.",
  ],
  [
    SET,
    "✅ Selected 'Porto' in AXPopUpButton [1] \"Town\" by typing its title into the closed popup (type-select; the menu was not opened, so the window order did not change).",
  ],
] as const)(
  "of what went as asked nothing is told but that it was sent (%#)",
  async (act, words) => {
    const said = await heard(act, [
      words,
      { verified: true, effect: "confirmed" },
    ]);
    expect(
      said.split("\n\n").filter((one) => !one.startsWith("Read back")),
    ).toHaveLength(1);
  },
);

test("a click that opened a menu says so", async () => {
  const said = await heard(CLICK, [
    '✅ Performed AXPress on [1] AXPopUpButton "Town". Its menu is open in the accessibility tree.\n\nThis is a popup/select button; its menu is open. Available options: ["Porto"]\n⚠️ If none shows, retry with delivery_mode:"foreground"',
    { path: "ax", ...UNSURE },
  ]);
  expect(said).toStartWith("Click sent.\n\nIts menu is open.");
  expect(said).toContain("Porto");
  expect(said).not.toMatch(THEIRS);
});

test("an act nobody saw do anything is said to be so, and one the driver confirmed is not", async () => {
  const only = { find: "Add" };
  const doubt = "could not confirm";
  for (const act of [KEY, CLICK] as const) {
    expect(await heard(act, ["✅ Pressed it.", UNSURE], only)).toContain(doubt);
    expect(
      await heard(
        act,
        ["✅ Pressed it.", { verified: true, effect: "confirmed" }],
        only,
      ),
    ).not.toContain(doubt);
  }
  // The rows that changed after it say what it did.
  expect(await heard(KEY, ["✅ Pressed it.", UNSURE])).toContain(doubt);
});

test("a refusal is told without the driver's note that it did not wait", async () => {
  const said = await heard(
    CLICK,
    ["Background input refused: the window did not take the keyboard.", UNSURE],
    {},
    true,
  );
  expect(said).toBe(
    "Background input refused: the window did not take the keyboard.",
  );
});

test("a refusal without a word that helps still says that there was no reason", async () => {
  const g = garden({
    toolkits: [computer, personsSettings("", "not listed")],
    roles: [role("driver", ["computer"])],
  });
  playMac(
    g.world.processes,
    "/opt/tend",
    { screen: true, accessibility: true },
    (asked) =>
      asked.tool === "click"
        ? { ...text("The route is background_unavailable."), isError: true }
        : calmMac(asked),
  );
  const tend = g.wear("driver");
  allows(g, tend, ["Notes"]);
  await tend.call("computer.look", { window: 7 });
  expect(await tend.call("computer.click", { window: 7, ...AT })).toMatchObject(
    { refusal: { why: expect.stringContaining("gave no reason") } },
  );
});
