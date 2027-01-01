import { chooseOption, optionsIn } from "../../test-support/select";
import { connectedProgram, providerReply } from "../../test-support/providers";
import "../../test-support/dom";
import { TURNS_AT_ONCE } from "../../test-support/garden-app-harness";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import {
  answered,
  failed,
  fakeClient,
  wireLines,
  type Script,
} from "../../../../packages/client/src/fake";
import type { Client } from "../../../../packages/client/src/index";
import {
  keepPairing,
  memoryKeep,
  type MemoryKeep,
} from "../../../../packages/client/src/pairing";
import {
  sceneDaemon,
  type SceneDaemon,
} from "../../../../packages/client/test-support/relay-scene";
import {
  CallId,
  TendyId,
  withQuestions,
} from "../../../../packages/protocol/src/index";
import { phoneWordsFor } from "../../../../packages/view/src/phone-line";
import {
  openTicket,
  pushKey,
  sealTicket,
} from "../../../../packages/protocol/src/notifications";
import { rungOf } from "../../../../packages/client/src/relay";
import { WIRE_MARK } from "../../../../packages/protocol/src/wire";
import {
  BACKYARD,
  FIXTURE_NOW,
  fixture,
  fixtureBodies,
  leftBehindFixture,
  snoozedFixture,
} from "../../../../packages/view/src/fake";
import type { Data } from "../../../../packages/view/src/index";
import { paletteHistoryOf } from "../../../../packages/view/src/palette-history";
import {
  FAKE_START,
  fakeWorld,
  manualClock,
  seqIds,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import { NO_ALERTS, QUIET_NOTIFIER, type Alerts } from "../asks/alerts";
import { revealInBrowser } from "../files/downloads";
import {
  ARRIVED_ELSEWHERE,
  ARRIVED_GONE,
  GardenApp,
  HOME_OPENING,
} from "../garden-app";
import { relayReach, WINDOW_REACH, type GardenReach } from "../kit/offered";
import { NOWHERE } from "../shell/tabs";
import { fakeStored } from "../stored/fake";
import { RESTING_APPEARANCE } from "../../test-support/appearance";
import { memorySends, pickingNothing } from "../../test-support/files";
import { uploadsKeeper, type UploadsKeeper } from "../../test-support/uploads";
import { safetyGate } from "../../test-support/safety-gate";
import { answersBodies } from "../../test-support/pages";
import { heldScreens } from "../../test-support/screens";
import { fakeScroll } from "../../test-support/scroll";
import { memoryNotes } from "../../test-support/starts";
import { keptInMemory, pairingOn } from "../../test-support/kept";
import { fakeVisibility } from "../../test-support/visibility";
import type { Shell } from "../shell-bridge";
import { KEEPS_AFTER_MS, memoryLast, type LastSeen } from "./last-seen";
import { NO_CAMERA } from "./camera";
import { PhoneApp, type Links } from "./phone-app";
import {
  openedOf,
  shellSurface,
  TICKET_LETTERS,
  type Piece,
  type Surface,
  type SurfaceAsk,
  type SurfaceRead,
} from "./surface";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");
const SHARE_ID = "0b0e7c9a-5d1f-4c55-9b38-2f6a1e0d7c11";

const SCRIPT: Script = {
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "boards.page": answersBodies(fixtureBodies()),
  "tendy.options": () => providerReply({ entries: [connectedProgram] }),
  "palette.history": () => answered(paletteHistoryOf([])),
  "phone.unpair": () => answered({ kind: "done", done: { unpaired: "d-1" } }),
  "phone.push": () => answered({ kind: "done", done: { push: "kept" } }),
  "shares.receive": () =>
    answered({
      kind: "done",
      done: { shared: "0b0e7c9a-5d1f-4c55-9b38-2f6a1e0d7c11" },
    }),
};

const RESTING: SurfaceRead = {
  platform: "android",
  push: { kind: "off" },
  pin: null,
  bubble: false,
  open: null,
  share: null,
  update: true,
};

type FakeSurface = Surface & {
  readonly pieces: Piece[];
  readonly asks: SurfaceAsk[];
  readonly awake: SurfaceAsk[];
  stop(): void;
  pause(): void;
  open(link: string): void;
  change(read: Partial<SurfaceRead>): void;
  reads(): number;
};

const fakeSurface = (first: Partial<SurfaceRead>): FakeSurface => {
  let held: SurfaceRead = { ...RESTING, ...first };
  let read = 0;
  const asks: SurfaceAsk[] = [];
  const awake: SurfaceAsk[] = [];
  const controls = new Set<Parameters<Surface["onSending"]>[0]>();
  const pieces: Piece[] = [];
  return {
    pieces,
    awake,
    stop: () => controls.forEach((one) => one.stop()),
    pause: () => controls.forEach((one) => one.pause()),
    onSending: (one) => {
      controls.add(one);
      return () => controls.delete(one);
    },
    piece: async (request) => {
      pieces.push(request);
      return request.length === 3 ? "AAEC" : btoa("a".repeat(request.length));
    },
    nearby: async () => ({ kind: "searching", computers: [] }),
    asks,
    reads: () => read,
    open: (link) => {
      held = { ...held, open: link };
    },
    change: (changed) => {
      held = { ...held, ...changed };
    },
    read: async () => {
      read += 1;
      const now = held;
      held = { ...held, open: null };
      return now;
    },
    ask: async (ask) => {
      if (ask.kind === "sending" || ask.kind === "sent") {
        awake.push(ask);
        return { kind: "done" };
      }
      asks.push(ask);
      if (ask.kind === "ack")
        held = {
          ...held,
          share: held.share?.id === ask.id ? null : held.share,
        };
      if (ask.kind === "pin")
        held = { ...held, pin: { id: ask.id, name: ask.name } };
      if (ask.kind === "bubble") held = { ...held, bubble: ask.on };
      if (ask.kind === "push")
        held = {
          ...held,
          push: ask.on
            ? { kind: "fcm", token: "fcm-token-1" }
            : { kind: "off" },
        };
      if (ask.kind === "clear") held = RESTING;
      return { kind: "done" };
    },
  };
};

type FakeLinks = Links & { front(): void };

const linksOver = (surface: Surface): FakeLinks => {
  const shown = new Set<() => void>();
  return {
    take: async () => null,
    shown: (again) => {
      shown.add(again);
      return () => {
        shown.delete(again);
      };
    },
    front: () => shown.forEach((again) => again()),
    surface,
    camera: NO_CAMERA,
  };
};

type Keeping = Pick<Parameters<typeof GardenApp>[0], "stashes" | "files">;

const KEEPS_NOTHING: Keeping = {
  stashes: () => NOWHERE,
  files: pickingNothing,
};

const GARDEN_CLOCK = manualClock(FIXTURE_NOW);

const gardenWith =
  (alerts: Alerts, { stashes, files }: Keeping = KEEPS_NOTHING) =>
  (client: Client, reach: GardenReach) => (
    <GardenApp
      practice={null}
      stashes={stashes}
      stored={fakeStored()}
      starts={memoryNotes().notes}
      client={client}
      clock={GARDEN_CLOCK}
      every={() => () => {}}
      opening={HOME_OPENING}
      viewer={{ timeZone: "UTC", locale: "en-US" }}
      outside={{
        open: () => {},
        copy: async () => {},
        file: async () => ({ kind: "opened" }),
      }}
      leaves={{ random: () => 0, still: () => false }}
      turn={TURNS_AT_ONCE}
      appearance={RESTING_APPEARANCE}
      ids={seqIds()}
      scroll={fakeScroll()}
      visibility={fakeVisibility()}
      files={files}
      reveal={revealInBrowser}
      alerts={alerts}
      updates={null}
      overlay={null}
      screens={heldScreens("phone", "one")}
      reach={reach}
      platform="other"
    />
  );

type Mounted = {
  readonly fake: FakeWorld;
  readonly daemon: SceneDaemon;
  readonly keep: MemoryKeep;
  readonly links: FakeLinks;
  readonly surface: FakeSurface;
};

const paired = async (
  fake: FakeWorld,
  script: Script,
  data: Data = fixture(),
): Promise<{ readonly daemon: SceneDaemon; readonly keep: MemoryKeep }> => {
  const daemon = await sceneDaemon(
    fake,
    {
      reachable: true,
      script: { ...SCRIPT, ...script },
      stream: [data],
      live: [],
    },
    [],
  );
  const keep = memoryKeep();
  keepPairing(keep, { ...daemon.sealed, device: "d-1", name: "iPhone" });
  return { daemon, keep };
};

const drawn = (
  fake: FakeWorld,
  keep: MemoryKeep,
  links: FakeLinks,
  here: string = "0.1.1",
  garden: ReturnType<typeof gardenWith> = gardenWith(NO_ALERTS),
  last: LastSeen = memoryLast(null),
  visibility = fakeVisibility(),
) =>
  render(
    <PhoneApp
      visibility={visibility}
      kept={keptInMemory(keep, last)}
      reach={{
        lines: fake.lines,
        crypto: fake.world.crypto,
        clock: fake.clock,
        unpack: null,
      }}
      ours={{ wire: WIRE_MARK, version: here }}
      named={{ name: "iPhone", device: "phone" }}
      links={links}
      clock={fake.clock}
      every={() => () => {}}
      garden={garden}
    />,
  );

const mounted = async (
  first: Partial<SurfaceRead>,
  script: Script = {},
  before: (
    fake: FakeWorld,
    keep: MemoryKeep,
    surface: FakeSurface,
  ) => Promise<void> = async () => {},
  garden: ReturnType<typeof gardenWith> = gardenWith(NO_ALERTS),
  data: Data = fixture(),
): Promise<Mounted> => {
  const fake = fakeWorld(FAKE_START);
  const { daemon, keep } = await paired(fake, script, data);
  const surface = fakeSurface(first);
  await before(fake, keep, surface);
  const links = linksOver(surface);
  drawn(fake, keep, links, "0.1.1", garden);
  await waitFor(() =>
    expect(document.querySelector('[role="tabpanel"]')).not.toBeNull(),
  );
  return { fake, daemon, keep, links, surface };
};

const body = () => within(document.body);

const gardenShown = (): boolean =>
  body().queryByRole("tabpanel", { name: "Home" }) !== null;

const tabShown = (name: string): boolean =>
  body().queryByRole("tabpanel", { name }) !== null;

const ticketFor = async (
  fake: FakeWorld,
  keep: MemoryKeep,
  tendy: TendyId,
  device: string,
): Promise<string> => {
  const kept = pairingOn(keep);
  if (kept.kind !== "kept") throw new Error("nothing is kept");
  const key = await pushKey(fake.world.crypto, kept.pairing.key.secret, device);
  return sealTicket(fake.world, key, tendy);
};

const rpcBodies = (daemon: SceneDaemon, name: string): readonly unknown[] =>
  daemon.asked
    .filter((one) => one.path === `/v1/rpc/${name}`)
    .map((one) => JSON.parse(one.body));

describe("what the phone's shell says about its native surfaces", () => {
  const shellAnswering = (answer: (request: unknown) => unknown) => {
    const asked: unknown[] = [];
    const shell: Shell = {
      invoke: async (command, args) => {
        if (command !== "phone_surface")
          throw new Error(`${command} is not allowed`);
        asked.push(args);
        return answer(args["request"]);
      },
      lines: () => ({ id: 0, channel: null }),
    };
    return { surface: shellSurface(shell, new EventTarget()), asked };
  };

  test("a read is taken whole only when every field is what the app promised; anything else is no surface at all", async () => {
    const reads = [
      RESTING,
      {
        ...RESTING,
        platform: "ios",
        push: { kind: "apns", token: "ab12" },
        pin: { id: "t-moss", name: "Moss" },
        bubble: true,
        open: "tend://pinned",
        share: { id: SHARE_ID, text: "a link" },
      },
      { ...RESTING, share: { id: "not-a-uuid", text: "a link" } },
      { ...RESTING, share: { id: SHARE_ID, text: "" } },
      { ...RESTING, share: { id: SHARE_ID, text: "a".repeat(32_769) } },
      { ...RESTING, pin: { id: "not an id", name: "Moss" } },
      { ...RESTING, platform: "windows" },
      { ...RESTING, push: { kind: "fcm" } },
      { ...RESTING, extra: true },
    ];
    const shown = await Promise.all(
      reads.map((read) => shellAnswering(() => read).surface.read()),
    );
    expect(shown.map((one) => one !== null)).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  test("a media read exposes bounded metadata and pieces only by share id, file index and byte range", async () => {
    const one = { name: "note.m4a", mimeType: "audio/mp4", sizeBytes: 42 };
    const meta = { id: SHARE_ID, text: "", files: [one] };
    const host = shellAnswering((request) =>
      (request as { kind: string }).kind === "piece"
        ? { data: "AAEC" }
        : { ...RESTING, share: meta },
    );
    expect((await host.surface.read())?.share).toEqual(meta);
    const request = { id: SHARE_ID, index: 0, offset: 16, length: 3 };
    expect(await host.surface.piece(request)).toBe("AAEC");
    expect(host.asked.at(-1)).toEqual({
      request: { kind: "piece", ...request },
    });
    for (const files of [
      [],
      [{ ...one, path: "/private" }],
      [{ ...one, sizeBytes: 0 }],
      [{ ...one, sizeBytes: 67108865 }],
      Array(9).fill(one),
    ]) {
      expect(
        await shellAnswering(() => ({
          ...RESTING,
          share: { ...meta, files },
        })).surface.read(),
      ).toBeNull();
    }
  });

  test("a refused read is no surface, and every ask sends the request as an object and is done only on an empty answer", async () => {
    const refused = shellAnswering(() => {
      throw new Error("Plugin not found");
    });
    const empty = shellAnswering(() => ({}));
    const odd = shellAnswering(() => ({ ok: true }));
    expect([
      await refused.surface.read(),
      await empty.surface.ask({ kind: "bubble", on: true }),
      (await odd.surface.ask({ kind: "clear" })).kind,
      (await refused.surface.ask({ kind: "push", on: true })).kind,
      empty.asked,
    ]).toEqual([
      null,
      { kind: "done" },
      "refused",
      "refused",
      [{ request: { kind: "bubble", on: true } }],
    ]);
  });

  test("only the pinned link and an ask link with one sealed ticket open anything", () => {
    const ticket = "a".repeat(TICKET_LETTERS);
    expect(
      [
        "tend://pinned",
        `tend://ask?ticket=${ticket}`,
        `tend://ask?ticket=${ticket}a`,
        `tend://ask?ticket=${ticket}&tendy=t-moss`,
        `tend://ask?ticket=${"a".repeat(TICKET_LETTERS - 1)}+`,
        "tend://ask?tendy=t-moss",
        "tend://share?text=hello",
        "tend://pinned/extra",
        null,
      ].map((link) => openedOf(link).kind),
    ).toEqual([
      "pinned",
      "ask",
      "none",
      "none",
      "none",
      "none",
      "none",
      "none",
      "none",
    ]);
  });
});

describe("an alert the phone was opened by", () => {
  test("on a cold start, a ticket sealed for this pairing opens its Tendy once the garden is ready, and only once", async () => {
    const { links, surface } = await mounted(
      {},
      {},
      async (fake, keep, surface) =>
        surface.open(
          `tend://ask?ticket=${await ticketFor(fake, keep, MOSS, "d-1")}`,
        ),
    );
    await waitFor(() => expect(tabShown("Moss")).toBe(true));
    fireEvent.click(
      within(
        document.querySelector("[data-shell-side]") as HTMLElement,
      ).getByRole("button", { name: "Settings" }),
    );
    await waitFor(() => expect(tabShown("Settings")).toBe(true));
    await act(async () => links.front());
    expect([tabShown("Settings"), surface.reads() > 1]).toEqual([true, true]);
  });

  test("while the garden is open, a ticket that arrives opens its Tendy when the phone comes to the front", async () => {
    const { fake, keep, links, surface } = await mounted({});
    surface.open(
      `tend://ask?ticket=${await ticketFor(fake, keep, MOSS, "d-1")}`,
    );
    await act(async () => links.front());
    await waitFor(() => expect(tabShown("Moss")).toBe(true));
  });

  test("a tap on an alert that opens the app opens its Tendy even when the phone never saw that Tendy before", async () => {
    const fake = fakeWorld(FAKE_START);
    const { daemon, keep } = await paired(fake, {});
    daemon.answering(false);
    const surface = fakeSurface({
      open: `tend://ask?ticket=${await ticketFor(fake, keep, MOSS, "d-1")}`,
    });
    const now = fixture();
    const last = memoryLast({
      device: "d-1",
      at: 1,
      data: { ...now, tendies: now.tendies.filter(({ id }) => id !== MOSS) },
    });
    drawn(fake, keep, linksOver(surface), "0.1.1", undefined, last);
    await waitFor(() => expect(gardenShown()).toBe(true));
    await act(async () => {});
    expect(body().queryByText(ARRIVED_GONE)).toBeNull();
    daemon.answering(true);
    act(() => fake.clock.advance(rungOf(1)));
    await waitFor(() => expect(tabShown("Moss")).toBe(true));
  });

  test("a tap on an alert opens a Tendy the phone knows at once, and leaves the person where they went if they left before the computer answered", async () => {
    const fake = fakeWorld(FAKE_START);
    const { daemon, keep } = await paired(fake, {});
    daemon.answering(false);
    const surface = fakeSurface({
      open: `tend://ask?ticket=${await ticketFor(fake, keep, MOSS, "d-1")}`,
    });
    const last = memoryLast({ device: "d-1", at: 1, data: fixture() });
    drawn(fake, keep, linksOver(surface), "0.1.1", undefined, last);
    await waitFor(() => expect(tabShown("Moss")).toBe(true));
    expect(daemon.asked).toEqual([]);
    fireEvent.click(body().getByRole("button", { name: "Conversations" }));
    await waitFor(() => expect(tabShown("Moss")).toBe(false));
    daemon.answering(true);
    act(() => fake.clock.advance(rungOf(1)));
    await waitFor(() =>
      expect(daemon.asked.map(({ path }) => path)).toContain("/v1/data/stream"),
    );
    await waitFor(() => {
      act(() => fake.clock.advance(KEEPS_AFTER_MS));
      expect(last.held()?.at).toBeGreaterThan(1);
    });
    expect(tabShown("Moss")).toBe(false);
  });

  test("a tap on an alert shows the question once the computer has said what it is", async () => {
    const now = fixture();
    const asker = now.asks.find(
      ({ from }) => now.asks.filter((one) => one.from === from).length === 1,
    )!;
    const fake = fakeWorld(FAKE_START);
    const { daemon, keep } = await paired(fake, {});
    daemon.answering(false);
    const surface = fakeSurface({
      open: `tend://ask?ticket=${await ticketFor(fake, keep, asker.from, "d-1")}`,
    });
    const last = memoryLast({
      device: "d-1",
      at: 1,
      data: { ...now, asks: [] },
    });
    drawn(fake, keep, linksOver(surface), "0.1.1", undefined, last);
    await waitFor(() => expect(gardenShown()).toBe(false));
    const question = () => body().queryByRole("dialog", { name: "Question" });
    expect(question()).toBeNull();
    daemon.answering(true);
    act(() => fake.clock.advance(rungOf(1)));
    await waitFor(() => expect(question()).not.toBeNull());
  });

  test("a ticket sealed for another pairing opens no Tendy and says so", async () => {
    const { fake, keep, links, surface } = await mounted({});
    surface.open(
      `tend://ask?ticket=${await ticketFor(fake, keep, MOSS, "d-other")}`,
    );
    await act(async () => links.front());
    await waitFor(() =>
      expect(body().getByText(ARRIVED_ELSEWHERE)).toBeDefined(),
    );
    expect([tabShown("Moss"), gardenShown()]).toEqual([false, true]);
  });

  test("the pinned link opens the pinned Tendy, and Home when none is pinned", async () => {
    const { links, surface } = await mounted({
      pin: { id: MOSS, name: "Moss" },
    });
    surface.open("tend://pinned");
    await act(async () => links.front());
    await waitFor(() => expect(tabShown("Moss")).toBe(true));
    surface.change({ pin: null });
    surface.open("tend://pinned");
    await act(async () => links.front());
    await waitFor(() => expect(gardenShown()).toBe(true));
  });

  test("a cold widget tap takes priority over an outstanding share", async () => {
    await mounted({
      open: "tend://pinned",
      pin: { id: MOSS, name: "Moss" },
      share: { id: SHARE_ID, text: "Notes" },
    });
    await waitFor(() => expect(tabShown("Moss")).toBe(true));
  });

  test("an Android phone shows what Home asks of it; an iPhone never offers to", async () => {
    const asked: Script = {
      "phone.errands": ({ seen }) =>
        seen.length === 0
          ? answered({
              errands: [
                { id: "errand-1", errand: { kind: "app", name: "Spotify" } },
              ],
            })
          : failed(503, "machine", "nothing new"),
    };
    const android = await mounted({}, asked);
    await waitFor(() =>
      expect(
        body().getByRole("dialog", { name: "Open this app?" }).textContent,
      ).toContain("Spotify"),
    );
    expect(rpcBodies(android.daemon, "phone.errands").length).toBeGreaterThan(
      0,
    );
    cleanup();
    const iphone = await mounted({ platform: "ios" }, asked);
    expect(rpcBodies(iphone.daemon, "phone.errands")).toEqual([]);
  });

  test("a phone without native push does not repeatedly clear an empty surface", async () => {
    const fake = fakeWorld(FAKE_START);
    const surface = fakeSurface({ push: { kind: "unavailable" } });
    const links = linksOver(surface);
    drawn(fake, memoryKeep(), links);
    await act(async () => links.front());
    expect(surface.asks).toEqual([]);
  });

  test("a forgotten pairing leaves neither unpinned shares nor push enabled", async () => {
    const fake = fakeWorld(FAKE_START);
    const surface = fakeSurface({
      push: { kind: "fcm", token: "old" },
      share: { id: SHARE_ID, text: "Notes" },
    });
    drawn(fake, memoryKeep(), linksOver(surface));
    await waitFor(() => expect(surface.asks).toEqual([{ kind: "clear" }]));
  });

  test("with no pairing, an alert opens nothing and a pin left from an earlier pairing is cleared", async () => {
    const fake = fakeWorld(FAKE_START);
    const surface = fakeSurface({
      pin: { id: MOSS, name: "Moss" },
      open: "tend://pinned",
    });
    drawn(fake, memoryKeep(), linksOver(surface));
    await waitFor(() => expect(surface.asks).toEqual([{ kind: "clear" }]));
    expect(body().getByRole("heading", { level: 1 }).textContent).toBe(
      "Let's find your computer.",
    );
  });
});

describe("alerts on this phone", () => {
  test("on first connection Tend offers alerts before asking Android, then registers the token", async () => {
    const { daemon, surface } = await mounted({ push: { kind: "offer" } });
    const prompt = await body().findByRole("dialog", {
      name: "Get notifications?",
    });
    expect(prompt.textContent).toContain(
      "Find → Settings → This phone → Alerts",
    );
    expect(surface.asks).toEqual([]);
    fireEvent.click(
      within(prompt).getByRole("button", { name: "Turn on alerts" }),
    );
    await waitFor(() =>
      expect(rpcBodies(daemon, "phone.push")).toContainEqual(
        expect.objectContaining({ kind: "fcm", token: "fcm-token-1" }),
      ),
    );
    expect(surface.asks).toEqual([{ kind: "push", on: true }]);
    expect(body().queryByRole("dialog")).toBeNull();
  });

  test("Not now keeps notifications off across returning to the app and leaves the choice in Settings", async () => {
    const { links, surface } = await mounted({ push: { kind: "offer" } });
    fireEvent.click(await body().findByRole("button", { name: "Not now" }));
    await waitFor(() =>
      expect(surface.asks).toEqual([{ kind: "push", on: false }]),
    );
    await act(async () => links.front());
    expect(body().queryByRole("dialog")).toBeNull();
    fireEvent.click(
      within(
        document.querySelector("[data-shell-side]") as HTMLElement,
      ).getByRole("button", { name: "Settings" }),
    );
    expect(
      await body().findByRole("button", { name: "Turn on alerts" }),
    ).toBeDefined();
  });

  test("the push token is told to the computer with this pairing's key once the line is up, and off once it is turned off", async () => {
    const { fake, keep, daemon, links, surface } = await mounted({
      push: { kind: "fcm", token: "fcm-token-1" },
    });
    const kept = pairingOn(keep);
    const key =
      kept.kind === "kept"
        ? await pushKey(fake.world.crypto, kept.pairing.key.secret, "d-1")
        : "";
    await waitFor(() =>
      expect(rpcBodies(daemon, "phone.push")).toEqual([
        { kind: "fcm", token: "fcm-token-1", key },
      ]),
    );
    surface.change({ push: { kind: "denied" } });
    await act(async () => links.front());
    await waitFor(() =>
      expect(rpcBodies(daemon, "phone.push")).toEqual([
        { kind: "fcm", token: "fcm-token-1", key },
        { kind: "off" },
      ]),
    );
  });

  test("when Android blocks alerts the Settings button opens the system notification settings", async () => {
    const { surface } = await mounted({ push: { kind: "denied" } });
    fireEvent.click(
      within(
        document.querySelector("[data-shell-side]") as HTMLElement,
      ).getByRole("button", { name: "Settings" }),
    );
    fireEvent.click(
      await body().findByRole("button", { name: "Open Android settings" }),
    );
    expect(surface.asks).toEqual([{ kind: "notificationSettings" }]);
  });

  test.each(["local", "unconfigured", "returned", "fcm", "off"] as const)(
    "a new question arriving out of view alerts once locally only when Android needs it (%s)",
    async (mode) => {
      const fake = fakeWorld(FAKE_START);
      const { daemon, keep } = await paired(
        fake,
        mode === "unconfigured" || mode === "returned"
          ? {
              "phone.push": () =>
                failed(
                  409,
                  "invalid",
                  "Push notifications are not configured on this computer.",
                ),
            }
          : {},
      );
      const push =
        mode === "local" || mode === "off"
          ? { kind: mode }
          : { kind: "fcm" as const, token: "token" };
      if (push.kind === "fcm") daemon.quiet("phone.push");
      const surface = fakeSurface({ push });
      const visibility = fakeVisibility();
      drawn(
        fake,
        keep,
        linksOver(surface),
        "0.1.1",
        undefined,
        memoryLast(null),
        visibility,
      );
      await waitFor(() => expect(gardenShown()).toBe(true));
      if (push.kind === "fcm")
        await waitFor(() => expect(daemon.held()).toBe(1));
      await act(async () => visibility.hide());
      const data = fixture();
      const next = {
        ...data,
        asks: [
          ...data.asks,
          { ...data.asks[0]!, id: CallId.spelled("ask-new"), from: MOSS },
        ],
      };
      const tell = async () =>
        act(async () => daemon.tell(wireLines([next])[0]! + "\n"));
      await tell();
      await tell();
      if (push.kind === "fcm") {
        expect(surface.asks).toEqual([]);
        if (mode === "returned") await act(async () => visibility.show());
        await act(async () => daemon.quiet(null));
      }
      if (mode === "off" || mode === "fcm" || mode === "returned")
        return expect(surface.asks).toEqual([]);
      await waitFor(() => expect(surface.asks).toHaveLength(1));
      const note = surface.asks[0]!;
      const kept = pairingOn(keep);
      if (note.kind !== "notify" || kept.kind !== "kept")
        throw new Error("Expected a question alert");
      const key = await pushKey(
        fake.world.crypto,
        kept.pairing.key.secret,
        "d-1",
      );
      expect(await openTicket(fake.world.crypto, key, note.ticket)).toBe(MOSS);
    },
  );

  test("a phone that has never chosen alerts leaves the choice for after pairing", async () => {
    const fake = fakeWorld(FAKE_START);
    const surface = fakeSurface({ push: { kind: "offer" } });
    const links = linksOver(surface);
    drawn(fake, memoryKeep(), links);
    await act(async () => links.front());
    expect(surface.reads()).toBeGreaterThan(0);
    expect(
      body().queryByRole("dialog", { name: "Get notifications?" }),
    ).toBeNull();
    expect(surface.asks).toEqual([]);
  });

  test("silent Firebase registration upgrades a pending Android without another permission prompt", async () => {
    const { surface, links, daemon } = await mounted({
      push: { kind: "pending" },
    });
    const token = "a".repeat(250);
    surface.change({ push: { kind: "hosted", token } });
    await act(async () => links.front());
    await waitFor(() =>
      expect(rpcBodies(daemon, "phone.push")).toEqual([
        { kind: "hosted", token, key: expect.any(String) },
      ]),
    );
    fireEvent.click(
      within(
        document.querySelector("[data-shell-side]") as HTMLElement,
      ).getByRole("button", { name: "Settings" }),
    );
    expect(
      await body().findByText("On, even when Tend is closed"),
    ).toBeDefined();
    expect(surface.asks).toEqual([]);
  });

  test("a token waiting on the phone's permission is not told", async () => {
    const { daemon, links } = await mounted({ push: { kind: "pending" } });
    await act(async () => links.front());
    expect(rpcBodies(daemon, "phone.push")).toEqual([]);
  });

  test("Settings groups the pairing details together and labels the widget picker independently", async () => {
    await mounted({});
    fireEvent.click(
      within(
        document.querySelector("[data-shell-side]") as HTMLElement,
      ).getByRole("button", { name: "Settings" }),
    );
    const section = await waitFor(() =>
      within(body().getByRole("region", { name: "This phone" })),
    );
    expect(
      section.getAllByRole("term").map((term) => term.textContent),
    ).toEqual(["Paired as", "Through"]);
    const picker = section.getByRole("combobox", {
      name: "Tendy the widget and bubble open",
    });
    expect(picker.className.split(" ")).toContain("touch:h-11");
  });

  test("Settings turns alerts on through the phone, picks the Tendy the widget opens, and turns the bubble on", async () => {
    const { surface } = await mounted({});
    fireEvent.click(
      within(
        document.querySelector("[data-shell-side]") as HTMLElement,
      ).getByRole("button", { name: "Settings" }),
    );
    const section = await waitFor(() =>
      within(body().getByRole("region", { name: "This phone" })),
    );
    fireEvent.click(section.getByRole("button", { name: "Turn on alerts" }));
    await waitFor(() =>
      expect(
        section.getByRole("button", { name: "Turn off alerts" }),
      ).toBeDefined(),
    );
    await chooseOption(
      section.getByRole("combobox", {
        name: "Tendy the widget and bubble open",
      }),
      "Moss",
    );
    fireEvent.click(
      section.getByRole("switch", { name: "Tendy bubble over other apps" }),
    );
    await waitFor(() =>
      expect(surface.asks).toEqual([
        { kind: "push", on: true },
        { kind: "pin", id: MOSS, name: "Moss" },
        { kind: "bubble", on: true },
      ]),
    );
  });

  test("Settings offers a Backyard for the widget only while it has something to show, and keeps the one pinned", async () => {
    const offered = async (
      data: Data,
      pin: SurfaceRead["pin"],
    ): Promise<readonly [boolean, string | undefined]> => {
      await mounted({ pin }, {}, async () => {}, gardenWith(NO_ALERTS), data);
      fireEvent.click(
        within(
          document.querySelector("[data-shell-side]") as HTMLElement,
        ).getByRole("button", { name: "Settings" }),
      );
      const picker = await waitFor(() =>
        within(body().getByRole("region", { name: "This phone" })).getByRole(
          "combobox",
          {
            name: "Tendy the widget and bubble open",
          },
        ),
      );
      const picked = picker.textContent ?? undefined;
      const names = await optionsIn(picker);
      cleanup();
      return [names.includes("Backyard"), picked];
    };
    expect([
      await offered(snoozedFixture(), null),
      await offered(leftBehindFixture(), null),
      await offered(leftBehindFixture(), { id: BACKYARD, name: "Backyard" }),
    ]).toEqual([
      [true, "Home"],
      [false, "Home"],
      [true, "Backyard"],
    ]);
  });

  test("Settings shows the Tendy the widget and bubble open: Home until another is pinned", async () => {
    const { surface, links } = await mounted({});
    fireEvent.click(
      within(
        document.querySelector("[data-shell-side]") as HTMLElement,
      ).getByRole("button", { name: "Settings" }),
    );
    const region = await waitFor(() =>
      body().getByRole("region", { name: "This phone" }),
    );
    await waitFor(() =>
      expect(region.querySelector('[data-sprite="home"]')).not.toBeNull(),
    );
    surface.change({ pin: { id: MOSS, name: "Moss" } });
    await act(async () => links.front());
    await waitFor(() =>
      expect([
        region.querySelector('[data-sprite="home"]'),
        region.querySelector('[data-sprite="role-1"]') !== null,
      ]).toEqual([null, true]),
    );
  });

  test("forgetting the pairing clears what the phone holds natively", async () => {
    const { surface } = await mounted({ pin: { id: MOSS, name: "Moss" } });
    fireEvent.click(
      within(
        document.querySelector("[data-shell-side]") as HTMLElement,
      ).getByRole("button", { name: "Settings" }),
    );
    fireEvent.click(
      await waitFor(() =>
        body().getByRole("button", { name: "Forget this pairing" }),
      ),
    );
    fireEvent.click(
      within(body().getByRole("alertdialog")).getByRole("button", {
        name: "Forget pairing",
      }),
    );
    await waitFor(() => expect(surface.asks).toContainEqual({ kind: "clear" }));
  });

  describe("the version row", () => {
    const versionRow = async (here: string, first: Partial<SurfaceRead>) => {
      const fake = fakeWorld(FAKE_START);
      const { keep } = await paired(fake, {});
      const surface = fakeSurface(first);
      drawn(fake, keep, linksOver(surface), here);
      await waitFor(() =>
        expect(document.querySelector('[role="tabpanel"]')).not.toBeNull(),
      );
      fireEvent.click(
        within(
          document.querySelector("[data-shell-side]") as HTMLElement,
        ).getByRole("button", { name: "Settings" }),
      );
      const row = await waitFor(
        () =>
          body()
            .getByRole("region", { name: "This phone" })
            .querySelector('[data-setting="device.version"]') as HTMLElement,
      );
      return {
        surface,
        row,
        shown: {
          words: row.querySelector("p")?.textContent,
          presses: within(row)
            .queryAllByRole("button")
            .map((press) => press.textContent),
        },
      };
    };

    test("matching the computer, it names the one version and offers nothing", async () => {
      expect((await versionRow("0.1.1", {})).shown).toEqual({
        words: "Tend 0.1.1",
        presses: [],
      });
    });

    test("behind the computer on Android, it names both and offers the computer's version, which the phone opens", async () => {
      const { surface, row, shown } = await versionRow("0.1.0", {});
      expect(shown).toEqual({
        words:
          "Tend 0.1.0. The computer runs Tend 0.1.1: download it here to match.",
        presses: ["Download Tend 0.1.1"],
      });
      fireEvent.click(
        within(row).getByRole("button", { name: "Download Tend 0.1.1" }),
      );
      await waitFor(() =>
        expect(surface.asks).toEqual([{ kind: "update", page: "v0.1.1" }]),
      );
    });

    test("behind the computer on a phone that cannot open release pages, it names both and offers no download", async () => {
      expect(
        (await versionRow("0.1.0", { platform: "ios", update: false })).shown,
      ).toEqual({
        words:
          "Tend 0.1.0. The computer runs Tend 0.1.1: install it here to match.",
        presses: [],
      });
    });
  });

  test("Jump finds alerts, the widget, the bubble and the pairing on this phone and opens this phone's settings; of the computer's settings, it and the page read only Home's, for Safety", async () => {
    const { daemon } = await mounted(
      {},
      { "settings.list": () => answered([safetyGate("yolo", null)]) },
    );
    await act(
      async () =>
        void fireEvent.keyDown(document.body, { key: "k", metaKey: true }),
    );
    const palette = within(body().getByRole("navigation", { name: "Gardens" }));
    const found = (query: string): readonly string[] => {
      fireEvent.change(palette.getByRole("combobox"), {
        target: { value: query },
      });
      return palette
        .queryAllByRole("option")
        .map((option) => option.textContent ?? "")
        .filter((row) => row.includes("This phone"));
    };
    await waitFor(() => expect(found("alerts")).toEqual(["AlertsThis phone"]));
    expect([
      found("widget").length,
      found("bubble").length,
      found("pairing"),
      found("update"),
    ]).toEqual([1, 2, ["PairingThis phone"], ["VersionThis phone"]]);
    found("alerts");
    const settingsAsked = () =>
      daemon.asked
        .filter((one) => one.path.includes("settings."))
        .map((one) => one.path);
    fireEvent.click(palette.getByRole("option", { name: /^Alerts/ }));
    const region = await waitFor(() =>
      body().getByRole("region", { name: "This phone" }),
    );
    await waitFor(() =>
      expect(document.activeElement?.textContent?.slice(0, 24)).toBe(
        "Turn on alerts",
      ),
    );
    await waitFor(() =>
      expect(
        body()
          .getByRole("region", { name: "Safety and permissions" })
          .querySelector('[data-setting="gate.safety"]'),
      ).not.toBeNull(),
    );
    expect([
      region
        .querySelector('[data-setting="device.alerts"]')
        ?.textContent?.startsWith("Alerts"),
      [...new Set(settingsAsked())],
    ]).toEqual([true, ["/v1/rpc/settings.list"]]);
  });
});

describe("the Tendy bubble", () => {
  test("on an iPhone with the bubble on, Tend draws it, and pressing it opens the pinned Tendy", async () => {
    const { links } = await mounted({
      platform: "ios",
      bubble: true,
      pin: { id: MOSS, name: "Moss" },
    });
    await act(async () => links.front());
    fireEvent.click(
      await waitFor(() => body().getByRole("button", { name: "Open Moss" })),
    );
    await waitFor(() => expect(tabShown("Moss")).toBe(true));
  });

  test("on Android the bubble is the system's, so Tend draws none", async () => {
    const { links } = await mounted({ platform: "android", bubble: true });
    await act(async () => links.front());
    expect(document.querySelector("[data-tendy-bubble]")).toBeNull();
  });
});

describe("coming back to the garden after an ask arrived away", () => {
  const cameBack = async (reach: GardenReach): Promise<void> => {
    const client = fakeClient({
      live: [],
      reachable: true,
      script: SCRIPT,
      stream: [fixture()],
    });
    let focused = true;
    const alerts: Alerts = {
      kind: "main",
      notifier: QUIET_NOTIFIER,
      pairing: QUIET_NOTIFIER,
      focus: { focused: () => focused },
    };
    render(gardenWith(alerts)(client, reach));
    await waitFor(() => expect(gardenShown()).toBe(true));
    focused = false;
    const asked = fixture();
    await act(async () =>
      client.show({
        ...asked,
        asks: [
          ...asked.asks,
          {
            ...asked.asks[0]!,
            id: CallId.spelled("ask-moss"),
            from: MOSS,
            wants: withQuestions(asked.asks[0]!.wants, [
              {
                question: "Ship it?",
                options: [],
                several: false,
                ownWords: "shown",
                settings: null,
              },
            ]),
          },
        ],
      }),
    );
    focused = true;
    await act(async () => void fireEvent.focus(window));
  };

  test("on the phone it stays where it was, so an alert's own link decides which Tendy opens", async () => {
    await cameBack(
      relayReach({
        name: "iPhone",
        relay: "https://relay.test",
        words: phoneWordsFor("phone"),
        versions: { here: "0.0.1", computer: null, outdated: false },
        forget: async () => {},
      }),
    );
    expect([gardenShown(), tabShown("Moss")]).toEqual([true, false]);
  });

  test("on the computer, returning to the window also preserves the current garden", async () => {
    await cameBack(WINDOW_REACH);
    expect([gardenShown(), tabShown("Moss")]).toEqual([true, false]);
  });
});

describe("a share from another app in Home’s conversation", () => {
  const share = { id: SHARE_ID, text: "https://example.test/notes" };
  const photo = { name: "Garden.png", mimeType: "image/png", sizeBytes: 3 };
  const file = { name: "Notes.pdf", mimeType: "application/pdf", sizeBytes: 2 };
  const incoming = () =>
    within(
      document.querySelector("[data-composer][data-sharing]") as HTMLElement,
    );
  const message = () =>
    incoming().getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement;
  const sending = () =>
    fireEvent.click(incoming().getByRole("button", { name: "Send" }));
  const notDelivered = () =>
    waitFor(() => {
      const found = document.querySelector<HTMLElement>("[data-not-delivered]");
      if (found === null) throw new Error("nothing is not delivered");
      return found;
    });
  const closed = async () =>
    waitFor(() => expect(document.querySelector("[data-sharing]")).toBeNull());
  const uploads = (
    machine: UploadsKeeper = uploadsKeeper(),
    more: Script = {},
  ): Script => ({
    ...machine.script,
    "shares.media": () =>
      answered({ kind: "done", done: { received: SHARE_ID } }),
    ...more,
  });

  test("a shared file names Home’s Tendy above the caption and sends only the caption", async () => {
    const text = "Check the agenda before the meeting.";
    const { daemon, surface } = await mounted(
      { share: { ...share, text, files: [file] } },
      uploads(),
    );
    await waitFor(() => expect(message().value).toBe(text));
    expect(
      document.querySelector("[data-sharing] [data-to]")?.textContent,
    ).toBe("To Juniper");
    sending();
    await waitFor(() =>
      expect(surface.asks).toEqual([{ kind: "ack", id: SHARE_ID }]),
    );
    expect(rpcBodies(daemon, "shares.media")).toEqual([
      { id: SHARE_ID, text, files: [`${SHARE_ID}-0.pdf`] },
    ]);
  });

  test("opens the chat with the editable link, sends the edit once via the toolkit, and leaves normal messages alone", async () => {
    const { daemon, surface } = await mounted({ share });
    await waitFor(() => expect(message().value).toBe(share.text));
    expect(message().closest("[data-talk-page]")).not.toBeNull();
    expect(document.querySelector("[data-phone-share]")).toBeNull();
    expect([gardenShown(), rpcBodies(daemon, "shares.receive")]).toEqual([
      true,
      [],
    ]);
    const text = "Review this\n" + share.text;
    fireEvent.change(message(), { target: { value: text } });
    sending();
    await closed();
    await waitFor(() =>
      expect([rpcBodies(daemon, "shares.receive"), surface.asks]).toEqual([
        [{ ...share, text }],
        [{ kind: "ack", id: SHARE_ID }],
      ]),
    );
    expect(rpcBodies(daemon, "tendies.say")).toEqual([]);
  });

  test("a share its machine refuses stands in the chat as not delivered with why, and Take back puts it in the box again with its edit", async () => {
    const { daemon, surface } = await mounted(
      { share },
      { "shares.receive": () => failed(500, "machine", "the disk is full") },
    );
    await waitFor(() => expect(message().value).toBe(share.text));
    fireEvent.change(message(), { target: { value: "read this" } });
    sending();
    await closed();
    const refused = await notDelivered();
    expect(refused.textContent).toContain("the disk is full");
    fireEvent.click(within(refused).getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(rpcBodies(daemon, "shares.receive").length).toBe(2),
    );
    const again = await notDelivered();
    fireEvent.click(within(again).getByRole("button", { name: "Take back" }));
    await waitFor(() => expect(message().value).toBe("read this"));
    expect(surface.asks).toEqual([]);
  });

  test("media only needs no caption, shows a shared image as its picture, can remove a file, and reads no other file or makes any upload before Send", async () => {
    const { surface, daemon } = await mounted(
      { share: { ...share, text: "", files: [file, photo] } },
      uploads(),
    );
    await waitFor(() => expect(message().value).toBe(""));
    await waitFor(() =>
      expect(
        incoming().getByRole("img", { name: "Garden.png" }).getAttribute("src"),
      ).toBe("data:image/png;base64,AAEC"),
    );
    expect(
      incoming().getByRole("button", { name: "Remove Garden.png" }),
    ).toBeDefined();
    fireEvent.click(
      incoming().getByRole("button", { name: "Remove Notes.pdf" }),
    );
    const read = { id: SHARE_ID, index: 1, offset: 0, length: 3 };
    expect([surface.pieces, rpcBodies(daemon, "shares.begin")]).toEqual([
      [read],
      [],
    ]);
    sending();
    await closed();
    const upload = `${SHARE_ID}-1`;
    await waitFor(() =>
      expect(surface.asks).toEqual([{ kind: "ack", id: SHARE_ID }]),
    );
    expect(surface.pieces).toEqual([read, read]);
    expect(rpcBodies(daemon, "shares.begin")).toEqual([{ upload, ...photo }]);
    expect(rpcBodies(daemon, "shares.append")).toEqual([
      { upload, offset: 0, data: "AAEC" },
    ]);
    expect(rpcBodies(daemon, "shares.complete")).toEqual([{ upload }]);
    expect(rpcBodies(daemon, "shares.media")).toEqual([
      { ...share, text: "", files: [`${upload}.png`] },
    ]);
    expect(surface.asks).toEqual([{ kind: "ack", id: SHARE_ID }]);
  });

  test("on Send the message stands in the chat with its file's progress, the composer is empty for the next one, and a share caught halfway goes on when Tend opens again without a piece twice", async () => {
    const movie = {
      name: "Capture.mov",
      mimeType: "video/quicktime",
      sizeBytes: 524289,
    };
    const machine = uploadsKeeper();
    let closedNow = false;
    const script = uploads(machine, {
      "shares.append": (input) =>
        input.offset > 0 && !closedNow
          ? failed(503, "unreachable", "the line is down")
          : machine.script["shares.append"]!(input),
    });
    const kept = new Map<string, string>();
    const stashes = (key: string) => ({
      read: () => kept.get(key) ?? null,
      write: (text: string) => void kept.set(key, text),
    });
    const files = { ...pickingNothing, kept: memorySends().page() };
    const first = await mounted(
      { share: { ...share, files: [movie] } },
      script,
      undefined,
      gardenWith(NO_ALERTS, { stashes, files }),
    );
    await waitFor(() => expect(message().value).toBe(share.text));
    sending();
    await closed();
    await waitFor(() =>
      expect(
        document
          .querySelector("[data-file] [role=progressbar]")
          ?.getAttribute("aria-valuenow"),
      ).toBe("49"),
    );
    expect([
      document.querySelector("[data-talk-page] textarea")?.textContent,
      rpcBodies(first.daemon, "shares.media"),
      first.surface.asks,
    ]).toEqual(["", [], []]);
    await body().findByText("Waiting for the connection");
    cleanup();
    closedNow = true;

    const second = await mounted(
      { share: { ...share, files: [movie] } },
      script,
      undefined,
      gardenWith(NO_ALERTS, { stashes, files }),
    );
    await waitFor(() =>
      expect(second.surface.asks).toEqual([{ kind: "ack", id: SHARE_ID }]),
    );
    expect(document.querySelector("[data-sharing]")).toBeNull();
    expect(rpcBodies(second.daemon, "shares.media")).toEqual([
      { ...share, files: [`${SHARE_ID}-0.mov`] },
    ]);
    expect(Math.min(...second.surface.pieces.map(({ offset }) => offset))).toBe(
      262144,
    );
    expect(machine.taken()).toBe(movie.sizeBytes);
  });

  test("a share taken back while its file is on its way leaves nothing on the machine and is back in the box", async () => {
    const machine = uploadsKeeper();
    const { surface } = await mounted(
      { share: { ...share, files: [photo] } },
      uploads(machine, {
        "shares.append": () => failed(503, "unreachable", "the line is down"),
      }),
    );
    await waitFor(() => expect(message().value).toBe(share.text));
    sending();
    await closed();
    await body().findByText("Waiting for the connection");
    expect(machine.held()).toEqual([`${SHARE_ID}-0`]);
    fireEvent.click(body().getByRole("button", { name: "Take back" }));
    await waitFor(() => expect(message().value).toBe(share.text));
    await waitFor(() => expect(machine.held()).toEqual([]));
    expect([
      incoming().getByRole("button", { name: "Remove Garden.png" }) !== null,
      surface.asks,
    ]).toEqual([true, []]);
  });

  test("a share paused by iOS can be resumed on screen without leaving Tend", async () => {
    const machine = uploadsKeeper();
    let down = true;
    const { surface, daemon } = await mounted(
      { platform: "ios", share: { ...share, files: [photo] } },
      uploads(machine, {
        "shares.append": (input) =>
          down
            ? failed(503, "unreachable", "the line is down")
            : machine.script["shares.append"]!(input),
      }),
    );
    await waitFor(() => expect(message().value).toBe(share.text));
    sending();
    await closed();
    await body().findByText("Waiting for the connection");
    await act(async () => surface.pause());
    expect(body().queryByText("Paused at 0%")).not.toBeNull();
    expect(rpcBodies(daemon, "shares.media")).toEqual([]);
    down = false;
    fireEvent.click(body().getByRole("button", { name: "Resume" }));
    await waitFor(() =>
      expect(surface.asks).toEqual([{ kind: "ack", id: SHARE_ID }]),
    );
    expect(rpcBodies(daemon, "shares.media")).toHaveLength(1);
    expect(
      surface.awake.filter(
        (event) =>
          event.kind === "sending" && event.pressed && event.percent === 0,
      ),
    ).toHaveLength(2);
    expect(body().queryByText(/Paused/)).toBeNull();
  });

  test("while a share's file is on its way the phone is told how far, and Stop on its notification removes the pieces and leaves the message to send again", async () => {
    const machine = uploadsKeeper();
    let down = true;
    const { surface, daemon } = await mounted(
      { share: { ...share, files: [photo] } },
      uploads(machine, {
        "shares.append": (input) =>
          down
            ? failed(503, "unreachable", "the line is down")
            : machine.script["shares.append"]!(input),
      }),
    );
    await waitFor(() => expect(message().value).toBe(share.text));
    expect(surface.awake).toEqual([{ kind: "sent", failed: null }]);
    sending();
    await closed();
    const reads = surface.reads();
    await body().findByText("Waiting for the connection");
    expect(surface.awake.slice(1)).toEqual([
      { kind: "sending", what: "Garden.png", percent: 0, pressed: true },
    ]);
    await act(async () => surface.stop());
    await body().findByText(/You stopped it on this phone/);
    expect(surface.reads()).toBe(reads);
    expect(document.querySelector("[data-file] [role=progressbar]")).toBe(null);
    expect(
      document.querySelector("[data-file=failed] [data-file-facts]")
        ?.textContent,
    ).toBe("Not delivered");
    await waitFor(() =>
      expect([machine.held(), surface.awake.at(-1)]).toEqual([
        [],
        { kind: "sent", failed: null },
      ]),
    );
    expect([rpcBodies(daemon, "shares.media"), surface.asks]).toEqual([[], []]);
    down = false;
    fireEvent.click(body().getByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(surface.asks).toEqual([{ kind: "ack", id: SHARE_ID }]),
    );
    expect(rpcBodies(daemon, "shares.media").length).toBe(1);
  });

  test("opening from another garden does not overwrite an existing Home draft, and Later restores it", async () => {
    const { links, surface } = await mounted({ share: null });
    fireEvent.click(document.querySelector<HTMLElement>("[data-home-bar]")!);
    const draft = () =>
      document.querySelector<HTMLTextAreaElement>(
        "[data-talk-page] [data-composer] textarea",
      )!;
    await waitFor(() => expect(draft()).not.toBeNull());
    fireEvent.change(draft(), { target: { value: "keep my draft" } });
    fireEvent.click(
      document.querySelector<HTMLElement>(
        '[data-shell-side] [data-garden="t-moss"]',
      )!,
    );
    await waitFor(() => expect(tabShown("Moss")).toBe(true));
    surface.change({ share });
    await act(async () => links.front());
    await waitFor(() => expect(message().value).toBe(share.text));
    expect(gardenShown()).toBe(true);
    fireEvent.click(incoming().getByRole("button", { name: "Later" }));
    await closed();
    expect([draft().value, surface.asks]).toEqual(["keep my draft", []]);
  });

  test("Later keeps the share for the next foreground and Discard removes the unsent files", async () => {
    const { links, surface, daemon } = await mounted({
      platform: "ios",
      bubble: true,
      share: { ...share, files: [photo] },
    });
    await waitFor(() => expect(message().value).toBe(share.text));
    expect(document.querySelector("[data-tendy-bubble]")).toBeNull();
    fireEvent.click(incoming().getByRole("button", { name: "Later" }));
    await closed();
    expect([
      surface.asks,
      document.querySelector("[data-tendy-bubble]") !== null,
    ]).toEqual([[], true]);
    await act(async () => links.front());
    await waitFor(() => expect(message().value).toBe(share.text));
    fireEvent.click(incoming().getByRole("button", { name: "Discard" }));
    await closed();
    const shown = { id: SHARE_ID, index: 0, offset: 0, length: 3 };
    expect([
      surface.pieces,
      rpcBodies(daemon, "shares.begin"),
      rpcBodies(daemon, "shares.media"),
      surface.asks,
    ]).toEqual([[shown, shown], [], [], [{ kind: "ack", id: SHARE_ID }]]);
  });
});

test("a daemon without push credentials never leaves a phone reporting alerts are on", async () => {
  await mounted(
    { push: { kind: "fcm", token: "unregistered" } },
    {
      "phone.push": () =>
        failed(409, "invalid", "Push is not configured on the computer."),
    },
  );
  fireEvent.click(
    within(
      document.querySelector("[data-shell-side]") as HTMLElement,
    ).getByRole("button", { name: "Settings" }),
  );
  await waitFor(() =>
    expect(
      body().getByRole("region", { name: "This phone" }).textContent,
    ).toContain("Push is not configured on the computer."),
  );
});

describe("a design's scripts on this phone", () => {
  const seenOn = async (
    first: Partial<SurfaceRead>,
  ): Promise<readonly string[]> => {
    const fake = fakeWorld(FAKE_START);
    const { keep } = await paired(fake, {});
    const links = linksOver(fakeSurface(first));
    const seen: string[] = [];
    render(
      <PhoneApp
        visibility={fakeVisibility()}
        kept={keptInMemory(keep)}
        reach={{
          lines: fake.lines,
          crypto: fake.world.crypto,
          clock: fake.clock,
          unpack: null,
        }}
        ours={{ wire: WIRE_MARK, version: "0.1.1" }}
        named={{ name: "iPhone", device: "phone" }}
        links={links}
        clock={fake.clock}
        every={() => () => {}}
        garden={(client, reach) => {
          seen.push(reach.designScripts.kind);
          return gardenWith(NO_ALERTS)(client, reach);
        }}
      />,
    );
    await waitFor(() =>
      expect(document.querySelector('[role="tabpanel"]')).not.toBeNull(),
    );
    await waitFor(() => expect(seen.length).toBeGreaterThan(0));
    return seen;
  };

  test("on an iPhone they run as soon as the phone's native side has spoken, in the garden already drawn, with no restart; on Android they wait on the phone's own frames check", async () => {
    const iphone = await seenOn({ platform: "ios" });
    await waitFor(() => expect(iphone.at(-1)).toBe("run"));
    cleanup();
    const android = await seenOn({ platform: "android" });
    expect([iphone[0], iphone.at(-1), [...new Set(android)]]).toEqual([
      "held",
      "run",
      ["held", "checked"],
    ]);
  });
});
