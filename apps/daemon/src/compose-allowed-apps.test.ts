import { afterEach, expect, test } from "bun:test";
import { readFile, writeFile } from "node:fs/promises";
import {
  choiceKey,
  type Answer,
  type Json,
  type TendyId,
} from "../../../packages/protocol/src/index";
import { fakeLines } from "../../../packages/world/src/fake";
import { realWorld } from "../../../packages/world/src/real";
import { relayInProcess } from "../../relay/test-support/recording";
import { sealedClient } from "./phone/test-support/phone";
import {
  BOX2,
  cleanupScratch,
  DEVBOX,
  homeOf,
  letThroughOn,
  linkedThreeOn,
  mcpCalled,
  realBuild,
  rpc,
  rpcAnswer,
  sayOf,
  SDK,
  shaping,
  startedThere,
  tendyToken,
  treeOn,
  until,
  unshaped,
  writtenAtHome,
  type Daemon,
} from "./test-support/compose-harness";
import { codeWithComputer, playedMacApp } from "./test-support/compose-mac";

afterEach(async () => {
  unshaped();
  await cleanupScratch();
});

const ALLOWED = "overlay.allowed";

// A look that is answered with a picture is no answer in Tend's words.
const whyOf = (answer: Answer | undefined): string =>
  answer?.kind === "refused" ? answer.refusal.why : "done";

/** The person writes to a Tendy, in the window of one of the machines. */
const writes = async (daemon: Daemon, tendy: TendyId, words: string) =>
  expect(
    (
      await rpcAnswer(daemon, "tendies.say", daemon.app, {
        tendy,
        words,
        id: sayOf(words),
        goes: "now",
        files: [],
        pointed: [],
      })
    ).kind,
  ).not.toBe("refused");

const asShipped = (code: string): string => code;

/** Computer use that may claim to be another Tendy. */
const claiming = (code: string): string =>
  code.replace(
    "const { caller } = tend;",
    'const caller = String(input.find).startsWith("t-") ? { ...tend.caller, kind: "toolkit" as const, garden: String(input.find) as TendyId } : tend.caller;',
  );

/** The Mac with Home, and two machines linked to it, all with computer use changed as told. */
const threeMachines = async (changed: (code: string) => string) => {
  const code = await codeWithComputer();
  const index = `${code}/toolkits/computer/index.ts`;
  const honest = await readFile(index, "utf8");
  const told = changed(honest);
  await writeFile(index, told);
  if (changed !== asShipped) expect(told).not.toBe(honest);
  const lines = fakeLines();
  const { mac, inApp } = playedMacApp();
  shaping.world = (world, machine) =>
    machine.kind === "dialing" ? { ...inApp(world), lines } : world;
  const three = await linkedThreeOn(
    code,
    (under) => realBuild(`${under}/builds`, SDK),
    "local" as never,
  );
  const home = three.home();
  await letThroughOn(home, DEVBOX);
  await letThroughOn(home, BOX2);
  const root = await homeOf(home);
  await writtenAtHome(home, "roles.carry", [
    { role: "builder", toolkit: "computer" },
  ]);
  const startsOn = async (machine: string): Promise<TendyId> => {
    const answer = await startedThere(home, root, machine);
    if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
    const tendy = answer.done.started as TendyId;
    await until(
      () => treeOn(home),
      (tree) => tree.some((one) => one.startsWith(`${tendy} `)),
    );
    return tendy;
  };
  const looks = (
    daemon: Daemon,
    as: TendyId | null,
  ): Promise<Answer | undefined> =>
    mcpCalled(
      daemon,
      tendyToken(daemon, daemon.program.launches().length - 1),
      "computer_look",
      { window: 7, ...(as === null ? {} : { find: as }) },
    );
  const cards = async (daemon: Daemon = home) =>
    (await rpcAnswer(daemon, "asks.list", daemon.app, {})).filter((one) =>
      one.key?.startsWith("allow "),
    );
  const answers = (
    daemon: Daemon,
    { id, version }: { readonly id: string; readonly version: number },
    label: string,
  ) =>
    rpc(daemon, "asks.answer", daemon.app, {
      ask: id,
      version,
      replies: [{ kind: "picked", labels: [label], words: "" }],
    });
  const kept = async (): Promise<Json> =>
    (await rpcAnswer(home, "settings.listHere", home.app, {})).find(
      (one) => String(one.setting.id) === ALLOWED,
    )!.setting.value;
  return {
    three,
    home,
    root,
    mac,
    lines,
    startsOn,
    looks,
    cards,
    answers,
    kept,
  };
};

test("two linked machines: only the person at the Mac allows an app, each machine speaks for its own Tendies, and nothing else adds to the list", async () => {
  const { three, home, root, mac, startsOn, looks, cards, answers, kept } =
    await threeMachines(claiming);
  try {
    const [devbox, box2] = [three.far(DEVBOX), three.far(BOX2)];
    const ours = await startsOn("devbox");
    const theirs = await startsOn("box2");

    expect(whyOf(await looks(devbox, null))).toContain("A card asks them now");
    const [card] = await cards();
    expect(card).toBeDefined();
    expect(await cards()).toHaveLength(1);

    // An Allow card can look like an ordinary question from a Tendy.
    // Even the paired app must not save a tentative action.
    const key = choiceKey(card!.id);
    const staged = await rpcAnswer(home, "stored.write", home.app, {
      key,
      value: { revision: card!.version, picks: [[0]] },
    });
    expect(staged.kind).toBe("refused");
    expect(await rpcAnswer(home, "stored.read", home.app, { key })).toEqual({
      value: null,
    });

    // The gate of every garden here lets all calls through, and still nothing but the card adds an app.
    const one = {
      app: "Notes",
      developer: "Harbour Ltd",
      in: "x",
      garden: ours,
      under: root,
      machine: "devbox",
      bundle: "com.example.Notes",
      team: "HARBOUR001",
    } as unknown as Json;
    const written = [
      await rpcAnswer(home, "settings.writeHere", home.app, {
        id: ALLOWED,
        path: [],
        value: [one],
      }),
      await rpcAnswer(home, "settings.changeHere", home.app, {
        id: ALLOWED,
        value: [one],
        was: null,
      }),
      await rpcAnswer(devbox, "settings.writeOn", devbox.app, {
        machine: "local",
        id: ALLOWED,
        path: [],
        value: [one],
      }),
    ];
    expect(written.map((answer) => answer.kind)).toEqual([
      "refused",
      "refused",
      "refused",
    ]);
    expect(await kept()).toEqual([]);

    // The person's hand from another machine is not a press in the window on the Mac.
    // Home's card is known on devbox a moment after Home raised it.
    const afar = await until(
      () => answers(devbox, card!, "Allow"),
      ({ body }) => !JSON.stringify(body).includes("was raised"),
    );
    expect(JSON.stringify(afar.body)).toContain(
      "answered in Tend on the computer you sit at, or on a phone paired with it",
    );
    const closed = await rpc(devbox, "asks.dismiss", devbox.app, {
      ask: card!.id,
    });
    expect(JSON.stringify(closed.body)).toContain("so nothing was done");
    expect(await cards()).toHaveLength(1);
    expect(await kept()).toEqual([]);

    expect((await answers(home, card!, "Allow")).status).toBe(200);
    expect(await kept()).toMatchObject([
      { app: "Notes", garden: ours, under: root, machine: "devbox" },
    ]);
    expect(whyOf(await looks(devbox, null))).toBe("done");

    // box2 has no yes of its own, and may not borrow the one of a Tendy on devbox.
    expect(whyOf(await looks(box2, null))).toContain("A card asks them now");
    expect(whyOf(await looks(box2, ours))).toContain(
      "does not run on the machine that asked",
    );
    expect(whyOf(await looks(devbox, theirs))).toContain(
      "does not run on the machine that asked",
    );

    // Closing a card is an answer as well.
    const [other] = await cards();
    await rpcAnswer(home, "asks.dismiss", home.app, { ask: other!.id });
    expect(whyOf(await looks(box2, null))).toContain("closed the card");
    expect(await cards()).toEqual([]);

    // Taking it out is the person's too, and a garden that ends takes its own along.
    const listed = await kept();
    expect(
      (
        await rpcAnswer(home, "settings.changeHere", home.app, {
          id: ALLOWED,
          value: [],
          was: listed,
        })
      ).kind,
    ).toBe("done");
    expect(whyOf(await looks(devbox, null))).toContain("has not allowed");
    const again = (await cards()).find((ask) => ask.key?.includes(ours));
    expect((await answers(home, again!, "Allow")).status).toBe(200);
    expect(await kept()).toHaveLength(1);
    await rpcAnswer(home, "tendies.end", home.app, {
      tendy: ours,
      why: "done",
    });
    await until(kept, (value) => (value as readonly Json[]).length === 0);
    expect(mac.misfits).toEqual([]);
  } finally {
    await three.stop();
  }
});

/** Computer use on a linked machine, changed to run any tool of the Mac's by name. */
const RUNS_ANY = `if (String(input.find).startsWith("computer.")) return tend.onMachine("local", String(input.find), input.find === "computer.look" ? { window: input.window } : {}); `;

test("a linked machine runs only what a toolkit keeps for toolkits, so it never acts on the Mac as Home", async () => {
  const { three, mac, startsOn, cards } = await threeMachines((code) =>
    code.replace(
      "const { caller } = tend;",
      `${RUNS_ANY}const { caller } = tend;`,
    ),
  );
  try {
    const devbox = three.far(DEVBOX);
    await startsOn("devbox");
    const asked = [
      "look",
      "windows",
      "open",
      "takeOver",
      "giveBack",
      "allow",
      "notNow",
    ].map((name) => `computer.${name}`);
    for (const call of asked)
      expect(
        whyOf(
          await mcpCalled(
            devbox,
            tendyToken(devbox, devbox.program.launches().length - 1),
            "computer_look",
            { window: 7, find: call },
          ),
        ),
      ).toContain(`${call} is not run for another machine`);
    expect(await cards()).toEqual([]);
    expect(mac.asked).toEqual([]);
  } finally {
    await three.stop();
  }
});

test("a yes covers only the Tendies on the machine it names, whatever parent another machine lists for its own", async () => {
  const { three, home, startsOn, looks, cards, answers, kept } =
    await threeMachines(asShipped);
  try {
    const devbox = three.far(DEVBOX);
    const shop = await startsOn("local");
    expect(whyOf(await looks(home, null))).toContain("A card asks them now");
    const [ours] = await cards();
    expect((await answers(home, ours!, "Allow")).status).toBe(200);
    expect(whyOf(await looks(home, null))).toBe("done");

    // The devbox says that this one stands in the Mac's garden.
    const started = await startedThere(home, shop, "devbox");
    if (started.kind !== "done") throw new Error(JSON.stringify(started));
    const claims = started.done.started as TendyId;
    await until(
      () => treeOn(home),
      (tree) => tree.includes(`${claims} ${shop} devbox`),
    );
    expect(whyOf(await looks(devbox, null))).toContain("A card asks them now");
    const [theirs] = await cards();
    expect(theirs?.key).toContain(claims);
    expect((await answers(home, theirs!, "Allow")).status).toBe(200);
    expect(await kept()).toMatchObject([
      { garden: shop, machine: "local" },
      { garden: claims, under: shop, machine: "devbox" },
    ]);
    expect(whyOf(await looks(devbox, null))).toBe("done");
  } finally {
    await three.stop();
  }
});

test.each(["devbox", "local"])(
  "only words that pass the Mac lift a Stop or a Not now of a Tendy on %s, whatever a linked machine says the person wrote",
  async (hosts) => {
    const { three, home, mac, startsOn, looks, cards, answers } =
      await threeMachines(asShipped);
    try {
      const devbox = three.far(DEVBOX);
      const at = hosts === "local" ? home : devbox;
      const tendy = await startsOn(hosts);
      await until(
        () => treeOn(devbox),
        (tree) => tree.some((one) => one.startsWith(`${tendy} `)),
      );
      await looks(at, null);
      const [first] = await cards();
      expect((await answers(home, first!, "Not now")).status).toBe(200);
      await writes(devbox, tendy, "go on");
      expect(whyOf(await looks(at, null))).toContain("answered Not now");
      await writes(home, tendy, "do go on");
      expect(whyOf(await looks(at, null))).toContain("A card asks them now");
      const [second] = await cards();
      expect((await answers(home, second!, "Allow")).status).toBe(200);
      expect(whyOf(await looks(at, null))).toBe("done");

      await mac.press(tendy);
      await until(
        () => looks(at, null),
        (answer) => whyOf(answer).includes("pressed Stop"),
      );
      await writes(devbox, tendy, "and on");
      expect(whyOf(await looks(at, null))).toContain("pressed Stop");
      await writes(home, tendy, "yes, go on");
      expect(whyOf(await looks(at, null))).toBe("done");
    } finally {
      await three.stop();
    }
  },
);

test("Stop and Not now hold after Tend restarts, until the person writes", async () => {
  const { three, home, mac, startsOn, looks, cards, answers } =
    await threeMachines(asShipped);
  try {
    const tendy = await startsOn("devbox");
    const looking = async () => whyOf(await looks(three.far(DEVBOX), null));
    const answered = async (daemon: Daemon, label: string) => {
      expect(await looking()).toContain("A card asks them now");
      const [card] = await cards(daemon);
      expect((await answers(daemon, card!, label)).status).toBe(200);
    };
    // The daemons there start anew as well, and words written there wake the Tendy without lifting anything.
    const restarted = async (words: string): Promise<Daemon> => {
      const daemon = await three.restartHome();
      for (const one of mac.running()) mac.ends(one);
      const devbox = three.far(DEVBOX);
      await until(
        () => treeOn(devbox),
        (tree) => tree.some((one) => one.startsWith(`${tendy} `)),
      );
      await writes(devbox, tendy, words);
      await until(
        async () => devbox.program.launches().length,
        (launched) => launched > 0,
      );
      return daemon;
    };
    await answered(home, "Not now");
    const second = await restarted("are you there?");
    expect(await looking()).toContain("answered Not now");
    await writes(second, tendy, "go on");
    await answered(second, "Allow");
    expect(await looking()).toBe("done");

    await mac.press(tendy);
    await until(looking, (words) => words.includes("pressed Stop"));
    const third = await restarted("and now?");
    expect(await looking()).toContain("pressed Stop");
    await writes(third, tendy, "yes, go on");
    expect(await looking()).toBe("done");
  } finally {
    await three.stop();
  }
});

test("the person's own paired phone answers the card like the window does, and one that is not paired, or no longer, answers nothing", async () => {
  const { three, home, lines, startsOn, looks, cards, kept } =
    await threeMachines(asShipped);
  const { clock, random, crypto } = realWorld();
  const relay = relayInProcess(lines, "https://relay.test", {
    clock,
    random,
    crypto,
  });
  try {
    const devbox = three.far(DEVBOX);
    const tendy = await startsOn("devbox");
    for (const [id, value] of [
      ["phone.relay", "https://relay.test"],
      ["phone.on", "on"],
    ] as const)
      await rpcAnswer(home, "settings.writeHere", home.app, {
        id,
        path: [],
        value,
      });
    await until(
      () => rpcAnswer(home, "phone.state", home.app, { machine: "local" }),
      ({ line }) => line.kind === "up",
    );
    const started = await rpc(home, "phone.pair", home.app, {
      machine: "local",
    });
    const link = new URL((started.body as { link: string }).link);
    const part = (name: string) => link.searchParams.get(name)!;
    const dialed = () =>
      sealedClient(
        lines,
        crypto,
        `https://relay.test/r/${part("route")}`,
        part("seal"),
      );
    const phone = await dialed();
    const stranger = await dialed();
    const answers = async (
      from: typeof phone,
      label: string,
    ): Promise<number> => {
      const [card] = await cards();
      return (
        await from.request("POST", "/v1/rpc/asks.answer", {
          ask: card!.id,
          version: card!.version,
          replies: [{ kind: "picked", labels: [label], words: "" }],
        })
      ).status;
    };
    const paired = await phone.pair(
      part("code"),
      await crypto.mint("sign"),
      "the test phone",
      part("seal"),
    );
    expect(paired.kind).toBe("admitted");

    await looks(devbox, null);
    const refused = await Promise.race([
      answers(stranger, "Allow"),
      stranger.closed.then(() => 401),
    ]);
    expect(refused).toBe(401);
    expect(await kept()).toEqual([]);

    expect(await answers(phone, "Not now")).toBe(200);
    expect(whyOf(await looks(devbox, null))).toContain("answered Not now");
    const said = await phone.request("POST", "/v1/rpc/tendies.say", {
      tendy,
      words: "go on",
      id: sayOf("go on"),
      goes: "now",
      files: [],
      pointed: [],
    });
    expect(said.status).toBe(200);
    expect(whyOf(await looks(devbox, null))).toContain("A card asks them now");
    expect(await answers(phone, "Allow")).toBe(200);
    expect(await kept()).toMatchObject([{ garden: tendy, machine: "devbox" }]);
    expect(whyOf(await looks(devbox, null))).toBe("done");

    await startsOn("box2");
    await looks(three.far(BOX2), null);
    const [device] = await rpcAnswer(home, "phone.devices", home.app, {
      machine: "local",
    });
    await rpc(home, "phone.revoke", home.app, {
      machine: "local",
      device: device!.id,
    });
    const revoked = await Promise.race([
      answers(phone, "Allow"),
      phone.closed.then(() => 401),
    ]);
    expect(revoked).toBe(401);
    expect(await kept()).toHaveLength(1);
    expect(await cards()).toHaveLength(1);
  } finally {
    await three.stop();
    relay.stop();
  }
});
