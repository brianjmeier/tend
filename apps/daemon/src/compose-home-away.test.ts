import { afterEach, expect, test } from "bun:test";
import {
  cleanupScratch,
  FAKE_REPO,
  homeOf,
  linesOf,
  linkedPairOn,
  listedOn,
  mcpCalled,
  realBuild,
  rpc,
  rpcAnswer,
  sayOf,
  SDK,
  shaping,
  startOn,
  tendyToken,
  treeOn,
  unshaped,
  until,
  type Daemon,
} from "./test-support/compose-harness";
import { codeWithComputer, playedMacApp } from "./test-support/compose-mac";

afterEach(async () => {
  unshaped();
  await cleanupScratch();
});

test("with Home on a linked machine its Tendies ask for an app, and use it, on the Mac the person sits at, over a restart of the Mac's Tend", async () => {
  const code = await codeWithComputer();
  const { mac, inApp } = playedMacApp();
  shaping.world = (world, machine) =>
    machine.kind === "dialing" ? inApp(world) : world;
  const pair = await linkedPairOn(
    code,
    (under) => realBuild(`${under}/builds`, SDK),
    FAKE_REPO,
    "yolo",
    "devbox",
  );
  try {
    let devbox = pair.far();
    let sat: Daemon = pair.home;
    const root = await homeOf(devbox);
    await rpcAnswer(devbox, "settings.write", devbox.app, {
      tendy: root,
      id: "roles.carry",
      path: [],
      value: [{ role: "builder", toolkit: "computer" }],
    });
    const tendy = await startOn(devbox, root, "devbox", "yolo");
    await listedOn(sat, tendy);
    const calls = async (tool: string, input = {}): Promise<string> => {
      const answer = await mcpCalled(
        devbox,
        tendyToken(devbox, devbox.program.launches().length - 1),
        `computer_${tool}`,
        { window: 7, ...input },
      );
      return answer?.kind === "refused" ? answer.refusal.why : "done";
    };
    const cards = async () =>
      (await rpcAnswer(sat, "asks.list", sat.app, {})).filter((one) =>
        one.key?.startsWith("allow "),
      );
    const answers = async (label: string) => {
      const [card] = await cards();
      expect(
        (
          await rpc(sat, "asks.answer", sat.app, {
            ask: card!.id,
            version: card!.version,
            replies: [{ kind: "picked", labels: [label], words: "" }],
          })
        ).status,
      ).toBe(200);
    };
    const writes = (words: string, at: Daemon = sat) =>
      rpcAnswer(at, "tendies.say", at.app, {
        tendy,
        words,
        id: sayOf(words),
        goes: "now",
        files: [],
        pointed: [],
      });
    const heard = () =>
      devbox.program
        .deliveries()
        .map((one) => one.text)
        .join("\n");

    expect(await calls("look")).toContain("A card asks them now");
    expect(await cards()).toHaveLength(1);
    await answers("Not now");
    await until(
      async () => heard(),
      (words) => words.includes("answered Not now"),
    );
    expect(await calls("look")).toContain("answered Not now");

    await writes("go on");
    expect(await calls("look")).toContain("A card asks them now");
    sat = await pair.restartHome();
    for (const one of mac.running()) mac.ends(one);
    await until(
      () => treeOn(sat),
      (tree) => tree.some((one) => one.startsWith(`${tendy} `)),
    );
    // The machine there starts anew as well, and words written there wake the Tendy.
    const before = devbox;
    devbox = await until(
      async () => pair.far(),
      (now) => now !== before,
    );
    await listedOn(sat, tendy);
    await writes("are you there?", devbox);
    await until(
      async () => devbox.program.launches().length,
      (launched) => launched > 0,
    );
    expect(await cards()).toHaveLength(1);
    await answers("Allow");
    await until(
      async () => heard(),
      (words) => words.includes('The person allowed "Notes"'),
    );
    expect(await calls("look")).toBe("done");
    expect(await calls("click", { element: "s00000001:1" })).toBe("done");

    await mac.press(tendy);
    await until(
      () => calls("look"),
      (said) => said.includes("pressed Stop"),
    );
    await writes("yes, go on");
    expect(await calls("look")).toBe("done");
    expect(mac.misfits).toEqual([]);
  } finally {
    await pair.stop();
  }
});

test("a card for a Tendy of another machine stays on the Mac when Home moves there, and its Allow still counts", async () => {
  const code = await codeWithComputer();
  const { inApp } = playedMacApp();
  shaping.world = (world, machine) =>
    machine.kind === "dialing" ? inApp(world) : world;
  const pair = await linkedPairOn(
    code,
    (under) => realBuild(`${under}/builds`, SDK),
    FAKE_REPO,
    "yolo",
    "dialing",
  );
  try {
    const { home } = pair;
    const devbox = pair.far();
    const root = await homeOf(home);
    await rpcAnswer(home, "settings.write", home.app, {
      tendy: root,
      id: "roles.carry",
      path: [],
      value: [{ role: "builder", toolkit: "computer" }],
    });
    const tendy = await startOn(home, root, "devbox", "yolo");
    await listedOn(home, tendy);
    const looks = () =>
      mcpCalled(
        devbox,
        tendyToken(devbox, devbox.program.launches().length - 1),
        "computer_look",
        { window: 7 },
      );
    await looks();
    const cards = async () =>
      (await rpcAnswer(home, "asks.list", home.app, {})).filter((one) =>
        one.key?.startsWith("allow "),
      );
    const [card] = await cards();
    expect(
      await rpcAnswer(home, "tendies.moveHome", home.app, {
        machine: "devbox",
      }),
    ).toMatchObject({ kind: "done" });
    await until(
      () => linesOf(devbox),
      (lines) => lines.some((one) => one.id === root),
    );
    expect((await cards()).map((one) => one.id)).toEqual([card!.id]);
    expect(
      (
        await rpc(home, "asks.answer", home.app, {
          ask: card!.id,
          version: card!.version,
          replies: [{ kind: "picked", labels: ["Allow"], words: "" }],
        })
      ).status,
    ).toBe(200);
    await until(looks, (answer) => answer?.kind !== "refused");
  } finally {
    await pair.stop();
  }
});
