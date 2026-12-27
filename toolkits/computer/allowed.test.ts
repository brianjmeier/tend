import { afterEach, describe, expect, test } from "bun:test";
import type { Json, Tend } from "tend";
import { garden } from "tend/testing";
import {
  allows,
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

const ready = (front: number | null) => {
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
  played.push(mac);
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
    ["computer.click", { x: 40, y: 40 }],
    ["computer.type", { ...AT, text: "oat milk" }],
    ["computer.key", { keys: ["return"] }],
    ["computer.key", { keys: ["command", "s"] }],
    ["computer.set", { ...AT, value: "oat milk" }],
    ["computer.menu", { path: ["File", "Export"] }],
    ["computer.scroll", { ...AT, direction: "down", notches: 3 }],
    ["computer.drag", { x: 40, y: 40, toX: 90, toY: 90 }],
  ];
const POINTERS = ["computer.click", "computer.scroll", "computer.drag"];

/** What reached an app: every call but the lists of what is open. */
const reached = (
  asked: readonly Asked[],
  { pid }: typeof NOTES,
): readonly string[] =>
  asked
    .filter((one) => one.tool !== "list_windows" && one.input.pid === pid)
    .map((one) => one.tool);

const takeOver = (tend: Tend) =>
  tend.call("computer.takeOver", { why: "adding oat milk" });

describe("with Notes allowed, and Mail open in front of it", () => {
  test("nothing is sent to Mail, whatever the tool, from behind or in front", async () => {
    for (const isFront of [false, true]) {
      const played = ready(null);
      await allowed(played, NOTES);
      const { tend, mac } = played;
      if (isFront) await takeOver(tend);
      await tend.call("computer.look", { window: MAIL.window });
      for (const [tool, input] of TOOLS)
        await tend.call(tool, { ...input, window: MAIL.window });
      expect(reached([...mac.asked, ...mac.after], MAIL)).toEqual([]);
    }
  });

  test("nothing is sent to Notes once it is taken off the list, however late before the action that is", async () => {
    for (const isFront of [false, true])
      for (const [tool, input] of TOOLS) {
        const played = ready(null);
        await allowed(played, NOTES);
        const { g, tend, mac } = played;
        if (isFront) await takeOver(tend);
        const before = mac.asked.length;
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
        expect([tool, reached(mac.asked.slice(before), NOTES)]).toEqual([
          tool,
          [],
        ]);
        // A drag from behind is refused before that.
        if (tool !== "computer.drag" || isFront)
          expect(mac.questions.length).toBeGreaterThan(asked + 1);
      }
  });

  for (const [tool, input] of TOOLS.filter(([one]) => POINTERS.includes(one)))
    test(`${tool} ${JSON.stringify(input)} sends nothing in front while Mail stays there`, async () => {
      const played = ready(MAIL.window);
      await allowed(played, NOTES);
      const { tend, mac } = played;
      await takeOver(tend);
      await tend.call(tool, { ...input, window: NOTES.window });
      expect(
        mac.asked.filter((one) => one.input.delivery_mode === "foreground"),
      ).toEqual([]);
    });

  for (const [tool, input] of TOOLS.filter(([one]) => !POINTERS.includes(one)))
    test(`${tool} ${JSON.stringify(input)} goes to Notes alone after taking over, never to the front`, async () => {
      const played = ready(null);
      await allowed(played, NOTES);
      const { tend, mac } = played;
      await takeOver(tend);
      const before = mac.asked.length;
      await tend.call(tool, { ...input, window: NOTES.window });
      const sent = mac.asked
        .slice(before)
        .filter((one) => one.tool !== "list_windows");
      expect(new Set(sent.map((one) => one.input.pid))).toEqual(
        new Set([NOTES.pid]),
      );
      expect(sent[0]!.input.delivery_mode ?? "background").toBe("background");
    });

  for (const change of ["removed", "excluded", "bundle", "team", "path"])
    test(`Notes is not opened when its last check changes: ${change}`, async () => {
      const played = ready(null);
      await allowed(played, NOTES);
      const { g, mac, tend } = played;
      const cards = g.record().asks.length;
      mac.atQuestion(2, () => {
        if (change === "removed") g.choose("overlay.allowed", []);
        else if (change === "excluded") g.choose("overlay.excluded", "Notes");
        else if (change === "path")
          mac.helpedBy(({ action }) =>
            action === "app"
              ? {
                  app: appNamed("Notes"),
                  path: "/Other/Notes.app",
                  persons: false,
                  keys: "here",
                }
              : undefined,
          );
        else mac.app("Notes", { [change]: "other" });
      });
      const answer = await tend.call("computer.open", { app: "Notes" });
      expect(mac.asked.map((one) => one.tool)).not.toContain("launch_app");
      expect(answer.kind).toBe("refused");
      if (change !== "removed") expect(g.record().asks).toHaveLength(cards);
    });

  for (const revoked of [true, false])
    test(`Notes is checked again at launch when permission changes for ${revoked ? "Notes" : "Mail"}`, async () => {
      const played = ready(null);
      await allowed(played, NOTES);
      const { g, mac, tend } = played;
      const act = computer.tools.act;
      let last = false;
      let changed = false;
      mac.atQuestion(2, () => {
        last = true;
      });
      // Change the setting while the final permission check is awaiting
      // its answer, before the request is sent to the driver.
      const call = (actual: Tend, input: Parameters<typeof act.call>[1]) => {
        const setting: Tend["setting"] = (key, shape) => {
          const read = actual.setting(key, shape);
          if (last && key === "overlay.allowed") {
            last = false;
            queueMicrotask(() => {
              if (revoked) g.choose("overlay.allowed", []);
              else allows(g, tend, ["Mail"]);
              changed = true;
            });
          }
          return read;
        };
        return act.call({ ...actual, setting }, input);
      };
      g.swap({
        kind: "toolkit",
        toolkit: {
          ...computer,
          tools: { ...computer.tools, act: { ...act, call } },
        },
      });
      const answer = await tend.call("computer.open", { app: "Notes" });
      expect(changed).toBe(true);
      expect(
        mac.asked
          .filter((one) => one.tool === "launch_app")
          .map((one) => one.input.name),
      ).toEqual(revoked ? [] : ["/Applications/Notes.app"]);
      expect(answer.kind).toBe(revoked ? "refused" : "done");
    });

  test("Mail is not opened", async () => {
    const played = ready(null);
    await allowed(played, NOTES);
    await played.tend.call("computer.open", { app: "Mail" });
    expect(played.mac.asked.map((one) => one.tool)).not.toContain("launch_app");
  });

  test("the list names Mail and says nothing of what is in it", async () => {
    const played = ready(null);
    await allowed(played, NOTES);
    const said = JSON.stringify(await played.tend.call("computer.windows", {}));
    expect(said).toContain("Shopping");
    expect(said).toContain("Mail");
    expect(said).not.toContain("Harbour");
  });

  test("Notes is out of reach from the moment the person takes it off the list", async () => {
    const played = ready(null);
    await allowed(played, NOTES);
    const { g, tend, mac } = played;
    const before = mac.asked.length;
    g.choose("overlay.allowed", []);
    await tend.call("computer.click", { ...AT, window: NOTES.window });
    await tend.call("computer.look", { window: NOTES.window });
    expect(reached(mac.asked.slice(before), NOTES)).toEqual([]);
  });
});

test("only mac.ts opens the driver and sends anything to it", async () => {
  const opens = [];
  const sends = [];
  for (const file of new Bun.Glob("**/*.ts").scanSync(import.meta.dir)) {
    if (file.endsWith(".test.ts")) continue;
    const code = await Bun.file(`${import.meta.dir}/${file}`).text();
    if (code.includes("openDriver")) opens.push(file);
    if (/driver\??\.call\(/.test(code)) sends.push(file);
  }
  expect(opens.sort()).toEqual(["driver.ts", "mac.ts"]);
  expect(sends).toEqual(["mac.ts"]);
});
