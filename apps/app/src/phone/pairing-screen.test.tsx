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

import { answered, type Script } from "../../../../packages/client/src/fake";
import type { Client } from "../../../../packages/client/src/index";
import {
  memoryKeep,
  type MemoryKeep,
} from "../../../../packages/client/src/pairing";
import { sceneDaemon } from "../../../../packages/client/test-support/relay-scene";
import {
  BuildId,
  type DaemonHealth,
  type LiveLine,
} from "../../../../packages/protocol/src/index";
import {
  readPairingLink,
  type PhoneAsk,
} from "../../../../packages/protocol/src/phone";
import { routeIdOf } from "../../../../packages/protocol/src/relay";
import {
  WIRE_MARK,
  type WireOurs,
} from "../../../../packages/protocol/src/wire";
import type { Data } from "../../../../packages/view/src/index";
import {
  FIXTURE_NOW,
  fixture,
  fixtureBodies,
} from "../../../../packages/view/src/fake";
import { paletteHistoryOf } from "../../../../packages/view/src/palette-history";
import {
  FAKE_START,
  fakeWorld,
  manualClock,
  seqIds,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import { procedure, serve } from "../../../daemon/src/serve/index";
import { pulse } from "../../../daemon/src/serve/pulse";
import { PAIRING_TRIES } from "../../../daemon/src/phone/devices";
import {
  fingerprintOf,
  phone,
  phoneKeys,
  phoneTurnOf,
  type Phone,
} from "../../../daemon/src/phone/index";
import { relayHereIn } from "../../../daemon/src/phone/test-support/relay-here";
import { relayInProcess } from "../../../relay/test-support/recording";
import { NO_ALERTS } from "../asks/alerts";
import { revealInBrowser } from "../files/downloads";
import { GardenApp, HOME_OPENING } from "../garden-app";
import { everyOf } from "../kit/timers";
import type { GardenReach } from "../kit/offered";
import { NOWHERE } from "../shell/tabs";
import { fakeStored } from "../stored/fake";
import { RESTING_APPEARANCE } from "../../test-support/appearance";
import { pickingNothing } from "../../test-support/files";
import { answersBodies } from "../../test-support/pages";
import { heldScreens } from "../../test-support/screens";
import { fakeScroll } from "../../test-support/scroll";
import { memoryNotes } from "../../test-support/starts";
import { keptInMemory, pairingOn } from "../../test-support/kept";
import { fakeVisibility } from "../../test-support/visibility";
import { NO_CAMERA, type Camera } from "./camera";
import { NEARBY_EVERY_MS, NONE_FOUND_MS } from "./nearby";
import { PAIRED_BEAT_MS, PhoneApp, type Links } from "./phone-app";
import { SCAN_EVERY_MS } from "./pairing-screen";
import type { Nearby, NearbyComputer, Surface, SurfaceAsk } from "./surface";
import { NOTHING_REACHED } from "../../../daemon/src/phone/test-support/reach";

afterEach(cleanup);

const OURS: WireOurs = { wire: WIRE_MARK, version: "0.1.1" };

const SCRIPT: Script = {
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "boards.page": answersBodies(fixtureBodies()),
  "tendies.picks": () => answered({ entries: [], ladders: ["agents"] }),
  "palette.history": () => answered(paletteHistoryOf([])),
};

const garden = (client: Client, reach: GardenReach) => (
  <GardenApp
    practice={null}
    stashes={() => NOWHERE}
    stored={fakeStored()}
    starts={memoryNotes().notes}
    client={client}
    clock={manualClock(FIXTURE_NOW)}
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
    files={pickingNothing}
    reveal={revealInBrowser}
    alerts={NO_ALERTS}
    updates={null}
    overlay={null}
    screens={heldScreens("phone", "one")}
    reach={reach}
    platform="other"
  />
);

type FakeSurface = Surface & {
  asked(): readonly SurfaceAsk["kind"][];
  reads(): number;
  set(nearby: Nearby): void;
};

const nearbySurface = (first: Nearby): FakeSurface => {
  let nearby = first;
  let reads = 0;
  const asked: SurfaceAsk["kind"][] = [];
  return {
    piece: async () => "",
    onSending: () => () => {},
    read: async () => null,
    nearby: async () => {
      reads += 1;
      return nearby;
    },
    ask: async (ask) => {
      asked.push(ask.kind);
      return { kind: "done" };
    },
    asked: () => asked,
    reads: () => reads,
    set: (next) => {
      nearby = next;
    },
  };
};

const linksOf = (surface: Surface, camera: Camera): Links => ({
  take: async () => null,
  shown: () => () => {},
  surface,
  camera,
});

const mount = (
  fake: FakeWorld,
  keep: MemoryKeep,
  surface: Surface,
  camera: Camera,
  device: "phone" | "iPad" = "phone",
) =>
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
      ours={OURS}
      named={{ name: device === "phone" ? "iPhone" : "iPad", device }}
      links={linksOf(surface, camera)}
      clock={fake.clock}
      every={everyOf(fake.clock)}
      garden={garden}
    />,
  );

const body = () => within(document.body);

const heading = (): string | null =>
  body().queryByRole("heading", { level: 1 })?.textContent ?? null;

const card = (): string | null =>
  document
    .querySelector("[data-phone-card]")
    ?.getAttribute("data-phone-card") ?? null;

const gardenShown = () =>
  body().queryByRole("tabpanel", { name: "Home" }) !== null;

const pairedTo = (keep: MemoryKeep): string | null => {
  const read = pairingOn(keep);
  return read.kind === "kept" ? read.pairing.device : null;
};

const searching = (...computers: NearbyComputer[]): Nearby => ({
  kind: "searching",
  computers,
});

const RELAY = "https://relay.test";
const APP = "the-app-credential";
const FOLDER = "/daemon/phone";
const EMPTY: Data = {
  roles: [],
  tendies: [],
  asks: [],
  answered: [],
  drawn: [],
  pages: [],
  threads: [],
  waiting: [],
  machines: [],
  listenerSwitches: [],
  repositories: [],
  descriptions: [],
  views: [],
  appearances: [],
  homesAway: [],
  moves: [],
  machineRoles: [],
  snoozes: [],
  backyards: [],
};
const HEALTH: DaemonHealth = {
  status: "ready",
  instance: "instance-1",
  build: BuildId.spelled("0.1.1+pairing-screen"),
  startedAt: "2026-11-23T09:00:00.000Z",
};
const STAND: LiveLine = {
  kind: "stand",
  epoch: "e-1",
  n: 0,
  page: { rows: [], older: null, newer: null },
  open: [],
  queued: [],
};

type Computer = {
  readonly fake: FakeWorld;
  readonly owner: Phone;
  readonly found: NearbyComputer;
  code(): Promise<string>;
  ask(): Promise<PhoneAsk>;
};

const computerOn = async (): Promise<Computer> => {
  const fake = fakeWorld(FAKE_START);
  relayInProcess(fake.lines, RELAY, {
    clock: fake.clock,
    random: fake.world.random,
    crypto: fake.world.crypto,
  });
  const front = serve({
    clock: { monotonic: () => 0 },
    drew: () => {},
    held: (_name, work) => work(),
    holds: async () => ({
      kind: "whole",
      status: 403,
      headers: [],
      body: new Uint8Array(),
    }),
    health: HEALTH,
    app: APP,
    holder: () => null,
    procedures: [procedure("tendies.list", "app", async () => [])],
    mcp: {
      coming: () => null,
      list: async () => [],
      call: async () =>
        ({
          kind: "refused",
          refusal: { kind: { kind: "invalid" }, why: "no tools" },
        }) as never,
    },
    data: () => EMPTY,
    startingBoards: () => [],
    live: () => ({
      kind: "follows",
      lines: (async function* () {
        yield STAND;
      })(),
    }),
    terminal: () => ({ kind: "refused", error: "invalid", why: "no terminal" }),
    pulse: pulse(),
    closing: new AbortController().signal,
  });
  const owner = phone({
    world: fake.world,
    folder: FOLDER,
    serve: front,
    app: APP,
    reach: NOTHING_REACHED,
    relayHere: relayHereIn(fake.world.processes),
    changed: () => {},
    report: () => {},
  });
  await owner.turn(phoneTurnOf("on", RELAY, "off"));
  await waitFor(() => expect(owner.state().kind).toBe("up"));
  const keys = await phoneKeys(fake.world, FOLDER);
  const found: NearbyComputer = {
    name: "Studio desk",
    relay: RELAY,
    route: await routeIdOf(fake.world.crypto, keys.signing.public),
    seal: await fingerprintOf(fake.world, keys),
    code: true,
  };
  return {
    fake,
    owner,
    found,
    code: async () => {
      const started = await owner.pair();
      if (started.kind !== "read") throw new Error("the computer made no code");
      return readPairingLink(started.answer.link)!.code;
    },
    ask: async () => {
      let ask: PhoneAsk | null = null;
      await waitFor(async () => {
        ask = (await owner.shown()).ask;
        expect(ask).not.toBeNull();
      });
      return ask!;
    },
  };
};

const ELSEWHERE: NearbyComputer = {
  name: "Kitchen laptop",
  relay: "https://relay.elsewhere.test",
  route: "zyxwvutsrqponmlkjihgfedcba",
  seal: "765432zyxwvutsrqponmlkjihgfedcba",
  code: false,
};

type Fed = Camera & { feed(text: string): void; stopped(): number };

const fedCamera = (): Fed => {
  const queue: string[] = [];
  let stopped = 0;
  return {
    open: async () => ({
      kind: "open",
      watching: {
        show: () => {},
        seen: () => queue.shift() ?? null,
        stop: () => void (stopped += 1),
      },
    }),
    feed: (text) => void queue.push(text),
    stopped: () => stopped,
  };
};

const scanned = async (
  fake: FakeWorld,
  camera: Fed,
  text: string,
): Promise<void> => {
  camera.feed(text);
  await act(async () => fake.clock.advance(SCAN_EVERY_MS));
};

const asked = (): Element | null =>
  document.querySelector("[data-phone-asked]");

const boxes = (): HTMLInputElement[] => [
  ...document.querySelectorAll<HTMLInputElement>(
    "[data-phone-code-boxes] input",
  ),
];

const pasted = (said: string): void =>
  void fireEvent.paste(boxes()[0]!, { clipboardData: { getData: () => said } });

describe("finding the computer on the Wi-Fi", () => {
  test("the search starts the moment the screen shows, polls while it shows, and lists the computers that answer", async () => {
    const fake = fakeWorld(FAKE_START);
    const surface = nearbySurface(searching());
    mount(fake, memoryKeep(), surface, NO_CAMERA);
    await waitFor(() => expect(surface.reads()).toBe(1));
    expect([
      heading(),
      document.querySelector("[data-phone-looking]")?.textContent,
      body().getByText("Open Tend on the computer, on the same Wi-Fi.") !==
        null,
    ]).toEqual(["Let's find your computer.", "Looking on this Wi-Fi…", true]);
    surface.set(
      searching(
        {
          ...ELSEWHERE,
          name: "Studio desk",
          route: "abcdefghijklmnopqrstuvwxyz",
          code: true,
        },
        ELSEWHERE,
      ),
    );
    await act(async () => fake.clock.advance(NEARBY_EVERY_MS));
    await waitFor(() => expect(heading()).toBe("I found these computers."));
    expect([
      body()
        .getAllByRole("button", { name: /Tend · on this Wi-Fi/ })
        .map((row) => row.textContent),
      body().getByText("Not yours? Scan or type the code from it.") !== null,
      surface.reads(),
    ]).toEqual([
      [
        "⌘Studio deskTend · on this Wi-Fi",
        "⌘Kitchen laptopTend · on this Wi-Fi",
      ],
      true,
      2,
    ]);
  });

  test("with nothing found after a few seconds it says so and leads with scanning, and the list comes back when a computer answers", async () => {
    const fake = fakeWorld(FAKE_START);
    const surface = nearbySurface(searching());
    mount(fake, memoryKeep(), surface, NO_CAMERA);
    await waitFor(() => expect(surface.reads()).toBe(1));
    await act(async () => fake.clock.advance(NONE_FOUND_MS));
    expect([
      heading(),
      body().getByText(
        "Join the computer's Wi-Fi, or scan the code: scanning works from any network.",
      ) !== null,
      body()
        .getAllByRole("button")
        .map((press) => press.textContent),
    ]).toEqual([
      "I can't find your computer on this Wi-Fi.",
      true,
      ["Scan the code", "Type a code"],
    ]);
    surface.set(searching(ELSEWHERE));
    await act(async () => fake.clock.advance(NEARBY_EVERY_MS));
    await waitFor(() => expect(heading()).toBe("I found these computers."));
  });

  test("a phone kept off the local network says so plainly at once and offers scanning and typing", async () => {
    const fake = fakeWorld(FAKE_START);
    mount(fake, memoryKeep(), nearbySurface({ kind: "denied" }), NO_CAMERA);
    await waitFor(() =>
      expect(heading()).toBe("I'm not allowed to look on this Wi-Fi."),
    );
    expect(
      body()
        .getAllByRole("button")
        .map((press) => press.textContent),
    ).toEqual(["Scan the code", "Type a code"]);
  });

  test("a search that fails is said with why, and never as a computer that is not there", async () => {
    const fake = fakeWorld(FAKE_START);
    mount(
      fake,
      memoryKeep(),
      {
        ...nearbySurface(searching()),
        nearby: () => Promise.reject(new Error("the list could not be read")),
      },
      NO_CAMERA,
    );
    await waitFor(() =>
      expect(heading()).toBe("I couldn't look for your computer."),
    );
    await act(async () => fake.clock.advance(NONE_FOUND_MS));
    expect([
      heading(),
      body().queryByText(
        "The list could not be read. Scan the code or type it instead.",
      ) !== null,
      body()
        .getAllByRole("button")
        .map((press) => press.textContent),
    ]).toEqual([
      "I couldn't look for your computer.",
      true,
      ["Scan the code", "Type a code"],
    ]);
  });

  test("the search stops when the screen goes", async () => {
    const fake = fakeWorld(FAKE_START);
    const surface = nearbySurface(searching());
    const { unmount } = mount(fake, memoryKeep(), surface, NO_CAMERA);
    await waitFor(() => expect(surface.reads()).toBe(1));
    unmount();
    expect(surface.asked()).toEqual(["stopNearby"]);
  });
});

describe("pairing with a computer from the list", () => {
  test("tapping it shows the number both screens show in the one spoken status; Yes here and Pair on the computer pair, say so for a moment, open Home on the line that paired, and stop the search", async () => {
    const computer = await computerOn();
    const { fake } = computer;
    const keep = memoryKeep();
    const surface = nearbySurface(searching(computer.found));
    mount(fake, keep, surface, NO_CAMERA);
    const before = fake.lines.dialed().length;
    fireEvent.click(
      await waitFor(() => body().getByRole("button", { name: /Studio desk/ })),
    );
    const spoken = asked();
    expect([spoken?.textContent, document.activeElement?.textContent]).toEqual([
      "Asking Studio desk…",
      "Does your computer show this number?",
    ]);
    const ask = await computer.ask();
    await waitFor(() =>
      expect(asked()?.textContent).toBe(
        `${ask.number.slice(0, 3)} ${ask.number.slice(3)}`,
      ),
    );
    expect([
      asked() === spoken,
      heading(),
      document.querySelector("[data-phone-card] p:not([role])")?.textContent,
      ask.name,
    ]).toEqual([
      true,
      "Does your computer show this number?",
      "If it does, press Pair on Studio desk and Yes here.",
      "iPhone",
    ]);
    fireEvent.click(body().getByRole("button", { name: "Yes" }));
    expect(
      body()
        .getAllByRole("status")
        .map((status) => status.textContent),
    ).toEqual([
      `${ask.number.slice(0, 3)} ${ask.number.slice(3)}`,
      "Waiting for Pair on Studio desk…",
    ]);
    await act(async () => void (await computer.owner.approve(ask.id)));
    await waitFor(() => {
      expect(heading()).toBe("Paired! This phone reaches Studio desk.");
      expect(body().getByRole("status").textContent).toBe("Opening Home…");
      expect(surface.asked()).toEqual(["clear", "stopNearby"]);
    });
    await act(async () => fake.clock.advance(PAIRED_BEAT_MS));
    await waitFor(() => expect(card()).toBeNull());
    expect([
      pairedTo(keep) !== null,
      fake.lines.dialed().length - before,
    ]).toEqual([true, 1]);
    await computer.owner.stop();
  });

  test("a computer that lets the phone in by itself pairs nothing until the person says on the phone that the numbers match, and Cancel then keeps nothing", async () => {
    const computer = await computerOn();
    const keep = memoryKeep();
    mount(
      computer.fake,
      keep,
      nearbySurface(searching(computer.found)),
      NO_CAMERA,
    );
    fireEvent.click(
      await waitFor(() => body().getByRole("button", { name: /Studio desk/ })),
    );
    const ask = await computer.ask();
    await act(async () => void (await computer.owner.approve(ask.id)));
    await act(async () => computer.fake.clock.advance(PAIRED_BEAT_MS));
    expect([
      heading(),
      body().getByRole("button", { name: "Yes" }) !== null,
      keep.text(),
    ]).toEqual(["Does your computer show this number?", true, null]);
    fireEvent.click(body().getByRole("button", { name: "Cancel" }));
    await act(async () => computer.fake.clock.advance(PAIRED_BEAT_MS));
    expect([heading(), keep.text()]).toEqual([
      "I found these computers.",
      null,
    ]);
    await computer.owner.stop();
  });

  test("Yes pressed after the computer let the phone in pairs at once", async () => {
    const computer = await computerOn();
    const keep = memoryKeep();
    mount(
      computer.fake,
      keep,
      nearbySurface(searching(computer.found)),
      NO_CAMERA,
    );
    fireEvent.click(
      await waitFor(() => body().getByRole("button", { name: /Studio desk/ })),
    );
    const ask = await computer.ask();
    await act(async () => void (await computer.owner.approve(ask.id)));
    fireEvent.click(
      await waitFor(() => body().getByRole("button", { name: "Yes" })),
    );
    await waitFor(() => {
      expect(heading()).toBe("Paired! This phone reaches Studio desk.");
      expect(document.activeElement).toBe(
        body().getByRole("heading", { level: 1 }),
      );
    });
    expect(pairedTo(keep)).not.toBeNull();
    await computer.owner.stop();
  });

  test("“Not this phone” on the computer is said plainly, back at the list, and nothing is kept", async () => {
    const computer = await computerOn();
    const keep = memoryKeep();
    mount(
      computer.fake,
      keep,
      nearbySurface(searching(computer.found)),
      NO_CAMERA,
    );
    fireEvent.click(
      await waitFor(() => body().getByRole("button", { name: /Studio desk/ })),
    );
    await act(
      async () =>
        void (await computer.owner.decline((await computer.ask()).id)),
    );
    await waitFor(() =>
      expect(body().queryByRole("alert")?.textContent).toBe(
        "The computer turned this phone away. Pick your computer to ask again.",
      ),
    );
    expect([heading(), keep.text()]).toEqual([
      "I found these computers.",
      null,
    ]);
    await computer.owner.stop();
  });

  test("Cancel takes the ask back and returns to the list", async () => {
    const computer = await computerOn();
    mount(
      computer.fake,
      memoryKeep(),
      nearbySurface(searching(computer.found)),
      NO_CAMERA,
    );
    fireEvent.click(
      await waitFor(() => body().getByRole("button", { name: /Studio desk/ })),
    );
    await computer.ask();
    fireEvent.click(body().getByRole("button", { name: "Cancel" }));
    expect([heading(), body().queryByRole("alert")]).toEqual([
      "I found these computers.",
      null,
    ]);
    await waitFor(async () =>
      expect((await computer.owner.shown()).ask).toBeNull(),
    );
    await computer.owner.stop();
  });
});

describe("scanning the code on the computer", () => {
  test("a Tend code found by the camera pairs straight away, with one dial and no sheet to confirm; any other code is passed over", async () => {
    const fake = fakeWorld(FAKE_START);
    const daemon = await sceneDaemon(
      fake,
      { reachable: true, script: SCRIPT, stream: [fixture()], live: [] },
      [],
    );
    const camera = fedCamera();
    const keep = memoryKeep();
    mount(fake, keep, nearbySurface(searching()), camera);
    await act(async () => {
      fireEvent.click(body().getByRole("button", { name: "Scan" }));
    });
    expect(document.querySelector("[data-phone-camera] video")).not.toBeNull();
    await scanned(fake, camera, "https://example.com/menu");
    expect([heading(), fake.lines.dialed()]).toEqual([
      "Point me at the code on the computer.",
      [],
    ]);
    // Keep the intermediate view observable until the scanner assertions finish.
    daemon.quiet("proof");
    await scanned(fake, camera, daemon.link);
    await waitFor(() => expect(heading()).toBe("Found it!"));
    expect([
      document.querySelector('[data-phone-finder="got"]') !== null,
      document.querySelector("[data-phone-camera]")?.textContent,
    ]).toEqual([true, "relay.test"]);
    await waitFor(() => expect(daemon.held()).toBe(1));
    await act(async () => daemon.quiet(null));
    await waitFor(() => {
      expect(heading()).toBe("Paired! This phone reaches relay.test.");
      expect(camera.stopped()).toBe(1);
    });
    expect(document.querySelector("[data-phone-offer]")).toBeNull();
    await act(async () => fake.clock.advance(PAIRED_BEAT_MS));
    await waitFor(() => expect(gardenShown()).toBe(true));
    expect([pairedTo(keep), fake.lines.dialed().length]).toEqual(["d-2", 1]);
  });

  test("a code that cannot be read at all is said, and the scanner does not go on in silence", async () => {
    const fake = fakeWorld(FAKE_START);
    const camera = fedCamera();
    mount(fake, memoryKeep(), nearbySurface(searching()), camera);
    await act(async () => {
      fireEvent.click(body().getByRole("button", { name: "Scan" }));
    });
    const canParse = Object.getOwnPropertyDescriptor(URL, "canParse")!;
    Reflect.deleteProperty(URL, "canParse");
    try {
      await scanned(
        fake,
        camera,
        "tend://pair?relay=https%3A%2F%2Frelay.test&route=r&code=ABCD2345&seal=s",
      );
    } finally {
      Object.defineProperty(URL, "canParse", canParse);
    }
    expect(body().getByRole("alert").textContent).toStartWith(
      "This phone could not read that link: ",
    );
    expect(fake.lines.dialed()).toEqual([]);
  });

  test("a refused camera is said plainly and offers typing the code instead", async () => {
    const fake = fakeWorld(FAKE_START);
    mount(fake, memoryKeep(), nearbySurface(searching()), {
      open: async () => ({ kind: "refused" }),
    });
    fireEvent.click(body().getByRole("button", { name: "Scan" }));
    await waitFor(() =>
      expect(body().queryByRole("alert")?.textContent).toBe(
        "Tend may not use this phone's camera. Type the code instead, or allow the camera for Tend in this phone's Settings.",
      ),
    );
    fireEvent.click(body().getByRole("button", { name: "Type a code" }));
    expect(heading()).toBe("What's the code on the computer?");
  });

  test("no camera here is said plainly", async () => {
    const fake = fakeWorld(FAKE_START);
    mount(fake, memoryKeep(), nearbySurface(searching()), NO_CAMERA, "iPad");
    fireEvent.click(body().getByRole("button", { name: "Scan" }));
    await waitFor(() =>
      expect(body().queryByRole("alert")?.textContent).toBe(
        "This iPad's camera cannot be used here. Type the code instead.",
      ),
    );
  });
});

describe("typing the code from the computer", () => {
  test("each letter moves on to the next box, a pasted code fills them all in any case and spacing, and a whole code is sent at once to the computer with a live code only", async () => {
    const computer = await computerOn();
    const { fake } = computer;
    const code = await computer.code();
    const keep = memoryKeep();
    mount(
      fake,
      keep,
      nearbySurface(searching(computer.found, ELSEWHERE)),
      NO_CAMERA,
    );
    await waitFor(() => expect(heading()).toBe("I found these computers."));
    fireEvent.click(body().getByRole("button", { name: "Type a code" }));
    expect([
      heading(),
      body().getByText("Found Studio desk") !== null,
      boxes().length,
    ]).toEqual(["What's the code on the computer?", true, 8]);
    fireEvent.change(boxes()[0]!, { target: { value: "k" } });
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("aria-label")).toBe(
        "Letter 2 of 8",
      ),
    );
    expect(boxes()[0]!.value).toBe("K");
    pasted(`${code.slice(0, 4).toLowerCase()}-${code.slice(4)}`);
    expect([
      boxes()
        .map((box) => box.value)
        .join(""),
      body().getByRole("status").textContent,
    ]).toEqual([code, "Pairing…"]);
    await waitFor(() =>
      expect(heading()).toBe("Paired! This phone reaches Studio desk."),
    );
    expect([
      pairedTo(keep) !== null,
      fake.lines.dialed().every((url) => url.startsWith("wss://relay.test/")),
    ]).toEqual([true, true]);
    await computer.owner.stop();
  });

  test("a wrong code keeps the boxes filled and says so", async () => {
    const computer = await computerOn();
    const code = await computer.code();
    const wrong = code === "AAAAAAAA" ? "BBBBBBBB" : "AAAAAAAA";
    const keep = memoryKeep();
    mount(
      computer.fake,
      keep,
      nearbySurface(searching(computer.found)),
      NO_CAMERA,
    );
    await waitFor(() => expect(heading()).toBe("I found these computers."));
    fireEvent.click(body().getByRole("button", { name: "Type a code" }));
    pasted(`${wrong.slice(0, 4)} ${wrong.slice(4)}`);
    await waitFor(() =>
      expect(body().queryByRole("alert")?.textContent).toBe(
        "Hmm, that's not the code the computer shows.",
      ),
    );
    expect([
      boxes()
        .map((box) => box.value)
        .join(""),
      boxes().every((box) => box.getAttribute("aria-invalid") === "true"),
      keep.text(),
    ]).toEqual([wrong, true, null]);
    await computer.owner.stop();
  });

  test("a code whose tries are spent is not called a typo when typed right: the phone says to make a new code on the computer", async () => {
    const computer = await computerOn();
    const code = await computer.code();
    const wrong = code === "AAAAAAAA" ? "BBBBBBBB" : "AAAAAAAA";
    mount(
      computer.fake,
      memoryKeep(),
      nearbySurface(searching(computer.found)),
      NO_CAMERA,
    );
    await waitFor(() => expect(heading()).toBe("I found these computers."));
    fireEvent.click(body().getByRole("button", { name: "Type a code" }));
    for (let tried = 0; tried < PAIRING_TRIES; tried++) {
      pasted(wrong);
      await waitFor(() =>
        expect(body().queryByRole("alert")?.textContent).toBe(
          "Hmm, that's not the code the computer shows.",
        ),
      );
    }
    pasted(code);
    await waitFor(() =>
      expect(body().queryByRole("alert")?.textContent).toBe(
        "The computer refused the pairing: this pairing code no longer works. On the computer, open Settings, then Phone and relay, find the computer's name, make a new pairing code, and type it.",
      ),
    );
    expect(
      boxes().some((box) => box.getAttribute("aria-invalid") === "true"),
    ).toBe(false);
    await computer.owner.stop();
  });

  test("every computer with a live code is tried in turn: one that cannot be reached is passed over for the next", async () => {
    const computer = await computerOn();
    const code = await computer.code();
    const keep = memoryKeep();
    mount(
      computer.fake,
      keep,
      nearbySurface(searching({ ...ELSEWHERE, code: true }, computer.found)),
      NO_CAMERA,
    );
    await waitFor(() => expect(heading()).toBe("I found these computers."));
    fireEvent.click(body().getByRole("button", { name: "Type a code" }));
    pasted(code);
    await waitFor(() =>
      expect(heading()).toBe("Paired! This phone reaches Studio desk."),
    );
    expect(pairedTo(keep) !== null).toBe(true);
    await computer.owner.stop();
  });

  test("when no computer takes the code, the wrong code is what is said, even if another could not be reached", async () => {
    const computer = await computerOn();
    const code = await computer.code();
    const wrong = code === "AAAAAAAA" ? "BBBBBBBB" : "AAAAAAAA";
    mount(
      computer.fake,
      memoryKeep(),
      nearbySurface(searching(computer.found, { ...ELSEWHERE, code: true })),
      NO_CAMERA,
    );
    await waitFor(() => expect(heading()).toBe("I found these computers."));
    fireEvent.click(body().getByRole("button", { name: "Type a code" }));
    pasted(wrong);
    await waitFor(() =>
      expect(body().queryByRole("alert")?.textContent).toBe(
        "Hmm, that's not the code the computer shows.",
      ),
    );
    expect(
      computer.fake.lines
        .dialed()
        .some((url) => url.startsWith("wss://relay.elsewhere.test/")),
    ).toBe(true);
    await computer.owner.stop();
  });

  test("with no computer showing a code nearby, nothing is sent and scanning is offered", async () => {
    const fake = fakeWorld(FAKE_START);
    mount(fake, memoryKeep(), nearbySurface(searching(ELSEWHERE)), NO_CAMERA);
    await waitFor(() => expect(heading()).toBe("I found these computers."));
    fireEvent.click(body().getByRole("button", { name: "Type a code" }));
    pasted("K7QM WX3D");
    expect([
      body().getByRole("alert").textContent,
      body().getByRole("button", { name: "Scan instead" }) !== null,
      fake.lines.dialed(),
    ]).toEqual([
      "No computer on this Wi-Fi is showing a code. Make one on the computer in Settings, then Phone and relay, or scan it instead.",
      true,
      [],
    ]);
  });
});
