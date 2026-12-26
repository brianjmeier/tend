import { afterEach, describe, expect, test } from "bun:test";
import type { Json, Tend } from "tend";
import { garden } from "tend/testing";
import {
  appNamed,
  calmMac,
  personsSettings,
  playMac,
  role,
  text,
  type Answers,
  type PlayedMac,
  type Asked,
} from "./fixtures";
import computer from "./index";

const NOTES = { window: 7, pid: 70 };
const MAIL = { window: 12, pid: 90 };

const shown = (
  { window, pid }: typeof NOTES,
  app_name: string,
  title: string,
  z_index: number,
) => ({
  window_id: window,
  pid,
  app_name,
  title,
  bounds: { x: 100, y: 50, width: 640, height: 400 },
  is_on_screen: true,
  layer: 0,
  z_index,
});
const WINDOWS = [
  shown(NOTES, "Notes", "Shopping", 1),
  shown(MAIL, "Mail", "Offer from Harbour Cafe", 2),
];

/** Notes, and Mail in front of it. */
const twoApps: Answers = (asked) => {
  if (asked.tool === "list_windows")
    return text("windows", {
      windows: WINDOWS.filter(
        (one) => asked.input.pid === undefined || one.pid === asked.input.pid,
      ),
    });
  if (asked.tool === "launch_app")
    return text("opened", {
      windows: WINDOWS.filter(
        (one) => `/Applications/${one.app_name}.app` === asked.input.name,
      ),
    });
  return calmMac(asked);
};

const played: PlayedMac[] = [];
afterEach(() => {
  for (const mac of played.splice(0)) expect(mac.misfits).toEqual([]);
});

const DESKTOPS = ["mac", "x11"] as const;

const ready = (front: number | null, desktop: (typeof DESKTOPS)[number]) => {
  const g = garden({
    toolkits: [computer, personsSettings("", "not listed")],
    roles: [role("driver", ["computer"])],
  });
  const mac = playMac(
    g.world.processes,
    "/opt/tend",
    { screen: true, accessibility: true },
    twoApps,
  );
  if (desktop === "mac") played.push(mac);
  else mac.on(desktop, { DISPLAY: ":0" });
  mac.now({ front: front === null });
  return { g, mac, tend: g.wear("driver") };
};

/** The Tendy needs the window's app, and the person answers the card that raises. */
const allowed = async (
  { g, tend }: Pick<ReturnType<typeof ready>, "g" | "tend">,
  { window }: typeof NOTES,
): Promise<void> => {
  await tend.call("computer.look", { window });
  const card = g.record().asks.at(-1);
  if (card !== undefined) await g.answer(card.id, "Allow");
  await tend.call("computer.look", { window });
};

const AT = { element: "s00000001:1" };
const TOOLS: readonly (readonly [string, { readonly [key: string]: Json }])[] =
  [
    ["computer.click", AT],
    // Where a row is, since on Linux a click from behind goes to no other point.
    ["computer.click", { x: 120, y: 60 }],
    ["computer.type", { ...AT, text: "oat milk" }],
    ["computer.key", { ...AT, keys: ["return"] }],
    ["computer.key", { keys: ["return"] }],
    ["computer.key", { keys: ["command", "s"] }],
    ["computer.set", { ...AT, value: "oat milk" }],
    ["computer.menu", { path: ["File", "Export"] }],
    ["computer.scroll", { ...AT, direction: "down", notches: 3 }],
    ["computer.drag", { x: 40, y: 40, toX: 90, toY: 90 }],
  ];
const POINTERS = ["computer.click", "computer.scroll", "computer.drag"];

type Sent = Pick<Asked, "tool" | "input">;

/** What the helper was asked to do itself, as it does with text and Return on Linux. */
const sentByHelper = (mac: PlayedMac): readonly Sent[] =>
  mac.questions.flatMap((one) => {
    const input = one as Asked["input"];
    const tool = String(input.action);
    return ["write", "submit", "keys", "set"].includes(tool)
      ? [{ tool, input }]
      : [];
  });

/** What reached an app: every call but the lists of what is open, and every key the helper sent. */
const reached = (
  mac: PlayedMac,
  { pid }: typeof NOTES,
  before = { asked: 0, keys: 0 },
): readonly string[] =>
  [
    ...mac.asked.slice(before.asked),
    ...mac.after,
    ...sentByHelper(mac).slice(before.keys),
  ]
    .filter((one) => one.tool !== "list_windows" && one.input.pid === pid)
    .map((one) => one.tool);

const soFar = (mac: PlayedMac) => ({
  asked: mac.asked.length,
  keys: sentByHelper(mac).length,
});

const takeOver = (tend: Tend) =>
  tend.call("computer.takeOver", { why: "adding oat milk" });

describe.each([...DESKTOPS])(
  "on %s, with Notes allowed, and Mail open in front of it",
  (desktop) => {
    test("nothing is sent to Mail, whatever the tool, from behind or in front", async () => {
      for (const isFront of [false, true]) {
        const played = ready(null, desktop);
        await allowed(played, NOTES);
        const { tend, mac } = played;
        if (isFront) await takeOver(tend);
        await tend.call("computer.look", { window: MAIL.window });
        for (const [tool, input] of TOOLS)
          await tend.call(tool, { ...input, window: MAIL.window });
        expect(reached(mac, MAIL)).toEqual([]);
      }
    });

    test("nothing is sent to Notes once it is taken off the list, however late before the action that is", async () => {
      for (const isFront of [false, true])
        for (const [tool, input] of TOOLS) {
          const played = ready(null, desktop);
          await allowed(played, NOTES);
          const { g, tend, mac } = played;
          if (isFront) await takeOver(tend);
          const before = soFar(mac);
          const asked = mac.questions.length;
          // The first question shows who acts there. The next is the last one before it is sent.
          mac.atQuestion(2, () => g.choose("overlay.allowed", []));
          const answer = await tend.call(tool, {
            ...input,
            window: NOTES.window,
          });
          expect([tool, isFront, answer.kind]).toEqual([
            tool,
            isFront,
            "refused",
          ]);
          expect([tool, reached(mac, NOTES, before)]).toEqual([tool, []]);
          // A drag from behind is refused before that.
          if (tool !== "computer.drag" || isFront)
            expect(mac.questions.length).toBeGreaterThan(asked + 1);
        }
    });

    for (const [tool, input] of TOOLS.filter(([one]) => POINTERS.includes(one)))
      test(`${tool} ${JSON.stringify(input)} sends nothing in front while Mail stays there`, async () => {
        const played = ready(MAIL.window, desktop);
        await allowed(played, NOTES);
        const { tend, mac } = played;
        await takeOver(tend);
        await tend.call(tool, { ...input, window: NOTES.window });
        expect(
          mac.asked.filter((one) => one.input.delivery_mode === "foreground"),
        ).toEqual([]);
      });

    for (const [tool, input] of TOOLS.filter(
      ([one]) => !POINTERS.includes(one),
    ))
      test(`${tool} ${JSON.stringify(input)} goes to Notes alone after taking over, never to the front`, async () => {
        const played = ready(null, desktop);
        await allowed(played, NOTES);
        const { tend, mac } = played;
        await takeOver(tend);
        const before = soFar(mac);
        await tend.call(tool, { ...input, window: NOTES.window });
        const sent = [
          ...mac.asked.slice(before.asked),
          ...sentByHelper(mac).slice(before.keys),
        ].filter((one) => one.tool !== "list_windows");
        expect(new Set(sent.map((one) => one.input.pid))).toEqual(
          new Set([NOTES.pid]),
        );
        expect(sent[0]?.input.delivery_mode ?? "background").toBe("background");
      });

    test("an app removed from the list while checking whether to open it is not started", async () => {
      const played = ready(null, desktop);
      await allowed(played, NOTES);
      const { mac, tend, g } = played;
      if (desktop === "x11")
        mac.helpedBy(({ action }) =>
          action === "app"
            ? {
                app: appNamed("Notes"),
                persons: false,
                keys: "away",
                command: ["/usr/bin/notes"],
              }
            : undefined,
        );
      mac.atQuestion(2, () => g.choose("overlay.allowed", []));
      const answer = await tend.call("computer.open", { app: "Notes" });
      expect(mac.asked.map((one) => one.tool)).not.toContain("launch_app");
      expect(answer.kind).toBe("refused");
    });

    test("Mail is not opened", async () => {
      const played = ready(null, desktop);
      await allowed(played, NOTES);
      await played.tend.call("computer.open", { app: "Mail" });
      expect(played.mac.asked.map((one) => one.tool)).not.toContain(
        "launch_app",
      );
    });

    test("the list names Mail and says nothing of what is in it", async () => {
      const played = ready(null, desktop);
      await allowed(played, NOTES);
      const said = JSON.stringify(
        await played.tend.call("computer.windows", {}),
      );
      expect(said).toContain("Shopping");
      expect(said).toContain("Mail");
      expect(said).not.toContain("Harbour");
    });

    test("Notes is out of reach from the moment the person takes it off the list", async () => {
      const played = ready(null, desktop);
      await allowed(played, NOTES);
      const { g, tend, mac } = played;
      const before = soFar(mac);
      g.choose("overlay.allowed", []);
      await tend.call("computer.click", { ...AT, window: NOTES.window });
      await tend.call("computer.look", { window: NOTES.window });
      expect(reached(mac, NOTES, before)).toEqual([]);
    });
  },
);

test.each(["keeps", "act"] as const)(
  "removing an app while Linux checks %s stops the action before it is sent",
  async (when) => {
    const played = ready(null, "x11");
    await allowed(played, NOTES);
    const { g, tend, mac } = played;
    const before = soFar(mac);
    mac.helpedBy(({ action }) => {
      if (action === when) g.choose("overlay.allowed", []);
      return undefined;
    });
    const answer =
      when === "keeps"
        ? await tend.call("computer.key", {
            ...AT,
            window: NOTES.window,
            keys: ["return"],
          })
        : await tend.call("computer.click", { ...AT, window: NOTES.window });
    expect(reached(mac, NOTES, before)).toEqual([]);
    expect(answer.kind).toBe("refused");
  },
);

test("on Linux a text goes with its app and its row, so the helper can hold both to what they were", async () => {
  const played = ready(null, "x11");
  await allowed(played, NOTES);
  const { tend, mac } = played;
  await tend.call("computer.type", {
    ...AT,
    window: NOTES.window,
    text: "oat milk",
  });
  const sent = sentByHelper(mac).map((one) => one.input);
  expect(sent.map(({ text }) => text).join("")).toBe("oat milk");
  for (const one of sent)
    expect(one).toMatchObject({
      ...NOTES,
      bundle: "com.example.Notes",
      team: "HARBOUR001",
      row: { role: "AXButton", name: "", x: 120, y: 60 },
    });
  expect(mac.asked.map((one) => one.tool)).not.toContain("type_text");
});

test("only mac.ts opens the driver and sends anything to it", async () => {
  const opens = [];
  const sends = [];
  const asks = [];
  for (const file of new Bun.Glob("**/*.ts").scanSync(import.meta.dir)) {
    if (file.endsWith(".test.ts")) continue;
    const code = await Bun.file(`${import.meta.dir}/${file}`).text();
    if (code.includes("openDriver")) opens.push(file);
    if (/driver\??\.call\(/.test(code)) sends.push(file);
    if (/system\.first\(/.test(code)) asks.push(file);
  }
  expect(opens.sort()).toEqual(["driver.ts", "mac.ts"]);
  expect(sends).toEqual(["mac.ts"]);
  expect(asks).toEqual(["mac.ts"]);
});

test("on Linux, where the driver's rows do not name a file dialog, one that cannot be told apart stops everything", async () => {
  const { g, mac, tend } = ready(null, "x11");
  await allowed({ g, tend }, NOTES);
  mac.now({ panel: "unsure" });
  const before = soFar(mac);
  for (const [tool, input] of [["computer.look", {}] as const, ...TOOLS])
    expect(
      JSON.stringify(
        await tend.call(
          tool as never,
          { window: NOTES.window, ...input } as never,
        ),
      ),
    ).toMatch(/could not tell whether an Open or Save panel|Only while|front/);
  expect(reached(mac, NOTES, before)).toEqual([]);
});
