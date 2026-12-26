import { afterEach, expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import {
  NONE_READ,
  NOT_ASKED,
  NOT_TOLD,
  type LetGo,
  type TendyStands,
} from "../../../packages/protocol/src/overlay";
import {
  cleanupScratch,
  FAKE_REPO,
  homeOf,
  linkedPairOn,
  linesOf,
  listedOn,
  mcpCalled,
  mcpListed,
  realBuild,
  rpc,
  rpcAnswer,
  sayOf,
  SDK,
  send,
  shaping,
  startOn,
  tendyToken,
  launched,
  unshaped,
} from "./test-support/compose-harness";
import { codeWithComputer, playedMacApp } from "./test-support/compose-mac";

afterEach(cleanupScratch);

test("Tendies on both sides of a link use the person's Mac by name, and never Tend's own window", async () => {
  const code = await codeWithComputer();
  const { mac, inApp } = playedMacApp();
  const ran = new Set<string>();
  shaping.world = (world, machine) => inApp(world, () => ran.add(machine.kind));
  const pair = await linkedPairOn(
    code,
    (under) => realBuild(`${under}/builds`, SDK),
    FAKE_REPO,
    "yolo",
    "dialing",
  ).finally(unshaped);
  try {
    const home = await homeOf(pair.home);
    const granted = await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: home,
      id: "roles.carry",
      path: [],
      value: [{ role: "builder", toolkit: "computer" }],
    });
    expect(granted.status).toBe(200);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    await listedOn(pair.home, far);
    const near = await startOn(pair.home, home, "local", "yolo");
    const listings = [];
    for (const [daemon, tendy] of [
      [pair.far(), far],
      [pair.home, near],
    ] as const) {
      const token = tendyToken(daemon, 0);
      const tools = (await mcpListed(daemon, token)).filter((tool) =>
        tool.name.startsWith("computer_"),
      );
      listings.push(tools);
      const closed = await mcpCalled(daemon, token, "computer_windows", {});
      expect(JSON.stringify(closed)).toContain('"app":"Notes"');
      expect(JSON.stringify(closed)).not.toContain("Shopping");
      await mcpCalled(daemon, token, "computer_look", { window: 7 });
      const card = (
        await rpcAnswer(pair.home, "asks.list", pair.home.app, {})
      ).find((one) => one.key?.includes(tendy))!;
      expect(
        (
          await rpc(pair.home, "asks.answer", pair.home.app, {
            ask: card.id,
            version: card.version,
            replies: [{ kind: "picked", labels: ["Allow"], words: "" }],
          })
        ).status,
      ).toBe(200);
      expect(
        await mcpCalled(daemon, token, "computer_windows", {}),
      ).toMatchObject({
        done: {
          windows: [
            { window: 7, app: "Notes", title: "Shopping" },
            { window: 9, app: "Notes", title: "Recipes" },
          ],
        },
      });
      const response = await send(daemon, "POST", "/v1/mcp", token, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "computer_look", arguments: { window: 7 } },
      });
      expect(response.body).toMatchObject({
        result: {
          content: [
            { type: "text" },
            { type: "image", mimeType: "image/jpeg", data: "/9j/2Q==" },
          ],
        },
      });
      const click = { element: "s00000001:1" };
      // Home's next listing is held back, and a click changes nothing in one, so it is answered all the same.
      if (daemon !== pair.home) pair.holdListings();
      expect(
        await mcpCalled(daemon, token, "computer_click", {
          ...click,
          window: 7,
        }),
      ).toMatchObject({ kind: "done" });
      pair.letListingsGo();
      const { name } = (await linesOf(pair.home)).find(
        (one) => one.id === tendy,
      )!;
      expect(JSON.stringify(mac.rows.at(-1))).toContain(
        `${name} is working in Notes in the background`,
      );
      expect(
        (
          await mcpCalled(daemon, token, "computer_click", {
            ...click,
            window: 8,
          })
        ).kind,
      ).toBe("refused");
      // The overlay's chat has the keyboard, and its page says what the person does there.
      const page = (changes: number, letGo: LetGo) =>
        rpcAnswer(pair.home, "overlay.here", pair.home.app, {
          changes,
          shown: true,
          letGo,
        });
      const clicks = () =>
        mcpCalled(daemon, token, "computer_click", { ...click, window: 7 });
      const { changes } = await page(NONE_READ, NOT_ASKED);
      await mcpCalled(daemon, token, "computer_takeOver", { why: "sorting" });
      mac.now({ front: false });
      const hears = page(changes, NOT_ASKED);
      const whileWriting = clicks();
      const first = (await hears).letGo!;
      const hearsAgain = page(changes, { n: first, keyboard: "writing" });
      expect(JSON.stringify(await whileWriting)).toContain(
        "The person is writing in Tend's chat",
      );
      const afterwards = clicks();
      const second = (await hearsAgain).letGo!;
      mac.now({ front: true });
      void page(changes, { n: second, keyboard: "let-go" }).catch(() => {});
      expect(await afterwards).toMatchObject({ kind: "done" });
      await mcpCalled(daemon, token, "computer_giveBack", {});
    }
    expect(listings[0]).toEqual(listings[1]);
    expect(listings[0]!.map((tool) => tool.name).sort()).toEqual(
      [
        "windows",
        "allow",
        "notNow",
        "look",
        "open",
        "click",
        "type",
        "key",
        "set",
        "menu",
        "scroll",
        "drag",
        "takeOver",
        "giveBack",
      ]
        .map((name) => `computer_${name}`)
        .sort(),
    );
    expect(
      mac.asked.flatMap((one) =>
        one.tool === "click" ? [one.input.session] : [],
      ),
    ).toEqual([far, far, near, near]);
    expect(mac.misfits).toEqual([]);
    expect([...ran]).toEqual(["dialing"]);
  } finally {
    await pair.stop();
  }
});

test("Home, which the overlay shows, takes over from where the overlay shows it, and the overlay hides its own until Home gives the computer back", async () => {
  const code = await codeWithComputer();
  const role = `${code}/roles/gardener.ts`;
  await writeFile(
    role,
    (await readFile(role, "utf8")).replace(
      "carries: []",
      'carries: ["computer"]',
    ),
  );
  const { mac, inApp } = playedMacApp();
  shaping.world = (world) => inApp(world);
  const pair = await linkedPairOn(
    code,
    (under) => realBuild(`${under}/builds`, SDK),
    FAKE_REPO,
    "yolo",
    "dialing",
  ).finally(unshaped);
  try {
    const daemon = pair.home;
    const home = await homeOf(daemon);
    const corner = { x: 1356, y: 960 };
    const page = (changes: number, tendy: TendyStands) =>
      rpcAnswer(daemon, "overlay.here", daemon.app, {
        changes,
        shown: true,
        letGo: NOT_ASKED,
        tendy,
      });
    const { changes } = await page(NONE_READ, NOT_TOLD);
    await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy: home,
      words: "Sort my notes.",
      id: sayOf("Sort my notes."),
      goes: "now",
      files: [],
      pointed: [],
    });
    await launched(daemon, 1);
    const token = tendyToken(daemon, 0);
    const told: string[] = [];
    // The page does each thing it is told, standing where it rests, and says so on its next call.
    const carriesOut = async (did: TendyStands): Promise<void> => {
      const { tendy } = await page(changes, did);
      if (tendy === null || tendy === undefined)
        throw new Error("The daemon did not say how to draw Home's Tendy");
      told.push(tendy.drawn);
      const done = { n: tendy.n, stands: corner };
      if (told.length < 3) return carriesOut(done);
      void page(changes, done).catch(() => {});
    };
    const following = carriesOut(NOT_TOLD);
    await mcpCalled(daemon, token, "computer_takeOver", { why: "sorting" });
    const out = [JSON.stringify(mac.rows.at(-1)), [...told]];
    await mcpCalled(daemon, token, "computer_giveBack", {});
    await following;
    expect([out, told]).toEqual([
      [
        expect.stringContaining('"stands":{"x":1356,"y":960}'),
        ["shown", "hidden"],
      ],
      ["shown", "hidden", "shown"],
    ]);
  } finally {
    await pair.stop();
  }
});
