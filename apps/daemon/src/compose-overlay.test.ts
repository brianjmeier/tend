import { afterEach, expect, test } from "bun:test";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { NONE } from "../../../packages/programs/src/index";
import { realWorld } from "../../../packages/world/src/real";
import type { World } from "../../../packages/world/src/index";
import {
  ModelId,
  ProgramName,
  startedBy,
  type Json,
  type TendyId,
} from "../../../packages/protocol/src/index";
import { SOON_MS } from "./overlay/forgotten";
import { NEEDS_MAC } from "./overlay/index";
import { PHONE_AWAY } from "./phone/errands";
import { LOOKED, OVERLAY_AWAY, OVERLAY_OFF } from "./overlay/look";
import { SW_VERS } from "./overlay/captures";
import {
  ACCEPTANCE,
  cleanupScratch,
  FAKE_REPO,
  helperStandIn,
  homeOf,
  imported,
  launched,
  leapedUntil,
  leaping,
  mcpCalled,
  pressCard,
  settingsCard,
  linkedPairOn,
  mcpListed,
  realBuild,
  ROOT,
  rowsOf,
  rpc,
  rpcAnswer,
  said,
  sayOf,
  scratch,
  SDK,
  send,
  shaping,
  started,
  startUnder,
  startedOn,
  tendyToken,
  unshaped,
  until,
  type Daemon,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 9]);

const seen = {
  app: "Terminal",
  title: "tend — bun test",
  text: "error: expected 2, received 3",
};

const TERMINAL = {
  bundle: "com.apple.Terminal",
  team: "apple",
  developer: "Apple",
  store: false,
  replaced: false,
  name: "Terminal",
  tend: false,
  left: false,
  service: false,
};
const SIGNED = { bundle: TERMINAL.bundle, team: TERMINAL.team };
type Asks = {
  readonly action: string;
  readonly allowed?: readonly (typeof SIGNED)[];
};

const onTheMac = (asked: Asks[] = [], on: World = realWorld()): World => {
  const world = helperStandIn(on);
  const answers: { readonly [action: string]: (sees: boolean) => object } = {
    glance: (sees) =>
      sees
        ? { kind: "seen", fingerprint: "AAAA", of: [SIGNED], pid: 70, ...seen }
        : { kind: "named", app: "Terminal" },
    still: (sees) => ({ still: sees }),
    shot: (sees) =>
      sees
        ? { jpeg: Buffer.from(JPEG).toString("base64"), of: [SIGNED] }
        : { of: [], front: "Terminal" },
    app: () => TERMINAL,
    allow: () => ({
      screen: true,
      accessibility: true,
    }),
  };
  return {
    ...world,
    program: "/test/tend-daemon",
    processes: {
      ...world.processes,
      run: async (cmd, signal) => {
        if (cmd.program !== "/test/tend-computer")
          return world.processes.run(cmd, signal);
        const input = JSON.parse(new TextDecoder().decode(cmd.stdin)) as Asks;
        asked.push(input);
        return said(
          JSON.stringify(
            answers[input.action]!((input.allowed ?? []).length > 0),
          ),
        );
      },
    },
  };
};

test("the page gets what Home may see of the Mac's screen, by the daemon's own list, and a daemon with no helper refuses in words", async () => {
  const asked: Asks[] = [];
  const mac = await startedOn(
    onTheMac(asked),
    ACCEPTANCE,
    () => imported,
    NONE,
    "yolo",
  );
  const away = await started("yolo");
  try {
    await homeOf(mac);
    const glanced = await rpc(mac, "overlay.glance", mac.app, {});
    const refused = await rpc(away, "overlay.glance", away.app, {});
    expect([glanced.body, refused.body]).toEqual([
      { kind: "named", app: "Terminal", n: 1, any: false },
      { error: { kind: "invalid", why: NEEDS_MAC } },
    ]);
    expect(asked).toEqual([
      { action: "glance", allowed: [], exclude: [] } as Asks,
    ]);
  } finally {
    await mac.stop();
    await away.stop();
  }
});

const homeOnMac = async () => {
  const code = await homeHolds("overlay.look");
  const daemon = await startedOn(
    onTheMac(),
    code,
    (under) => realBuild(`${under}/builds`, SDK),
    NONE,
    "yolo",
  );
  const quits = overlayOpened(daemon);
  const home = await homeOf(daemon);
  const call = (name: string, input: Json) =>
    rpc(daemon, name as never, daemon.app, input as never);
  const say = (words: string) =>
    call("tendies.say", {
      tendy: home,
      words,
      id: sayOf(words),
      pointed: [],
      goes: "now",
      files: [],
    });
  const glance = async () =>
    (await call("overlay.glance", {})).body as {
      readonly kind: string;
      readonly n: number;
    };
  const delivered = () =>
    daemon.program
      .deliveries()
      .map((one) => one.text)
      .join("\n---\n");
  await call("settings.writeHere", {
    id: "overlay.on",
    path: [],
    value: "on",
  });

  const cards = async () =>
    (await rpcAnswer(daemon, "asks.list", daemon.app, {})).filter((one) =>
      one.key?.startsWith("allow "),
    );
  return {
    daemon,
    home,
    call,
    say,
    glance,
    delivered,
    cards,
    allowed: async (token: string) => {
      await until(
        () => looked(daemon, token, "Terminal"),
        (one) => !JSON.stringify(one).includes(OVERLAY_AWAY),
      );
      const [card] = await cards();
      await call("asks.answer", {
        ask: card!.id,
        version: card!.version,
        replies: [{ kind: "picked", labels: ["Allow"], words: "" }],
      });
      return card!;
    },
    removed: async () => {
      const listed = (
        await rpcAnswer(daemon, "settings.listHere", daemon.app, {})
      ).find((one) => String(one.setting.id) === "overlay.allowed")!;
      await call("settings.changeHere", {
        id: "overlay.allowed",
        value: [],
        was: listed.setting.value,
      });
    },
    stop: async () => {
      quits();
      await daemon.stop();
    },
  };
};

test("Home asks for an app by name, the card is computer use's own, and its Allow opens the picture and the watch, until it is removed", async () => {
  const m = await homeOnMac();
  const { daemon, glance, say, delivered } = m;
  try {
    const named = await glance();
    expect(named.kind).toBe("named");
    await say("What is this?");
    await launched(daemon, 1);
    expect(delivered()).toContain("What is this?");
    expect(delivered()).not.toContain(seen.title);

    const token = tendyToken(daemon, 0);
    const plain = await until(
      () => looked(daemon, token),
      (one) => !JSON.stringify(one).includes(OVERLAY_AWAY),
    );
    expect(JSON.stringify(plain)).toContain("Terminal");
    expect(plain.content).toHaveLength(1);
    expect(await m.cards()).toEqual([]);

    expect(JSON.stringify(await m.allowed(token))).toContain(
      "while watching is on",
    );
    expect((await looked(daemon, token)).content).toHaveLength(2);
    const sight = await glance();
    expect(sight).toMatchObject({ kind: "seen", ...seen });
    await m.call("overlay.tell", { id: sayOf("And now?"), sight: sight.n });
    await until(
      async () => delivered(),
      (all) => all.includes(seen.title) && all.includes("→ Allow"),
    );
    expect(delivered()).not.toContain("The person allowed");

    const waits = await glance();
    await m.removed();
    const told = await m.call("overlay.tell", {
      id: "say-late",
      sight: waits.n,
    });
    expect(told.body).toMatchObject({ kind: "refused" });
    await say("Still there?");
    await until(
      async () => delivered(),
      (all) => all.includes("Still there?"),
    );
    expect(delivered().split("Still there?")[1]).not.toContain(seen.title);
    expect((await looked(daemon, token)).content).toHaveLength(1);
  } finally {
    await m.stop();
  }
});

test("a Stop on Home closes its own look as well, with no picture and no card, until they write to it again", async () => {
  const m = await homeOnMac();
  try {
    await m.say("Water the ferns.");
    await launched(m.daemon, 1);
    const token = tendyToken(m.daemon, 0);
    const kept = `${m.daemon.under}/toolkits/computer`;
    await mkdir(kept, { recursive: true });
    await writeFile(
      `${kept}/stops.json`,
      JSON.stringify({ [m.home]: new Date().toISOString() }),
    );
    for (const app of [undefined, "Terminal"]) {
      const answer = await until(
        () => looked(m.daemon, token, app),
        (one) => !JSON.stringify(one).includes(OVERLAY_AWAY),
      );
      expect(JSON.stringify(answer)).toContain("pressed Stop");
    }
    expect(await m.cards()).toEqual([]);
    await m.say("Water the ferns.");
    expect(JSON.stringify(await looked(m.daemon, token, "Terminal"))).toContain(
      "pressed Stop",
    );
    expect(await m.cards()).toEqual([]);
    await m.say("Go on.");
    await looked(m.daemon, token, "Terminal");
    expect(await m.cards()).toHaveLength(1);
  } finally {
    await m.stop();
  }
});

test("a message counts as writing to Home, so a card may ask again after Not now", async () => {
  const m = await homeOnMac();
  try {
    await m.say("Water the ferns.");
    await launched(m.daemon, 1);
    const token = tendyToken(m.daemon, 0);
    await until(
      () => looked(m.daemon, token, "Terminal"),
      (one) => !JSON.stringify(one).includes(OVERLAY_AWAY),
    );
    const [card] = await m.cards();
    await m.call("asks.answer", {
      ask: card!.id,
      version: card!.version,
      replies: [{ kind: "picked", labels: ["Not now"], words: "" }],
    });
    await looked(m.daemon, token, "Terminal");
    expect(await m.cards()).toEqual([]);
    await m.say("Water the ferns.");
    await looked(m.daemon, token, "Terminal");
    expect(await m.cards()).toEqual([]);
    await m.say("Have a look at it now.");
    await looked(m.daemon, token, "Terminal");
    expect(await m.cards()).toHaveLength(1);
  } finally {
    await m.stop();
  }
});

test("what waits of the screen for a busy Home is gone once the person takes the app back, and their words still go", async () => {
  const m = await homeOnMac();
  try {
    m.daemon.program.play([{ kind: "pause" }]);
    await m.say("Water the ferns.");
    await launched(m.daemon, 1);
    await m.allowed(tendyToken(m.daemon, 0));
    await until(
      () =>
        rpcAnswer(m.daemon, "tendies.state", m.daemon.app, { tendy: m.home }),
      (state) => state.kind === "working",
    );
    const { n } = await m.glance();
    expect(
      (await m.call("overlay.tell", { id: "say-one", sight: n })).body,
    ).toMatchObject({ kind: "queued" });
    await m.say("What is this?");
    await m.removed();
    m.daemon.program.carryOn();
    await until(
      async () => m.delivered(),
      (all) => all.includes("What is this?"),
    );
    expect(m.delivered()).not.toContain(seen.title);
  } finally {
    await m.stop();
  }
});

test("each app the person takes back is forgotten, not only the first", async () => {
  const m = await homeOnMac();
  try {
    m.daemon.program.play([{ kind: "pause" }]);
    await m.say("Water the ferns.");
    await launched(m.daemon, 1);
    const kept = () =>
      readFile(`${m.daemon.under}/conversations/${m.home}/held.json`, "utf8");
    for (const id of ["say-one", "say-two"]) {
      await m.say("Have a look.");
      await m.allowed(tendyToken(m.daemon, 0));
      const { n } = await until(m.glance, (one) => one.kind === "seen");
      await m.call("overlay.tell", { id, sight: n });
      expect(await kept()).toContain(seen.title);
      await m.removed();
      expect(await kept()).not.toContain(seen.title);
    }
  } finally {
    await m.stop();
  }
});

const homeOnDevbox = async (over = (world: World): World => world) => {
  const code = await homeHolds("overlay.look");
  shaping.world = (world, machine) =>
    machine.kind === "dialing" ? over(onTheMac([], world)) : world;
  const pair = await linkedPairOn(
    code,
    (under) => realBuild(`${under}/builds`, SDK),
    FAKE_REPO,
    "yolo",
    "devbox",
  ).finally(unshaped);
  let mac = pair.home;
  const quits = overlayOpened(mac);
  const home = await homeOf(mac);
  const leapt = <T>(look: () => Promise<T>, holds: (seen: T) => boolean) =>
    leapedUntil(pair.clock, look, holds);
  const call = async (name: string, input: Json) =>
    (
      await leaping(
        pair.clock,
        rpc(mac, name as never, mac.app, input as never),
      )
    ).body as { readonly kind: string; readonly n: number };
  const say = async (words: string) =>
    call("tendies.say", {
      tendy: home,
      words,
      id: sayOf(words),
      pointed: [],
      goes: "now",
      files: [],
    });
  const tell = async () =>
    call("overlay.tell", {
      id: sayOf("screen"),
      sight: (await call("overlay.glance", {})).n,
    });
  const linked = (up: boolean) =>
    leapt(
      () => rpcAnswer(mac, "machines.links", mac.app, {}),
      (seen) => seen.every((one) => (one.link.kind === "connected") === up),
    );
  await call("settings.writeHere", {
    id: "overlay.on",
    path: [],
    value: "on",
  });
  pair.far().program.play([{ kind: "pause" }]);
  await say("Water the ferns.");
  await launched(pair.far(), 1);
  const token = tendyToken(pair.far(), 0);
  await leapt(
    () => looked(pair.far(), token, "Terminal"),
    (one) => !JSON.stringify(one).includes(OVERLAY_AWAY),
  );
  const [card] = await leapt(
    () => rpcAnswer(mac, "asks.list", mac.app, {}),
    (asks) => asks.length > 0,
  );
  await call("asks.answer", {
    ask: card!.id,
    version: card!.version,
    replies: [{ kind: "picked", labels: ["Allow"], words: "" }],
  });
  return {
    pair,
    home,
    leapt,
    call,
    say,
    tell,
    card: card!,
    looks: () => looked(pair.far(), token, "Terminal"),
    held: () =>
      readFile(
        `${pair.far().under}/conversations/${home}/held.json`,
        "utf8",
      ).catch(() => ""),
    removes: (): Promise<{ readonly kind: string; readonly done?: Json }> =>
      call("settings.writeHere", {
        id: "overlay.allowed",
        path: [],
        value: [],
      }),
    cut: async () => {
      await pair.cut();
      await linked(false);
    },
    mend: async () => {
      pair.mend();
      await linked(true);
    },
    restart: async () => {
      shaping.world = (world) => onTheMac([], world);
      mac = await pair.restartHome().finally(unshaped);
    },
    stop: async () => {
      quits();
      await pair.stop();
    },
  };
};

test("Home on another machine asks for an app by name, the card opens on the Mac, and its Allow opens the picture there", async () => {
  const m = await homeOnDevbox();
  try {
    expect(m.card.wants).toMatchObject({
      questions: [
        { question: expect.stringContaining("Home's Tendy on devbox") },
      ],
    });
    expect((await m.looks()).content).toHaveLength(2);
  } finally {
    await m.stop();
  }
});

test("an app taken back while Home's machine cannot be asked is taken back all the same: the answer says what is not done yet, the person's words go on without the screen, and it is done as soon as it can be", async () => {
  for (const isCut of [true, false]) {
    const m = await homeOnDevbox();
    try {
      await m.say("What is this?");
      await m.tell();
      await m.leapt(m.held, (all) => all.includes(seen.title));
      if (isCut) await m.cut();
      else m.pair.older(true);

      expect(await m.removes()).toEqual({
        kind: "done",
        done: {
          written: "overlay.allowed",
          left: expect.stringContaining(
            isCut ? "the link to devbox is down" : "devbox runs an older Tend",
          ),
        },
      });
      expect(await m.held()).toContain(seen.title);
      expect(await m.say("Still there?")).toMatchObject(
        isCut ? { waits: { machine: "devbox" } } : { kind: "queued" },
      );

      if (isCut) await m.mend();
      else m.pair.older(false);
      const all = await m.leapt(
        m.held,
        (now) => now.includes("Still there?") && !now.includes(seen.title),
      );
      expect(all).toContain("What is this?");
      expect(await m.removes()).toEqual({
        kind: "done",
        done: { written: "overlay.allowed" },
      });
    } finally {
      await m.stop();
    }
  }
});

test("a Tendy's proposal the person saves waits no longer than their words do when that hangs, and says what is left with their answer", async () => {
  const m = await homeOnDevbox();
  try {
    const { home: mac, clock } = m.pair;
    const shop = startedBy(
      (await m.call("tendies.start", {
        name: "Shop",
        role: "gardener",
        parent: m.home,
        brief: "Mind the shop.",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      })) as never,
    )!;
    await launched(mac, 1);
    await m.call("settings.write", {
      tendy: shop,
      id: "gate.safety",
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    const proposed = await leaping(
      clock,
      mcpCalled(mac, tendyToken(mac, 0), "settings_change", {
        garden: shop,
        changes: [
          { id: "overlay.on", value: "off", was: "on" },
          { id: "overlay.excluded", value: "Vault", was: null },
        ],
      }),
    );
    expect(proposed).toMatchObject({ kind: "done" });
    const [save] = (await settingsCard(mac, shop)).presses;
    m.pair.stall();
    const pressedAt = clock.now();
    const saving = pressCard(mac, shop, save!);
    expect(clock.now() - pressedAt).toBeLessThan(SOON_MS);
    expect(await leaping(clock, saving)).toMatchObject({ kind: "done" });
    const told = await m.leapt(
      async () =>
        mac.program
          .deliveries()
          .map((one) => one.text)
          .join("\n"),
      (all) => all.includes("tend answer"),
    );
    expect(told).toContain("it did not answer in time");
  } finally {
    await m.stop();
  }
});

test("Tend that starts again after it could not say so goes on, and Home's machine, which starts with it, gives Home the words that waited without the screen", async () => {
  const m = await homeOnDevbox();
  try {
    await m.say("What is this?");
    await m.tell();
    await m.leapt(m.held, (all) => all.includes(seen.title));
    await m.cut();
    await m.removes();
    await m.restart();
    m.pair.mend();
    const heard = await m.leapt(
      async () =>
        m.pair
          .far()
          .program.deliveries()
          .map((one) => one.text)
          .join("\n"),
      (all) => all.includes("What is this?"),
    );
    expect(heard).not.toContain(seen.title);
    await m.leapt(m.removes, (answer) => answer.kind === "done");
  } finally {
    await m.stop();
  }
});

test("what the watch loop sends reaches Home as the screen's own row, never the person's words, and the program reads it as the screen's", async () => {
  const daemon = await started("yolo");
  try {
    const home = await homeOf(daemon);
    daemon.program.play([{ kind: "say", text: "That test expected 2." }]);
    const sent = await rpc(daemon, "overlay.screen", daemon.app, {
      ...seen,
      id: "say-screen-1",
      files: [],
    });
    const rows = await until(
      () => rowsOf(daemon, home),
      (all) => all.some((row) => row.kind === "agent"),
    );
    const delivered = daemon.program.deliveries().at(-1)?.text ?? "";
    expect([
      sent.body,
      rows.filter((row) => row.kind === "screen" || row.kind === "person"),
    ]).toEqual([
      { kind: "done", done: { said: home } },
      [{ kind: "screen", ...seen, files: [] }],
    ]);
    expect([
      delivered.startsWith("What the screen showed at "),
      delivered.includes("nobody spoke"),
      delivered.includes("end your turn with no words"),
      delivered.includes(
        `App: Terminal\nWindow: ${seen.title}\n\n${seen.text}`,
      ),
    ]).toEqual([true, true, true, true]);
  } finally {
    await daemon.stop();
  }
});

test("Home on another machine asks the phone paired with this one for one thing and hears what the person pressed; no garden inside it holds the call, and with no phone open or an errand no phone takes it is told so in words", async () => {
  const pair = await linkedPairOn(
    ACCEPTANCE,
    (under) => realBuild(`${under}/builds`, SDK),
    FAKE_REPO,
    "yolo",
    "devbox",
  );
  try {
    const home = await homeOf(pair.home);
    const inner = await startUnder(pair.home, "gardener", home);
    const spoken = await rpc(pair.home, "tendies.say", pair.home.app, {
      id: sayOf("Time my tea"),
      words: "Time my tea",
      tendy: home,
      goes: "now",
      files: [],
      pointed: [],
    });
    const told = await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: inner,
      words: "hello",
      id: sayOf("hello"),
      goes: "now",
      files: [],
      pointed: [],
    });
    expect([spoken.body, told.body]).toEqual([
      expect.objectContaining({ kind: "done" }),
      expect.objectContaining({ kind: "done" }),
    ]);
    await launched(pair.far(), 1);
    await launched(pair.home, 1);
    const homes = tendyToken(pair.far(), 0);
    const holds = async (daemon: Daemon, token: string): Promise<boolean> =>
      (await mcpListed(daemon, token)).some((tool) => tool.name === "phone_do");
    expect([
      await holds(pair.far(), homes),
      await holds(pair.home, tendyToken(pair.home, 0)),
    ]).toEqual([true, false]);

    const ask = async (errand: Json): Promise<string> => {
      const { result } = (
        await send(pair.far(), "POST", "/v1/mcp", homes, {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "phone_do", arguments: { errand } },
        })
      ).body as { result: Pictured };
      return JSON.stringify(result.content);
    };
    const timer = { kind: "timer", seconds: 600, label: "Tea" };
    const away = await ask(timer);
    const unsafe = await ask({ kind: "link", url: "intent://scan" });

    const polled = rpc(pair.home, "phone.errands", pair.home.app, {
      seen: [],
      shown: true,
    });
    const asked = until(
      () => ask(timer),
      (said) => !said.includes(PHONE_AWAY),
    );
    const { errands } = (await polled).body as {
      readonly errands: readonly {
        readonly id: string;
        readonly errand: Json;
      }[];
    };
    const ended = await rpc(pair.home, "phone.errandEnded", pair.home.app, {
      id: errands[0]!.id,
      outcome: { kind: "done" },
    });
    expect([
      away.includes(PHONE_AWAY),
      unsafe.includes(PHONE_AWAY),
      unsafe.includes("the errand given is not one it takes"),
      errands.map((one) => one.errand),
      ended.body,
      (await asked).includes("timer"),
    ]).toEqual([
      true,
      false,
      true,
      [timer],
      { kind: "done", done: { errand: errands[0]!.id } },
      true,
    ]);
  } finally {
    await pair.stop();
  }
});

test("Home alone goes on Haiku through Claude Code: a garden inside it keeps its own model, and turned off Home has back the pin it had, or none", async () => {
  const daemon = await started("yolo");
  try {
    const home = await homeOf(daemon);
    const inner = await startUnder(daemon, "gardener", home);
    await launched(daemon, 1);
    const put = (on: boolean) =>
      rpc(daemon, "tendies.putHomeOnHaiku", daemon.app, { on });
    const pinnedOn = async (tendy: TendyId) =>
      (await rpcAnswer(daemon, "tendies.hosting", daemon.app, { tendy }))
        .pinned;
    const seenNow = async () => [
      await rpcAnswer(daemon, "tendies.homeOnHaiku", daemon.app, {}),
      await pinnedOn(home),
      await pinnedOn(inner),
    ];
    const on = (model: string) => ({
      kind: "route" as const,
      route: {
        program: ProgramName.spelled("stand-in"),
        credential: { kind: "own" as const },
        model: ModelId.spelled(model),
        effort: null,
      },
    });
    const off = { on: false, why: null };
    const haiku = { on: true, why: null };

    const unheard = await rpcAnswer(
      daemon,
      "tendies.homeOnHaiku",
      daemon.app,
      {},
    );
    const refused = await put(true);
    daemon.program.offer({
      kind: "listed",
      models: ["opus", "haiku"].map((id) => ({
        id: ModelId.spelled(id),
        name: id === "haiku" ? "Claude Haiku 4.5" : "Claude Opus 4.6",
        efforts: [],
        defaultEffort: null,
        preferred: false,
        route: null,
        price: null,
        context: null,
        output: null,
        reasoning: null,
        images: null,
      })),
    });
    await rpc(daemon, "models.askAgain", daemon.app, {
      of: { kind: "garden", garden: home, machine: "local" },
      program: "stand-in",
    });
    expect([unheard.on, (refused.body as { kind: string }).kind]).toEqual([
      false,
      "refused",
    ]);
    expect(unheard.why).toContain("offers no Haiku model");

    const chosen = (model: string) => ({
      kind: "choice" as const,
      model: ModelId.spelled(model),
      effort: null,
      lock: {
        machine: "local",
        instance: null,
        account: {
          program: ProgramName.spelled("stand-in"),
          credential: { kind: "own" as const },
        },
      },
    });
    const states = [await seenNow()];
    await put(true);
    states.push(await seenNow());
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy: home,
      words: "hello",
      id: sayOf("hello"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await launched(daemon, 2);
    await put(false);
    await until(
      () => pinnedOn(home),
      (p) =>
        p === null ||
        (p.kind === "choice" && "model" in p && p.model === "claude-opus-4-6"),
    );
    states.push(await seenNow());
    await rpc(daemon, "tendies.pin", daemon.app, {
      tendy: home,
      on: on("opus"),
    });
    await put(true);
    states.push(await seenNow());
    await put(false);
    await until(
      () => pinnedOn(home),
      (p) =>
        p === null ||
        (p.kind === "choice" && "model" in p && p.model === "claude-opus-4-6"),
    );
    states.push(await seenNow());
    expect(states).toEqual([
      [off, null, null],
      [haiku, { ...chosen("claude-haiku-4-5"), lock: null }, null],
      [off, null, null],
      [haiku, chosen("claude-haiku-4-5"), null],
      [off, chosen("claude-opus-4-6"), null],
    ]);
    const [inners, homes] = daemon.program.launches();
    expect([inners!.route.model, homes!.route.model]).toEqual([
      null,
      ModelId.spelled("haiku"),
    ]);
  } finally {
    await daemon.stop();
  }
});

const homeHolds = async (call: string): Promise<string> => {
  const code = await scratch();
  await cp(ACCEPTANCE, code, { recursive: true });
  await cp(`${ROOT}/toolkits/computer`, `${code}/toolkits/computer`, {
    recursive: true,
  });
  const role = `${code}/roles/gardener.ts`;
  const gardener = await readFile(role, "utf8");
  await writeFile(
    role,
    gardener.replace(`"pantry.take"`, `"pantry.take", "${call}"`),
  );
  return code;
};

type Pictured = {
  readonly content: readonly {
    readonly type: string;
    readonly text?: string;
    readonly mimeType?: string;
    readonly data?: string;
  }[];
};

const looked = async (
  daemon: Daemon,
  token: string,
  app: string | null = null,
): Promise<Pictured> => {
  const response = await send(daemon, "POST", "/v1/mcp", token, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: {
      name: "overlay_look",
      arguments: { app },
    },
  });
  return (response.body as { result: Pictured }).result;
};

const overlayOpened = (daemon: Daemon, shown = true): (() => void) => {
  const quits = new AbortController();
  const staying = async (changes: number): Promise<void> => {
    const answer = await fetch("http://tend/v1/rpc/overlay.here", {
      unix: daemon.socket,
      method: "POST",
      headers: { authorization: `Bearer ${daemon.app}` },
      body: JSON.stringify({ changes, shown }),
      signal: quits.signal,
    });
    return staying(((await answer.json()) as { changes: number }).changes);
  };
  void staying(0).catch(() => {});
  return () => quits.abort();
};

test("Home's Tendy on another machine looks at the Mac's screen by the lists kept on the Mac; no garden inside it holds the call, and with the overlay off, Tend closed or hidden, the permission missing or the Mac gone it is told so in words", async () => {
  const code = await homeHolds("overlay.look");
  const ran: [string, Json][] = [];
  let screen = true;
  shaping.world = (world, machine) => ({
    ...world,
    program: "/test/tend-daemon",
    processes: {
      ...world.processes,
      run: async (cmd, signal) => {
        if (cmd.program !== "/test/tend-computer")
          return world.processes.run(cmd, signal);
        const input = JSON.parse(new TextDecoder().decode(cmd.stdin));
        ran.push([machine.kind, input]);
        return input.action === "shot"
          ? said(
              JSON.stringify({
                jpeg: Buffer.from(JPEG).toString("base64"),
                of: [],
              }),
            )
          : said(
              JSON.stringify({
                screen,
                accessibility: true,
              }),
            );
      },
    },
  });
  const pair = await linkedPairOn(
    code,
    (under) => realBuild(`${under}/builds`, SDK),
    FAKE_REPO,
    "yolo",
    "devbox",
  ).finally(unshaped);
  try {
    const write = (id: string, value: string) =>
      rpc(pair.home, "settings.writeHere", pair.home.app, {
        id,
        path: [],
        value,
      });
    const home = await homeOf(pair.home);
    const inner = await startUnder(pair.home, "gardener", home);
    const spoken = await rpc(pair.home, "tendies.say", pair.home.app, {
      words: "What do you see?",
      id: sayOf("What do you see?"),
      pointed: [],
      tendy: home,
      goes: "now",
      files: [],
    });
    const told = await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: inner,
      words: "hello",
      id: sayOf("hello"),
      goes: "now",
      files: [],
      pointed: [],
    });
    expect([spoken.body, told.body]).toEqual([
      expect.objectContaining({ kind: "done" }),
      expect.objectContaining({ kind: "done" }),
    ]);
    await launched(pair.far(), 1);
    await launched(pair.home, 1);
    const homes = tendyToken(pair.far(), 0);
    const inners = tendyToken(pair.home, 0);
    const holds = async (daemon: Daemon, token: string): Promise<boolean> =>
      (await mcpListed(daemon, token)).some(
        (tool) => tool.name === "overlay_look",
      );
    expect([
      await holds(pair.far(), homes),
      await holds(pair.home, inners),
      JSON.stringify(await looked(pair.home, inners)),
      ran,
    ]).toEqual([true, false, expect.not.stringContaining("image/jpeg"), []]);

    const words = async (): Promise<string | undefined> =>
      (await looked(pair.far(), homes)).content[0]?.text;
    const off = await words();
    expect([off, ran.splice(0)]).toEqual([
      expect.stringContaining(OVERLAY_OFF),
      [["dialing", { action: "allow", senses: [] }]],
    ]);

    await write("overlay.on", "on");
    await write("overlay.excluded", "com.example.bank");
    expect([await words(), ran.splice(0)]).toEqual([
      expect.stringContaining(OVERLAY_AWAY),
      [["dialing", { action: "allow", senses: [] }]],
    ]);

    const closed = overlayOpened(pair.home);
    const picture = await until(
      () => looked(pair.far(), homes),
      (seen) => seen.content.length === 2,
    );
    expect([picture.content, ran.splice(0).slice(-2)]).toEqual([
      [
        { type: "text", text: LOOKED },
        {
          type: "image",
          mimeType: "image/jpeg",
          data: Buffer.from(JPEG).toString("base64"),
        },
      ],
      [
        ["dialing", { action: "allow", senses: [] }],
        [
          "dialing",
          { action: "shot", allowed: [], exclude: ["com.example.bank"] },
        ],
      ],
    ]);

    const hidden = overlayOpened(pair.home, false);
    await until(words, (said) => said?.includes(OVERLAY_AWAY) ?? false);
    const back = overlayOpened(pair.home);
    await until(words, (said) => said === LOOKED);

    for (const page of [closed, hidden, back]) page();
    await until(words, (said) => said?.includes(OVERLAY_AWAY) ?? false);
    overlayOpened(pair.home);
    ran.splice(0);
    screen = false;
    await until(words, (said) => said?.includes("Screen Recording") ?? false);
    expect(
      ran.some(([, input]) => (input as { action: string }).action === "shot"),
    ).toBe(false);

    await pair.cut();
    await leapedUntil(
      pair.clock,
      () => rpcAnswer(pair.far(), "machines.links", pair.far().app, {}),
      (seen) => seen.every((one) => one.link.kind !== "connected"),
    );
    expect(await leaping(pair.clock, words())).toContain(
      "the link to the machine you sit at is down",
    );
  } finally {
    await pair.stop();
  }
});

const onMacOS = (version: string | null): World => {
  const real = helperStandIn(realWorld());
  return {
    ...real,
    processes: {
      ...real.processes,
      run: async (cmd, signal) =>
        cmd.program !== SW_VERS
          ? real.processes.run(cmd, signal)
          : version === null
            ? { ...said(""), exit: { kind: "code", code: 1 } }
            : said(`${version}\n`),
    },
  };
};

const capturesSetting = async (daemon: Daemon) =>
  (
    (await rpc(daemon, "settings.listHere", daemon.app, {})).body as {
      readonly setting: { readonly id: string; readonly value: Json };
    }[]
  ).find((one) => one.setting.id === "overlay.outOfCaptures")?.setting.value ??
  null;

test("on macOS 27 the setting that keeps Home's Tendy out of recordings and shares is listed and on, takes only on or off, is never a garden's, and wakes the overlay's page at once, counted apart from a change of another setting of the overlay", async () => {
  const daemon = await startedOn(
    onMacOS("27.2.1"),
    ACCEPTANCE,
    () => imported,
    NONE,
    "yolo",
  );
  try {
    const home = await homeOf(daemon);
    const before = await capturesSetting(daemon);
    const first = await rpcAnswer(daemon, "overlay.here", daemon.app, {
      changes: 0,
      shown: true,
      captures: 0,
    });
    const waits = rpcAnswer(daemon, "overlay.here", daemon.app, {
      changes: first.changes,
      shown: true,
      captures: first.captures ?? null,
    });
    const written = [
      await rpc(daemon, "settings.writeHere", daemon.app, {
        id: "overlay.outOfCaptures",
        path: [],
        value: "no",
      }),
      await rpc(daemon, "settings.write", daemon.app, {
        tendy: home,
        id: "overlay.outOfCaptures",
        path: [],
        value: false,
      }),
      await rpc(daemon, "settings.writeHere", daemon.app, {
        id: "overlay.outOfCaptures",
        path: [],
        value: false,
      }),
    ];
    const heard = await waits;
    const another = rpcAnswer(daemon, "overlay.here", daemon.app, {
      changes: heard.changes,
      shown: true,
      captures: heard.captures ?? null,
    });
    await rpc(daemon, "settings.writeHere", daemon.app, {
      id: "overlay.excluded",
      path: [],
      value: "Notes",
    });
    const other = await another;
    expect([
      before,
      written.map((one) => (one.body as { kind: string }).kind),
      [heard.changes > first.changes, heard.captures! > first.captures!],
      [other.changes > heard.changes, other.captures === heard.captures],
      await capturesSetting(daemon),
    ]).toEqual([
      true,
      ["refused", "refused", "done"],
      [true, true],
      [true, true],
      false,
    ]);
  } finally {
    await daemon.stop();
  }
});

test("on older macOS, off a Mac or when the version cannot be read, the setting is not there: not listed, and a write or a Tendy's proposal of it is refused as unknown, with no card", async () => {
  for (const version of ["26.7.3", "15.8.3", null]) {
    const daemon = await startedOn(
      onMacOS(version),
      ACCEPTANCE,
      () => imported,
      NONE,
      "yolo",
    );
    try {
      const home = await homeOf(daemon);
      const written = await rpc(daemon, "settings.writeHere", daemon.app, {
        id: "overlay.outOfCaptures",
        path: [],
        value: false,
      });
      await rpcAnswer(daemon, "tendies.say", daemon.app, {
        tendy: home,
        words: "Keep out of my recordings.",
        id: sayOf("Keep out of my recordings."),
        goes: "now",
        files: [],
        pointed: [],
      });
      await launched(daemon, 1);
      const proposed = await mcpCalled(
        daemon,
        tendyToken(daemon, 0),
        "settings_change",
        {
          garden: home,
          changes: [{ id: "overlay.outOfCaptures", value: false, was: true }],
        },
      );
      const cards = await rpcAnswer(daemon, "asks.list", daemon.app, {});
      const unknown = "nothing declares the setting overlay.outOfCaptures";
      expect([
        version,
        await capturesSetting(daemon),
        JSON.stringify(written.body),
        JSON.stringify(proposed),
        cards,
      ]).toEqual([
        version,
        null,
        expect.stringContaining(unknown),
        expect.stringContaining(unknown),
        [],
      ]);
    } finally {
      await daemon.stop();
    }
  }
});
