import { connectedProgram, providerReply } from "../../test-support/providers";
import "../../test-support/dom";
import { TURNS_AT_ONCE } from "../../test-support/garden-app-harness";

import { afterEach, describe, expect, test } from "bun:test";
import { useEffect, useState, type ReactNode } from "react";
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
  wireLines,
  type Script,
} from "../../../../packages/client/src/fake";
import type { Client } from "../../../../packages/client/src/index";
import {
  keepPairing,
  memoryKeep,
  PAIRING_LINK_MAX_BYTES,
  UNPAIR_MS,
  type MemoryKeep,
} from "../../../../packages/client/src/pairing";
import { rungOf, STEADY_MS } from "../../../../packages/client/src/relay";
import {
  CODE,
  sceneDaemon,
  type SceneDaemon,
} from "../../../../packages/client/test-support/relay-scene";
import {
  WIRE_MARK,
  type WireOurs,
} from "../../../../packages/protocol/src/wire";
import {
  FIXTURE_NOW,
  fixture,
  fixtureBodies,
} from "../../../../packages/view/src/fake";
import {
  phoneWordsFor,
  REPLACES,
} from "../../../../packages/view/src/phone-line";

import { paletteHistoryOf } from "../../../../packages/view/src/palette-history";
import {
  FAKE_START,
  fakeWorld,
  manualClock,
  seqIds,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import type {
  Clock,
  StoppableLines,
} from "../../../../packages/world/src/index";
import { NO_ALERTS } from "../asks/alerts";
import { draftsKey, type Stashes } from "../composer/stash";
import type { Outbox } from "../conversation/outbox";
import { holdLive } from "../conversation/use-live";
import { useOutbox } from "../conversation/use-outbox";
import { revealInBrowser } from "../files/downloads";
import { GardenApp, HOME_OPENING } from "../garden-app";
import { NOWHERE } from "../shell/tabs";
import { RESTING_APPEARANCE } from "../../test-support/appearance";
import { pickingNothing } from "../../test-support/files";
import { answersBodies } from "../../test-support/pages";
import { heldScreens } from "../../test-support/screens";
import { fakeScroll } from "../../test-support/scroll";
import { WAITS_THERE } from "../start/opening";
import { PhoneApp, type Links } from "./phone-app";
import { relayReach, WINDOW_REACH, type GardenReach } from "../kit/offered";
import { ThisPhoneSection } from "./this-phone";
import {
  drawnSettingsReached,
  settingsData,
} from "../../test-support/settings-page";
import { AT_THE_TOP } from "../descriptions/settings-port";
import { fakeClient } from "../../../../packages/client/src/fake";
import {
  isRecord,
  SayId,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { PHONE_REVOKED } from "../../../../packages/protocol/src/phone";
import type { Data } from "../../../../packages/view/src/index";
import { pageFor, PHONE_SHOWN, shownIn, startOf, WINDOW_SHOWN } from "./start";
import { devPhoneShell } from "./dev-shell";
import {
  NO_SURFACE,
  type Asked as SurfaceAnswer,
  type Surface,
  type SurfaceAsk,
} from "./surface";
import {
  KEEPS_AFTER_MS,
  memoryLast,
  type LastSeen,
  type Seen,
} from "./last-seen";
import { NO_CAMERA } from "./camera";
import type { Shell } from "../shell-bridge";
import { keptInMemory, pairingOn } from "../../test-support/kept";
import { fakeVisibility } from "../../test-support/visibility";
import { memoryNotes } from "../../test-support/starts";
import { fakeStored } from "../stored/fake";

afterEach(cleanup);

const PHONE_WORDS = phoneWordsFor("phone");
const BEHIND = PHONE_WORDS.line({ kind: "stopped" }, true, 0)!.shown;
const { staysListed: STAYS_LISTED, unconfirmed: UNCONFIRMED } = PHONE_WORDS;

const OURS: WireOurs = { wire: WIRE_MARK, version: "0.1.1" };

const SCRIPT: Script = {
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "boards.page": answersBodies(fixtureBodies()),
  "tendy.options": () => providerReply({ entries: [connectedProgram] }),
  "palette.history": () => answered(paletteHistoryOf([])),
  "tendies.say": () => answered({ kind: "done", done: { said: true } }),
  "phone.unpair": () => answered({ kind: "done", done: { unpaired: "d-1" } }),
};

type FakeLinks = Links & { hand(link: string): void; front(): void };

const fakeLinks = (): FakeLinks => {
  let held: string | null = null;
  const shown = new Set<() => void>();
  return {
    take: async () => {
      const taken = held;
      held = null;
      return taken;
    },
    shown: (again) => {
      shown.add(again);
      return () => shown.delete(again);
    },
    hand: (link) => {
      held = link;
    },
    front: () => shown.forEach((again) => again()),
    surface: NO_SURFACE,
    camera: NO_CAMERA,
  };
};

const androidSurface = (
  asks: SurfaceAsk[],
  answer: SurfaceAnswer = { kind: "done" },
): Surface => ({
  ...NO_SURFACE,
  read: async () => ({
    platform: "android",
    push: { kind: "off" },
    pin: null,
    bubble: false,
    open: null,
    share: null,
    talk: null,
    assistant: "unavailable",
    update: true,
  }),
  ask: async (ask) => {
    asks.push(ask);
    return answer;
  },
});

const nowhere = () => NOWHERE;

const PHONE_LINKS: Links = {
  take: async () => null,
  shown: () => () => {},
  surface: NO_SURFACE,
  camera: NO_CAMERA,
};

const gardenKeeping =
  (stashes: Stashes, clock: () => Clock = () => manualClock(FIXTURE_NOW)) =>
  (client: Client, reach: GardenReach) => (
    <GardenApp
      practice={null}
      stashes={stashes}
      stored={fakeStored()}
      starts={memoryNotes().notes}
      client={client}
      clock={clock()}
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

const garden = gardenKeeping(nowhere);

const gardenOnOneClock = () => {
  const clock = manualClock(FAKE_START);
  return gardenKeeping(nowhere, () => clock);
};

type Mounted = {
  readonly fake: FakeWorld;
  readonly daemon: SceneDaemon;
  readonly keep: MemoryKeep;
  readonly links: FakeLinks;
};

const mounted = async (
  paired: boolean,
  ours: WireOurs = OURS,
  surface: Surface = NO_SURFACE,
  drawn: (client: Client, reach: GardenReach) => ReactNode = garden,
  last: LastSeen = memoryLast(null),
  answering = true,
  stream: readonly Data[] = [fixture()],
): Promise<Mounted> => {
  const fake = fakeWorld(FAKE_START);
  const daemon = await sceneDaemon(
    fake,
    { reachable: answering, script: SCRIPT, stream, live: [] },
    [],
  );
  const keep = memoryKeep();
  if (paired)
    keepPairing(keep, { ...daemon.sealed, device: "d-1", name: "iPhone" });
  const links = { ...fakeLinks(), surface };
  render(
    <PhoneApp
      visibility={fakeVisibility()}
      kept={keptInMemory(keep, last)}
      reach={{
        lines: fake.lines,
        crypto: fake.world.crypto,
        clock: fake.clock,
        unpack: null,
      }}
      ours={ours}
      named={{ name: "iPhone", device: "phone" }}
      links={links}
      clock={fake.clock}
      every={() => () => {}}
      garden={drawn}
    />,
  );
  return { fake, daemon, keep, links };
};

const body = () => within(document.body);

const keptOf = (keep: MemoryKeep) => {
  const read = pairingOn(keep);
  return read.kind === "kept" ? read.pairing : null;
};

const tooLong = (link: string): string =>
  `${link}&pad=${"a".repeat(PAIRING_LINK_MAX_BYTES)}`;

const NOT_A_LINK =
  "tend://pair?relay=https%3A%2F%2Frelay.test&route=short&code=ABCD2345&seal=x";

const offer = () => {
  const sheet = document.querySelector<HTMLElement>("[data-phone-offer]");
  return sheet === null ? null : within(sheet);
};

const gardenShown = () =>
  body().queryByRole("tabpanel", { name: "Home" }) !== null;

const pairPressed = async (): Promise<void> => {
  await waitFor(() =>
    expect(
      offer()?.queryByRole("button", { name: "Pair with the computer" }),
    ).not.toBeNull(),
  );
  fireEvent.click(
    offer()!.getByRole("button", { name: "Pair with the computer" }),
  );
};

const arrives = (links: FakeLinks, link: string): void => {
  links.hand(link);
  act(() => links.front());
};

const pairingHeading = () =>
  body().queryByRole("heading", { level: 1 })?.textContent ?? null;

const LOOKING = "Let's find your computer.";

const forgetConfirmed = (): void => {
  fireEvent.click(body().getByRole("button", { name: "Forget this pairing" }));
  fireEvent.click(
    within(body().getByRole("alertdialog")).getByRole("button", {
      name: "Forget pairing",
    }),
  );
};

describe("the phone with no pairing", () => {
  test("shows one card that looks for the computer, with scanning and typing beside it and no field for a link; nothing is dialled", async () => {
    const { fake } = await mounted(false);
    expect([
      pairingHeading(),
      body()
        .getAllByRole("button")
        .map((press) => press.textContent),
      body().queryByRole("textbox"),
      fake.lines.dialed(),
    ]).toEqual([LOOKING, ["Scan", "Type a code"], null, []]);
  });

  test("a link that arrives is offered with its code and its relay's host, and nothing is dialled before the press", async () => {
    const { fake, daemon, keep, links } = await mounted(false);
    links.hand(daemon.link);
    act(() => links.front());
    await waitFor(() => expect(offer()).not.toBeNull());
    expect([
      offer()?.getByRole("heading").textContent,
      offer()?.getByText(CODE).getAttribute("data-phone-code"),
      offer()?.getByRole("status").textContent,
      fake.lines.dialed(),
      keep.text(),
    ]).toEqual([
      "A pairing link arrived",
      "",
      "It pairs this phone with the computer that shows this code, through relay.test. If the computer is not showing this code, close this.",
      [],
      null,
    ]);
    expect(pairingHeading()).toBe(LOOKING);
  });

  test("the pairing screen carries the wordmark with the sprout T, and Tendy peeks over its one card", async () => {
    await mounted(false);
    const logo = document.querySelector(
      '[data-phone-pairing] header [data-wordmark][data-glyph-at="initial"]',
    );
    expect(logo?.querySelector("[aria-hidden]")?.textContent).toBe("end");
    expect(logo?.querySelector(".sr-only")?.textContent).toBe("Tend");
    expect(logo?.querySelector("svg path")).not.toBeNull();
    expect([
      document.querySelectorAll("[data-phone-card]").length,
      document
        .querySelector('[data-phone-pairing] img[alt=""]')
        ?.getAttribute("src")
        ?.includes("tendy-peek"),
    ]).toEqual([1, true]);
  });

  test("a link that arrives is a dialog named by its title that takes the focus, and Escape closes it like Close and hands the focus back", async () => {
    const { fake, daemon, keep, links } = await mounted(false);
    const field = body().getByRole("button", { name: "Scan" });
    field.focus();
    links.hand(daemon.link);
    act(() => links.front());
    const dialog = await waitFor(() => {
      const arrived = body().getByRole("dialog", {
        name: "A pairing link arrived",
      });
      expect(document.activeElement).toBe(arrived);
      return arrived;
    });
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect([
      offer(),
      fake.lines.dialed(),
      keep.text(),
      document.activeElement === field,
    ]).toEqual([null, [], null, true]);
  });

  test("closing a link that arrived dials nothing and keeps nothing", async () => {
    const { fake, daemon, keep, links } = await mounted(false);
    links.hand(daemon.link);
    act(() => links.front());
    await waitFor(() => expect(offer()).not.toBeNull());
    fireEvent.click(offer()!.getByRole("button", { name: "Close" }));
    expect([
      offer(),
      fake.lines.dialed(),
      keep.text(),
      body().queryByRole("status"),
    ]).toEqual([null, [], null, null]);
  });

  test("a link that arrives pairs on “Pair with the computer”, keeps the pairing, and the garden opens", async () => {
    const { daemon, keep, links } = await mounted(false);
    links.hand(daemon.link);
    act(() => links.front());
    await pairPressed();
    await waitFor(() => expect(gardenShown()).toBe(true));
    expect([
      keptOf(keep)?.name,
      document.querySelector("[data-phone-pairing]"),
    ]).toEqual(["iPhone", null]);
  });

  test("a link the app was started by is offered over the pairing screen, and pairs only on the press", async () => {
    const fake = fakeWorld(FAKE_START);
    const daemon = await sceneDaemon(
      fake,
      { reachable: true, script: SCRIPT, stream: [fixture()], live: [] },
      [],
    );
    const links = fakeLinks();
    links.hand(daemon.link);
    const keep = memoryKeep();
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
        named={{ name: "iPhone", device: "phone" }}
        links={links}
        clock={fake.clock}
        every={() => () => {}}
        garden={garden}
      />,
    );
    await waitFor(() => expect(offer()).not.toBeNull());
    expect([
      pairingHeading(),
      offer()?.getByText(CODE) !== undefined,
      fake.lines.dialed(),
    ]).toEqual([LOOKING, true, []]);
    await pairPressed();
    await waitFor(() => expect(gardenShown()).toBe(true));
  });

  test("a second link while a pairing is on its way is offered, never dialled by itself, and the first pairing is the one kept", async () => {
    const { fake, daemon, keep, links } = await mounted(false);
    daemon.quiet("proof");
    arrives(links, daemon.link);
    await pairPressed();
    await waitFor(() =>
      expect(
        body().getByText("Pairing with the computer through relay.test."),
      ).toBeDefined(),
    );
    await waitFor(() => expect(daemon.held()).toBe(1));
    links.hand(daemon.link);
    act(() => links.front());
    await waitFor(() => expect(offer()).not.toBeNull());
    expect([
      offer()?.getByRole("heading").textContent,
      fake.lines.dialed().length,
      keep.text(),
    ]).toEqual(["A pairing link arrived", 1, null]);
    act(() => daemon.quiet(null));
    await waitFor(() => expect(gardenShown()).toBe(true));
    expect([keptOf(keep)?.device, fake.lines.dialed().length]).toEqual([
      "d-2",
      1,
    ]);
  });

  test("pressing “Pair with this instead” while a pairing is on its way gives that pairing up and pairs with the new link alone", async () => {
    const { fake, daemon, keep, links } = await mounted(false);
    daemon.quiet("proof");
    arrives(links, daemon.link);
    await pairPressed();
    await waitFor(() =>
      expect(
        body().getByText("Pairing with the computer through relay.test."),
      ).toBeDefined(),
    );
    await waitFor(() => expect(daemon.held()).toBe(1));
    links.hand(daemon.link);
    act(() => links.front());
    await waitFor(() => expect(offer()).not.toBeNull());
    fireEvent.click(
      offer()!.getByRole("button", { name: "Pair with this instead" }),
    );
    await waitFor(() => expect(fake.lines.dialed().length).toBe(2));
    await waitFor(() => expect(daemon.held()).toBe(2));
    act(() => daemon.quiet(null));
    await waitFor(() =>
      expect(body().getByRole("alert").textContent).toBe(
        "The computer refused the pairing: this pairing code no longer works. On the computer, open Settings, then Phone and relay, find the computer's name, and make a new pairing code.",
      ),
    );
    expect([offer(), keep.text(), gardenShown()]).toEqual([null, null, false]);
  });

  test("a kept pairing that cannot be read is said on the pairing screen, nothing is dialled, and pairing again is kept over it", async () => {
    const fake = fakeWorld(FAKE_START);
    const daemon = await sceneDaemon(
      fake,
      { reachable: true, script: SCRIPT, stream: [fixture()], live: [] },
      [],
    );
    const keep = memoryKeep();
    keep.write(
      JSON.stringify({
        ...daemon.sealed,
        relay: "https://relay.test/a/path",
        device: "d-1",
        name: "iPhone",
      }),
    );
    const links = fakeLinks();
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
        named={{ name: "iPhone", device: "phone" }}
        links={links}
        clock={fake.clock}
        every={() => () => {}}
        garden={garden}
      />,
    );
    expect([
      body().getByRole("alert").textContent,
      fake.lines.dialed(),
    ]).toEqual([
      `The pairing this phone kept could not be read, so pair this phone again. ${STAYS_LISTED}`,
      [],
    ]);
    links.hand(daemon.link);
    act(() => links.front());
    await pairPressed();
    await waitFor(() => expect(gardenShown()).toBe(true));
    expect(keptOf(keep)?.device).toBe("d-2");
  });

  test("a pairing this phone cannot keep is said before the phone says it is paired, its computer takes the phone off its list again, and the garden does not open", async () => {
    const fake = fakeWorld(FAKE_START);
    const daemon = await sceneDaemon(
      fake,
      { reachable: true, script: SCRIPT, stream: [fixture()], live: [] },
      [],
    );
    const keep: MemoryKeep = {
      ...memoryKeep(),
      write: () => ({ kind: "refused", why: "the storage is full" }),
    };
    const links = fakeLinks();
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
        named={{ name: "iPhone", device: "phone" }}
        links={links}
        clock={fake.clock}
        every={() => () => {}}
        garden={garden}
      />,
    );
    links.hand(daemon.link);
    act(() => links.front());
    await pairPressed();
    await waitFor(() =>
      expect(body().queryByRole("alert")?.textContent).toBe(
        `This phone could not keep the pairing: the storage is full. On the computer, open Settings, then Phone and relay, find the computer's name, make a new pairing code, and open its link on this phone.`,
      ),
    );
    expect([
      gardenShown(),
      pairingHeading(),
      daemon.asked.filter(({ path }) => path === "/v1/rpc/phone.unpair").length,
    ]).toEqual([false, LOOKING, 1]);
  });

  test("a link pressed to pair names the host of the relay it pairs through", async () => {
    const fake = fakeWorld(FAKE_START);
    const daemon = await sceneDaemon(
      fake,
      { reachable: true, script: SCRIPT, stream: [fixture()], live: [] },
      [],
    );
    const links = fakeLinks();
    links.hand(daemon.link);
    render(
      <PhoneApp
        visibility={fakeVisibility()}
        kept={keptInMemory(memoryKeep())}
        reach={{
          lines: { dialUntil: () => new Promise(() => {}) },
          crypto: fake.world.crypto,
          clock: fake.clock,
          unpack: null,
        }}
        ours={OURS}
        named={{ name: "iPhone", device: "phone" }}
        links={links}
        clock={fake.clock}
        every={() => () => {}}
        garden={garden}
      />,
    );
    await pairPressed();
    await waitFor(() =>
      expect(body().getByRole("status").textContent).toBe(
        "Reaching the relay at relay.test.",
      ),
    );
  });

  test("a link over 4096 bytes, or one that does not read as a pairing link, is said in words and nothing is dialled", async () => {
    const { fake, daemon, links } = await mounted(false);
    links.hand(tooLong(daemon.link));
    act(() => links.front());
    await waitFor(() =>
      expect(body().getByRole("alert").textContent).toStartWith(
        "That link is too long to be a pairing link.",
      ),
    );
    links.hand(NOT_A_LINK);
    act(() => links.front());
    await waitFor(() =>
      expect(body().getByRole("alert").textContent).toStartWith(
        "That is not a pairing link.",
      ),
    );
    expect(fake.lines.dialed()).toEqual([]);
  });

  test("a code the computer refuses is said in the computer's words, and the screen stays for another try", async () => {
    const { daemon, links } = await mounted(false);
    links.hand(daemon.link.replace("ABCD2345", "ZZZZ2345"));
    act(() => links.front());
    await pairPressed();
    await waitFor(() =>
      expect(body().getByRole("alert").textContent).toBe(
        "The computer refused the pairing: this pairing code no longer works. On the computer, open Settings, then Phone and relay, find the computer's name, and make a new pairing code.",
      ),
    );
    expect(pairingHeading()).toBe(LOOKING);
  });
});

describe("the phone with a pairing", () => {
  const banner = () => document.querySelector<HTMLElement>("[data-phone-line]");
  const lineWord = () =>
    document.querySelector<HTMLButtonElement>("[data-line-word]");

  const drop = async (fake: FakeWorld) => {
    act(() => void fake.lines.drop());
    await waitFor(() => expect(fake.clock.pending()).toContain(rungOf(1)));
  };

  const missRetry = async (fake: FakeWorld, attempt: number) => {
    act(() => fake.clock.advance(rungOf(attempt)));
    await waitFor(() =>
      expect(fake.clock.pending()).toContain(rungOf(attempt + 1)),
    );
  };

  const REED = TendyId.spelled("t-reed");
  const NAMED_BEFORE = "Named before the phone slept";
  const seenBy = (device: string): Seen => ({
    device,
    at: FAKE_START - 60 * 60 * 1_000,
    data: {
      ...fixture(),
      tendies: fixture().tendies.map((tendy) =>
        tendy.id === REED ? { ...tendy, name: NAMED_BEFORE } : tendy,
      ),
    },
  });
  const openedOn = (last: LastSeen, answering: boolean, ours = OURS) =>
    mounted(true, ours, NO_SURFACE, garden, last, answering);

  test("opens on what it last saw before any line is up, and what the computer says takes its place", async () => {
    const last = memoryLast(seenBy("d-1"));
    const { fake, daemon } = await openedOn(last, false);
    await waitFor(() => expect(gardenShown()).toBe(true));
    expect([
      body().queryAllByText(NAMED_BEFORE).length > 0,
      daemon.asked.length,
      banner(),
    ]).toEqual([true, 0, null]);
    daemon.answering(true);
    act(() => fake.clock.advance(rungOf(1)));
    await waitFor(() =>
      expect(body().queryAllByText(NAMED_BEFORE)).toHaveLength(0),
    );
    expect(gardenShown()).toBe(true);
    act(() => fake.clock.advance(KEEPS_AFTER_MS));
    expect(
      last.held()?.data.tendies.some(({ name }) => name === NAMED_BEFORE),
    ).toBe(false);
  });

  test("says beside Find that it is catching up, with the time of the gardens it shows, when the computer takes long, and stops once it has", async () => {
    const { fake, daemon } = await mounted(
      true,
      OURS,
      NO_SURFACE,
      gardenOnOneClock(),
      memoryLast(seenBy("d-1")),
    );
    daemon.quiet("proof");
    await waitFor(() => expect(gardenShown()).toBe(true));
    await waitFor(() => expect(daemon.held()).toBe(1));
    act(() => fake.clock.advance(4_999));
    expect(lineWord()).toBeNull();
    act(() => fake.clock.advance(1));
    expect([banner(), lineWord()?.getAttribute("aria-label")]).toEqual([
      null,
      "Catching up as of 8:00 AM",
    ]);
    fireEvent.click(lineWord()!);
    const sheet = within(body().getByRole("dialog"));
    expect([
      sheet.getByRole("heading").textContent,
      sheet.queryByText(BEHIND.words) !== null,
      sheet.queryByText("Showing what came by 8:00 AM.") !== null,
      sheet.queryByRole("button", { name: "Try now" }),
    ]).toEqual([BEHIND.title, true, true, null]);
    act(() => daemon.quiet(null));
    await waitFor(() =>
      expect([lineWord(), body().queryByRole("dialog")]).toEqual([null, null]),
    );
  });

  test("while its stream is cut again and again before any garden comes, the phone stays on what it saw, says it is catching up, and is current with the first gardens", async () => {
    const asleep = manualClock(FAKE_START);
    const { fake, daemon } = await mounted(
      true,
      OURS,
      NO_SURFACE,
      gardenKeeping(nowhere, () => asleep),
      memoryLast(seenBy("d-1")),
      true,
      [],
    );
    const streams = (): number =>
      daemon.asked.filter(({ path }) => path === "/v1/data/stream").length;
    const old = (): boolean => body().queryAllByText(NAMED_BEFORE).length > 0;
    await waitFor(() => expect(streams()).toBe(1));
    act(() => fake.clock.advance(5_000));
    for (const [cut, wait] of [1_000, 2_000, 3_000].entries()) {
      act(() => daemon.finish());
      await waitFor(() => expect(asleep.pending()).toContain(wait));
      expect([
        gardenShown(),
        old(),
        streams(),
        lineWord()?.getAttribute("aria-label"),
      ]).toEqual([true, true, cut + 1, "Catching up as of 8:00 AM"]);
      act(() => asleep.advance(wait));
      await waitFor(() => expect(streams()).toBe(cut + 2));
    }
    act(() => daemon.tell(`${wireLines([fixture()])[0]!}\n`));
    await waitFor(() => expect(old()).toBe(false));
    act(() => asleep.advance(10_000));
    expect([gardenShown(), lineWord(), streams()]).toEqual([true, null, 4]);
  });

  test("pairing with another computer never shows what the phone saw at the one before", async () => {
    const drawn: string[] = [];
    const last = memoryLast(seenBy("d-1"));
    const { daemon, links } = await mounted(
      true,
      OURS,
      NO_SURFACE,
      (client, reach) => {
        drawn.push(
          `${client === null ? "" : reach.settings.kind} ${reach.last === null ? "nothing kept" : "a kept copy"}`,
        );
        return null;
      },
      last,
      true,
      [],
    );
    await waitFor(() => expect(drawn).toContain("own a kept copy"));
    links.hand(daemon.link);
    act(() => links.front());
    await waitFor(() => expect(offer()).not.toBeNull());
    const before = drawn.length;
    fireEvent.click(
      offer()!.getByRole("button", { name: "Pair with this instead" }),
    );
    await waitFor(() => expect(last.held()).toBeNull());
    await waitFor(() => expect(drawn.at(-1)).toBe("own nothing kept"));
    const after = drawn.slice(before);
    expect(after.slice(after.indexOf("own nothing kept"))).not.toContain(
      "own a kept copy",
    );
  });

  test("never opens on what another pairing saw, and lets go of it", async () => {
    const last = memoryLast(seenBy("d-another"));
    await openedOn(last, false);
    expect([gardenShown(), last.held()]).toEqual([false, null]);
  });

  test("a revoked phone shows only that it is not paired any more, and keeps nothing it saw", async () => {
    const last = memoryLast(seenBy("d-1"));
    const { fake, daemon, keep } = await openedOn(memoryLast(null), true);
    cleanup();
    const stranger = await fake.world.crypto.mint("sign");
    keepPairing(keep, {
      ...daemon.sealed,
      key: stranger,
      device: "d-1",
      name: "iPhone",
    });
    render(
      <PhoneApp
        visibility={fakeVisibility()}
        kept={keptInMemory(keep, last)}
        reach={{
          lines: fake.lines,
          crypto: fake.world.crypto,
          clock: fake.clock,
          unpack: null,
        }}
        ours={OURS}
        named={{ name: "iPhone", device: "phone" }}
        links={fakeLinks()}
        clock={fake.clock}
        every={() => () => {}}
        garden={garden}
      />,
    );
    await waitFor(() =>
      expect(pairingHeading()).toBe("This phone is not paired any more"),
    );
    expect([gardenShown(), last.held()]).toEqual([false, null]);
  });

  test("a phone of another version says so instead of opening on what it saw", async () => {
    await openedOn(memoryLast(seenBy("d-1")), true, {
      wire: "aaaaaaaaaaaaa",
      version: "0.1.0",
    });
    await waitFor(() =>
      expect(pairingHeading()).toBe(
        "This phone and the computer speak different versions",
      ),
    );
    expect(gardenShown()).toBe(false);
  });

  test("a phone that was told its version differs never goes back to what it saw while it tries again", async () => {
    const { daemon, links } = await openedOn(memoryLast(seenBy("d-1")), true, {
      wire: "aaaaaaaaaaaaa",
      version: "0.1.0",
    });
    await waitFor(() => expect(pairingHeading()).not.toBeNull());
    daemon.quiet("health");
    act(() => links.front());
    await waitFor(() => expect(daemon.held()).toBe(1));
    expect([gardenShown(), banner()]).toEqual([false, null]);
    expect(body().getByText(WAITS_THERE.words)).toBeDefined();
  });

  test("once refused, a phone whose computer was updated never says it shows what it saw", async () => {
    const ours: WireOurs = { wire: "aaaaaaaaaaaaa", version: "0.1.0" };
    const { fake, daemon, links } = await mounted(
      true,
      ours,
      NO_SURFACE,
      () => <p>The garden waits</p>,
      memoryLast(seenBy("d-1")),
    );
    await waitFor(() => expect(pairingHeading()).not.toBeNull());
    daemon.wire(ours.wire);
    act(() => links.front());
    await waitFor(() => expect(fake.clock.pending()).toContain(STEADY_MS));
    act(() => fake.clock.advance(5_000));
    expect([
      body().queryByText("The garden waits") !== null,
      body().queryByText(BEHIND.title),
    ]).toEqual([true, null]);
  });

  test("a comment not sent yet stays kept when only the newer gardens hold its Tendy", async () => {
    const drafts = JSON.stringify({
      drafts: [
        {
          id: "draft-1",
          letter: {
            kind: "comments",
            to: REED,
            comments: [
              {
                about: { kind: "board", x: 1, y: 2, on: { kind: "page" } },
                body: "Is this shelf level?",
              },
            ],
          },
        },
      ],
      unsent: [],
    });
    let text: string | null = drafts;
    const keeping: Stashes = (key) =>
      key === draftsKey("window")
        ? { read: () => text, write: (written) => void (text = written) }
        : NOWHERE;
    const now = fixture();
    const last = memoryLast({
      device: "d-1",
      at: 1,
      data: { ...now, tendies: now.tendies.filter(({ id }) => id !== REED) },
    });
    const { fake, daemon } = await mounted(
      true,
      OURS,
      NO_SURFACE,
      gardenKeeping(keeping),
      last,
      false,
    );
    await waitFor(() => expect(gardenShown()).toBe(true));
    daemon.answering(true);
    act(() => fake.clock.advance(rungOf(1)));
    await waitFor(() =>
      expect(daemon.asked.map(({ path }) => path)).toContain("/v1/data/stream"),
    );
    await waitFor(() => {
      act(() => fake.clock.advance(KEEPS_AFTER_MS));
      expect(last.held()?.data.tendies.some(({ id }) => id === REED)).toBe(
        true,
      );
    });
    expect(JSON.parse(text)).toEqual(JSON.parse(drafts));
  });

  test("forgetting erases even what could not be read, and nothing seen before it is kept after", async () => {
    const kept = memoryLast(null);
    let clears = 0;
    const last: LastSeen = {
      ...kept,
      clear: () => {
        clears += 1;
        return kept.clear();
      },
    };
    const Forgets = ({
      client,
      reach,
    }: {
      readonly client: Client;
      readonly reach: GardenReach;
    }) => {
      const [heard, setHeard] = useState(false);
      useEffect(() => {
        const stop = new AbortController();
        void client.data(stop.signal, () => setHeard(true)).catch(() => {});
        return () => stop.abort();
      }, [client]);
      const { settings } = reach;
      return heard && settings.kind === "own" ? (
        <button type="button" onClick={() => void settings.phone.forget()}>
          Forget
        </button>
      ) : null;
    };
    const { fake } = await mounted(
      true,
      OURS,
      NO_SURFACE,
      (client, reach) => <Forgets client={client} reach={reach} />,
      last,
    );
    const press = await waitFor(() =>
      body().getByRole("button", { name: "Forget" }),
    );
    const before = clears;
    fireEvent.click(press);
    await waitFor(() => {
      expect(pairingHeading()).toBe(LOOKING);
      expect(clears).toBeGreaterThan(before);
    });
    act(() => fake.clock.advance(KEEPS_AFTER_MS));
    expect(last.held()).toBeNull();
  });

  test("forgetting the pairing lets go of what the phone saw", async () => {
    const last = memoryLast(seenBy("d-1"));
    await openedOn(last, true, { wire: "aaaaaaaaaaaaa", version: "0.1.0" });
    await waitFor(() =>
      expect(
        body().queryByRole("button", { name: "Forget this pairing" }),
      ).not.toBeNull(),
    );
    expect(last.held()).not.toBeNull();
    forgetConfirmed();
    await waitFor(() =>
      expect([pairingHeading(), last.held()]).toEqual([LOOKING, null]),
    );
  });

  test("opens the garden through the relay", async () => {
    await mounted(true);
    await waitFor(() => expect(gardenShown()).toBe(true));
    expect(banner()).toBeNull();
  });

  test("a brief drop and the automatic retry leave the garden clear, even after the notice would have been due", async () => {
    const { fake, daemon } = await mounted(true);
    await waitFor(() => expect(gardenShown()).toBe(true));
    daemon.quiet("proof");
    await drop(fake);
    expect(banner()).toBeNull();
    act(() => fake.clock.advance(rungOf(1)));
    await waitFor(() => expect(daemon.held()).toBe(1));
    expect([banner(), gardenShown()]).toEqual([null, true]);
    const servedBefore = daemon.asked.length;
    act(() => daemon.quiet(null));
    await waitFor(() =>
      expect(daemon.asked.length).toBeGreaterThan(servedBefore),
    );
    act(() => fake.clock.advance(5_000));
    expect(banner()).toBeNull();
  });

  test("five seconds down across retries leaves the screen free and says Not connected with the time of the last good data beside Find; pressing it says why and Try now dials", async () => {
    const { fake, daemon } = await mounted(
      true,
      OURS,
      NO_SURFACE,
      gardenOnOneClock(),
    );
    await waitFor(() => expect(gardenShown()).toBe(true));
    daemon.answering(false);
    await drop(fake);
    await missRetry(fake, 1);
    await missRetry(fake, 2);
    act(() => fake.clock.advance(1_999));
    expect(lineWord()).toBeNull();
    act(() => fake.clock.advance(1));
    expect([
      banner(),
      lineWord()?.getAttribute("aria-label"),
      lineWord()?.closest("[data-side-folded]") !== null,
      gardenShown(),
      document.querySelector("[data-board-lost]"),
    ]).toEqual([null, "Not connected as of 9:00 AM", true, true, null]);
    fireEvent.click(lineWord()!);
    const sheet = within(body().getByRole("dialog"));
    expect([
      sheet.getByRole("heading").textContent,
      sheet.queryByText(
        "Check this phone has Wi-Fi or mobile data. If it does, the connection to your computer may be down for a moment.",
      ) !== null,
      sheet.getByRole("status").textContent,
      sheet.queryByText(
        "Messages you write now wait here and go once the connection is back.",
      ) !== null,
      sheet.queryByText("Showing what came by 9:00 AM.") !== null,
    ]).toEqual([
      "Cannot reach your computer",
      true,
      expect.stringMatching(/^Trying again (in \d+ seconds?|now)\.$/),
      true,
      true,
    ]);
    const dialled = fake.lines.dialed().length;
    daemon.answering(true);
    fireEvent.click(sheet.getByRole("button", { name: "Try now" }));
    await waitFor(() => expect(fake.lines.dialed().length).toBe(dialled + 1));
    await waitFor(() =>
      expect([lineWord(), body().queryByRole("dialog")]).toEqual([null, null]),
    );
  });

  test("once it says Not connected, the automatic retries keep saying it as of the same time until the line is up, and Try now says Reconnecting", async () => {
    const { fake, daemon } = await mounted(
      true,
      OURS,
      NO_SURFACE,
      gardenOnOneClock(),
    );
    await waitFor(() => expect(gardenShown()).toBe(true));
    daemon.answering(false);
    await drop(fake);
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      await missRetry(fake, attempt);
      act(() => fake.clock.advance(1));
    }
    const said = () => lineWord()?.getAttribute("aria-label");
    expect(said()).toBe("Not connected as of 9:00 AM");
    daemon.answering(true);
    daemon.quiet("proof");
    act(() => fake.clock.advance(rungOf(5)));
    await waitFor(() => expect(daemon.held()).toBe(1));
    act(() => fake.clock.advance(5_000));
    expect([said(), lineWord()?.querySelector("[data-loader]")]).toEqual([
      "Not connected as of 9:00 AM",
      null,
    ]);
    fireEvent.click(lineWord()!);
    fireEvent.click(
      within(body().getByRole("dialog")).getByRole("button", {
        name: "Try now",
      }),
    );
    expect(said()).toBe("Reconnecting…");
    act(() => daemon.quiet(null));
    await waitFor(() => expect(lineWord()).toBeNull());
  });

  test("coming back to the front tries at once and gives even the sixth try time to finish quietly, then says Reconnecting beside Find, never a count of tries", async () => {
    const { fake, daemon, links } = await mounted(true);
    await waitFor(() => expect(gardenShown()).toBe(true));
    daemon.answering(false);
    await drop(fake);
    for (let attempt = 1; attempt <= 4; attempt += 1)
      await missRetry(fake, attempt);
    expect(lineWord()?.getAttribute("aria-label")).toStartWith("Not connected");
    daemon.answering(true);
    daemon.quiet("proof");
    act(() => links.front());
    await waitFor(() => expect(daemon.held()).toBe(1));
    act(() => fake.clock.advance(4_999));
    expect(lineWord()).toBeNull();
    act(() => fake.clock.advance(1));
    expect([
      banner(),
      lineWord()?.getAttribute("aria-label"),
      lineWord()?.querySelector("[data-loader]") !== null,
    ]).toEqual([null, "Reconnecting…", true]);
    fireEvent.click(lineWord()!);
    const sheet = within(body().getByRole("dialog"));
    expect([
      sheet.getByRole("heading").textContent,
      sheet.getAllByRole("button").map((one) => one.textContent),
    ]).toEqual(["Reconnecting to your computer", ["Close"]]);
    act(() => daemon.quiet(null));
    await waitFor(() =>
      expect([lineWord(), body().queryByRole("dialog")]).toEqual([null, null]),
    );
  });

  test("the garden and an open conversation are asked for again as soon as the line is back, without waiting for their own next try", async () => {
    let given: Client | null = null;
    const { fake, daemon } = await mounted(true, OURS, NO_SURFACE, (client) => {
      given = client;
      return null;
    });
    const askedFor = (path: string): number =>
      daemon.asked.filter((one) => one.path === path).length;
    const both = () => [askedFor("/v1/live"), askedFor("/v1/data/stream")];
    await waitFor(() => expect(given).not.toBeNull());
    const client: Client = given!;
    const stop = new AbortController();
    const asleep = manualClock(FIXTURE_NOW);
    const talk = holdLive(client, TendyId.spelled("t-moss"), asleep);
    void client.data(stop.signal, () => {}).catch(() => {});
    await waitFor(() => expect(both()).toEqual([1, 1]));
    daemon.answering(false);
    await drop(fake);
    await waitFor(() => expect(asleep.pending()).toHaveLength(1));
    void client.data(stop.signal, () => {}).catch(() => {});
    daemon.answering(true);
    act(() => fake.clock.advance(rungOf(1)));
    await waitFor(() => expect(both()).toEqual([2, 2]));
    stop.abort();
    talk.live.stop();
  });

  test("a message typed with no line goes as soon as the line is back, once, without waiting for its own next try", async () => {
    const asleep = manualClock(FIXTURE_NOW);
    let given: Client | null = null;
    let outbox: Outbox | null = null;
    const Typed = ({ client }: { readonly client: Client }) => {
      outbox = useOutbox({
        call: client.call,
        timers: asleep,
        stashes: nowhere,
        from: "window",
        files: pickingNothing,
      });
      return null;
    };
    const { fake, daemon } = await mounted(true, OURS, NO_SURFACE, (client) => {
      given = client;
      return <Typed client={client} />;
    });
    const says = (): number =>
      daemon.asked.filter((one) => one.path === "/v1/rpc/tendies.say").length;
    await waitFor(() => expect(outbox).not.toBeNull());
    const client: Client = given!;
    void client.data(new AbortController().signal, () => {}).catch(() => {});
    expect(await act(async () => client.call("palette.history", {}))).toEqual(
      paletteHistoryOf([]),
    );
    daemon.answering(false);
    await drop(fake);
    outbox!.send(TendyId.spelled("t-moss"), {
      id: SayId.spelled("say-1"),
      way: "talk",
      words: "put jam on the shelf",
      goes: "now",
      pointed: [],
      sight: null,
      slots: [],
    });
    await waitFor(() => expect(asleep.pending()).toHaveLength(1));
    expect(says()).toBe(0);
    daemon.answering(true);
    act(() => fake.clock.advance(rungOf(1)));
    await waitFor(() => expect(says()).toBe(1));
    await waitFor(() =>
      expect(
        outbox!.lane(TendyId.spelled("t-moss")).map((one) => one.travel.kind),
      ).toEqual(["accepted"]),
    );
    expect(says()).toBe(1);
  });

  test("a version mismatch on reconnect still says what to update immediately", async () => {
    const { fake, daemon } = await mounted(true);
    await waitFor(() => expect(gardenShown()).toBe(true));
    daemon.wire("aaaaaaaaaaaaa");
    await drop(fake);
    act(() => fake.clock.advance(rungOf(1)));
    await waitFor(() =>
      expect(within(banner()!).getByRole("heading").textContent).toBe(
        "This phone and the computer speak different versions",
      ),
    );
  });

  test("a pairing link that arrives never replaces the kept pairing by itself: it names the relay, the garden stays, and keeping the pairing puts it away", async () => {
    const { fake, daemon, keep, links } = await mounted(true);
    await waitFor(() => expect(gardenShown()).toBe(true));
    const kept = keep.text();
    const dialled = fake.lines.dialed().length;
    links.hand(daemon.link);
    act(() => links.front());
    await waitFor(() => expect(offer()).not.toBeNull());
    expect([
      offer()?.getByRole("heading").textContent,
      offer()?.getByRole("status").textContent,
      gardenShown(),
      keep.text() === kept,
      fake.lines.dialed().length,
    ]).toEqual([
      "A pairing link arrived",
      `It would pair this phone again, with the computer that shows this code, through relay.test. ${REPLACES} If the computer is not showing this code, close this.`,
      true,
      true,
      dialled,
    ]);
    expect(offer()?.getByText(CODE)).toBeDefined();
    fireEvent.click(
      offer()!.getByRole("button", { name: "Keep this pairing" }),
    );
    expect([offer(), keep.text() === kept, fake.lines.dialed().length]).toEqual(
      [null, true, dialled],
    );
  });

  test("a refused native clear leaves the phone on the new pairing, and is said", async () => {
    const { daemon, keep, links } = await mounted(true, OURS, {
      ...NO_SURFACE,
      ask: async () => ({ kind: "refused", why: "Cannot clear this phone" }),
    });
    await waitFor(() => expect(gardenShown()).toBe(true));
    links.hand(daemon.link);
    act(() => links.front());
    await waitFor(() => expect(offer()).not.toBeNull());
    fireEvent.click(
      offer()!.getByRole("button", { name: "Pair with this instead" }),
    );
    await waitFor(() =>
      expect(document.body.textContent).toContain("Cannot clear this phone"),
    );
    expect([
      keptOf(keep)?.device,
      offer()?.getByRole("heading").textContent,
    ]).toEqual(["d-2", "Paired with the computer"]);
  });

  test("while the phone says what it could not remove, the line's sheet stays closed, and opens once that is closed", async () => {
    const { fake, daemon, links } = await mounted(true, OURS, {
      ...NO_SURFACE,
      ask: async () => ({ kind: "refused", why: "Cannot clear this phone" }),
    });
    await waitFor(() => expect(gardenShown()).toBe(true));
    links.hand(daemon.link);
    act(() => links.front());
    await waitFor(() => expect(offer()).not.toBeNull());
    fireEvent.click(
      offer()!.getByRole("button", { name: "Pair with this instead" }),
    );
    await waitFor(() =>
      expect([
        offer()?.getByRole("heading").textContent,
        gardenShown(),
      ]).toEqual(["Paired with the computer", true]),
    );
    daemon.answering(false);
    await drop(fake);
    await missRetry(fake, 1);
    await missRetry(fake, 2);
    act(() => fake.clock.advance(2_000));
    const sheets = () =>
      body()
        .queryAllByRole("dialog")
        .map((one) => within(one).getByRole("heading").textContent);
    fireEvent.click(lineWord()!);
    expect(sheets()).toEqual(["Paired with the computer"]);
    fireEvent.click(offer()!.getByRole("button", { name: "Close" }));
    fireEvent.click(lineWord()!);
    expect(sheets()).toEqual(["Cannot reach your computer"]);
  });

  test("while what was said too long ago asks what to do with it, the line's sheet stays closed", async () => {
    const { fake, daemon } = await mounted(true, OURS, {
      ...NO_SURFACE,
      read: async () => ({
        platform: "ios",
        push: { kind: "off" },
        pin: null,
        bubble: false,
        open: null,
        share: null,
        talk: {
          id: "talk-1",
          words: "water the ferns",
          at: FAKE_START - 10 * 60_000,
          to: "home",
          offered: null,
          included: false,
        },
        assistant: "unavailable",
        update: true,
      }),
    });
    const sheets = () =>
      body()
        .queryAllByRole("dialog")
        .map((one) => within(one).getByRole("heading").textContent);
    await waitFor(() =>
      expect([gardenShown(), sheets()]).toEqual([true, ["What you said"]]),
    );
    daemon.answering(false);
    await drop(fake);
    await missRetry(fake, 1);
    await missRetry(fake, 2);
    act(() => fake.clock.advance(2_000));
    fireEvent.click(lineWord()!);
    expect(sheets()).toEqual(["What you said"]);
  });

  test("pressing “Pair with this instead” pairs with the link that arrived, keeps the new pairing, and the garden comes back", async () => {
    const { daemon, keep, links } = await mounted(true);
    await waitFor(() => expect(gardenShown()).toBe(true));
    links.hand(daemon.link);
    act(() => links.front());
    await waitFor(() => expect(offer()).not.toBeNull());
    fireEvent.click(
      offer()!.getByRole("button", { name: "Pair with this instead" }),
    );
    await waitFor(() => expect(keptOf(keep)?.device).not.toBe("d-1"));
    await waitFor(() => expect([offer(), gardenShown()]).toEqual([null, true]));
  });

  test("a link that arrives while “Pair with this instead” is on its way is offered and stays offered: the pairing pressed for finishes underneath it", async () => {
    const { daemon, keep, links } = await mounted(true);
    await waitFor(() => expect(gardenShown()).toBe(true));
    daemon.quiet("proof");
    links.hand(daemon.link);
    act(() => links.front());
    await waitFor(() => expect(offer()).not.toBeNull());
    fireEvent.click(
      offer()!.getByRole("button", { name: "Pair with this instead" }),
    );
    await waitFor(() => expect(daemon.held()).toBe(1));
    links.hand(daemon.link.replace(CODE, "WXYZ2345"));
    act(() => links.front());
    await waitFor(() =>
      expect(offer()?.queryByText("WXYZ2345")).not.toBeNull(),
    );
    act(() => daemon.quiet(null));
    await waitFor(() => expect(keptOf(keep)?.device).toBe("d-2"));
    await waitFor(() => expect(gardenShown()).toBe(true));
    expect([
      offer()?.getByRole("heading").textContent,
      offer()?.queryByText("WXYZ2345") !== null,
    ]).toEqual(["A pairing link arrived", true]);
  });

  test("a link that arrives while “Pair with this instead” is on its way stays offered when that pairing fails underneath it, and the kept pairing stays", async () => {
    const { daemon, keep, links } = await mounted(true);
    await waitFor(() => expect(gardenShown()).toBe(true));
    const kept = keep.text();
    daemon.quiet("proof");
    links.hand(daemon.link.replace(CODE, "ZZZZ2345"));
    act(() => links.front());
    await waitFor(() => expect(offer()).not.toBeNull());
    fireEvent.click(
      offer()!.getByRole("button", { name: "Pair with this instead" }),
    );
    await waitFor(() => expect(daemon.held()).toBe(1));
    links.hand(daemon.link.replace(CODE, "WXYZ2345"));
    act(() => links.front());
    await waitFor(() =>
      expect(offer()?.queryByText("WXYZ2345")).not.toBeNull(),
    );
    act(() => daemon.quiet(null));
    await waitFor(() => expect(daemon.held()).toBe(0));
    await act(async () => {
      for (let at = 0; at < 50; at += 1) await Promise.resolve();
    });
    expect([
      offer()?.getByRole("heading").textContent,
      offer()?.queryByText("WXYZ2345") !== null,
      keep.text() === kept,
    ]).toEqual(["A pairing link arrived", true, true]);
  });

  test("over a kept pairing, a link over 4096 bytes or one that does not read is said, nothing is dialled, and the pairing stays", async () => {
    const { fake, daemon, keep, links } = await mounted(true);
    await waitFor(() => expect(gardenShown()).toBe(true));
    const kept = keep.text();
    const dialled = fake.lines.dialed().length;
    links.hand(tooLong(daemon.link));
    act(() => links.front());
    await waitFor(() =>
      expect(offer()?.getByRole("alert").textContent).toStartWith(
        "That link is too long to be a pairing link.",
      ),
    );
    expect([
      offer()?.getByRole("heading").textContent,
      offer()?.queryByRole("button", { name: "Pair with this instead" }),
    ]).toEqual(["This phone stays paired as it was", null]);
    fireEvent.click(offer()!.getByRole("button", { name: "Close" }));
    links.hand(NOT_A_LINK);
    act(() => links.front());
    await waitFor(() =>
      expect(offer()?.getByRole("alert").textContent).toStartWith(
        "That is not a pairing link.",
      ),
    );
    expect([
      keep.text() === kept,
      fake.lines.dialed().length,
      gardenShown(),
    ]).toEqual([true, dialled, true]);
  });

  test("a phone the computer no longer knows says so, and pairing again forgets the pairing and shows the pairing screen", async () => {
    const fake = fakeWorld(FAKE_START);
    const daemon = await sceneDaemon(
      fake,
      { reachable: true, script: SCRIPT, stream: [fixture()], live: [] },
      [],
    );
    const keep = memoryKeep();
    keepPairing(keep, {
      ...daemon.sealed,
      key: await fake.world.crypto.mint("sign"),
      device: "d-9",
      name: "iPhone",
    });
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
        named={{ name: "iPhone", device: "phone" }}
        links={fakeLinks()}
        clock={fake.clock}
        every={() => () => {}}
        garden={garden}
      />,
    );
    await waitFor(() =>
      expect(
        body().getByRole("heading", {
          name: "This phone is not paired any more",
        }),
      ).toBeDefined(),
    );
    fireEvent.click(body().getByRole("button", { name: "Pair again" }));
    await waitFor(() => expect(pairingHeading()).toBe(LOOKING));
    expect(keep.text()).toBeNull();
  });

  test("a kept pairing whose computer never answers offers “Try now” first and “Forget this pairing” beside it, and forgetting ends on the pairing screen saying the computer may still list it", async () => {
    const fake = fakeWorld(FAKE_START);
    const daemon = await sceneDaemon(
      fake,
      { reachable: false, script: SCRIPT, stream: [fixture()], live: [] },
      [],
    );
    const keep = memoryKeep();
    keepPairing(keep, { ...daemon.sealed, device: "d-1", name: "iPhone" });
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
        named={{ name: "iPhone", device: "phone" }}
        links={fakeLinks()}
        clock={fake.clock}
        every={() => () => {}}
        garden={garden}
      />,
    );
    await waitFor(() =>
      expect(body().getByRole("heading", { level: 1 }).textContent).toBe(
        "Cannot reach your computer",
      ),
    );
    expect(
      body()
        .getAllByRole("button")
        .map((press) => press.textContent),
    ).toEqual(["Try now", "Forget this pairing"]);
    fireEvent.click(
      body().getByRole("button", { name: "Forget this pairing" }),
    );
    fireEvent.click(
      within(
        body().getByRole("alertdialog", {
          name: "Forget the pairing on iPhone?",
        }),
      ).getByRole("button", { name: "Cancel" }),
    );
    expect([
      keep.text() !== null,
      body().queryByText(PHONE_WORDS.leaving),
    ]).toEqual([true, null]);
    forgetConfirmed();
    await waitFor(() =>
      expect(body().getByText(PHONE_WORDS.leaving)).toBeDefined(),
    );
    act(() => fake.clock.advance(UNPAIR_MS));
    await waitFor(() =>
      expect(body().getByRole("status").textContent).toBe(UNCONFIRMED),
    );
    expect([
      keep.text(),
      document
        .querySelector("[data-phone-card]")
        ?.getAttribute("data-phone-card"),
    ]).toEqual([null, "find"]);
  });

  test("a kept pairing whose computer never answers says it is reconnecting once Try now is pressed, not that it cannot reach the computer", async () => {
    const fake = fakeWorld(FAKE_START);
    const daemon = await sceneDaemon(
      fake,
      { reachable: false, script: SCRIPT, stream: [fixture()], live: [] },
      [],
    );
    const keep = memoryKeep();
    keepPairing(keep, { ...daemon.sealed, device: "d-1", name: "iPhone" });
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
        named={{ name: "iPhone", device: "phone" }}
        links={fakeLinks()}
        clock={fake.clock}
        every={() => () => {}}
        garden={garden}
      />,
    );
    const heading = () => body().getByRole("heading", { level: 1 }).textContent;
    await waitFor(() => expect(heading()).toBe("Cannot reach your computer"));
    const dialled = fake.lines.dialed().length;
    daemon.answering(true);
    daemon.quiet("proof");
    fireEvent.click(body().getByRole("button", { name: "Try now" }));
    await waitFor(() => expect(daemon.held()).toBe(1));
    expect([fake.lines.dialed().length, heading()]).toEqual([
      dialled + 1,
      "Reconnecting to your computer",
    ]);
  });

  test("a computer on another wire is the one sentence that says which side is behind", async () => {
    await mounted(true, { wire: "aaaaaaaaaaaaa", version: "0.1.0" });
    await waitFor(() =>
      expect(
        body().getByRole("heading", {
          name: "This phone and the computer speak different versions",
        }),
      ).toBeDefined(),
    );
    expect(
      body().getByText(
        "This phone's app (0.1.0) is older than Tend on the computer (0.1.1): install the phone's app again from the same Tend as the computer.",
      ),
    ).toBeDefined();
    expect([
      gardenShown(),
      body()
        .getAllByRole("button")
        .map((press) => press.textContent),
    ]).toEqual([false, ["Try now", "Forget this pairing"]]);
  });

  test("on Android, a phone behind the computer offers the computer's version to download, and says why when the phone cannot open it", async () => {
    const asks: SurfaceAsk[] = [];
    await mounted(
      true,
      { wire: "aaaaaaaaaaaaa", version: "0.1.0" },
      androidSurface(asks, {
        kind: "refused",
        why: "no app on this phone opens web pages",
      }),
    );
    await waitFor(() =>
      expect(
        body().getByRole("button", { name: "Download Tend 0.1.1" }),
      ).toBeDefined(),
    );
    expect(
      body()
        .getAllByRole("button")
        .map((press) => press.textContent),
    ).toEqual(["Download Tend 0.1.1", "Try now", "Forget this pairing"]);
    fireEvent.click(
      body().getByRole("button", { name: "Download Tend 0.1.1" }),
    );
    await waitFor(() =>
      expect(body().getByRole("alert").textContent).toBe(
        "no app on this phone opens web pages",
      ),
    );
    expect(asks.filter((ask) => ask.kind === "update")).toEqual([
      { kind: "update", page: "v0.1.1" },
    ]);
  });

  test("a computer behind the phone offers nothing to download: the computer is the one to update", async () => {
    await mounted(
      true,
      { wire: "aaaaaaaaaaaaa", version: "0.2.0" },
      androidSurface([]),
    );
    await waitFor(() =>
      expect(
        body().getByText(
          "Tend on the computer (0.1.1) is older than this phone's app (0.2.0): update Tend on the computer, then try again.",
        ),
      ).toBeDefined(),
    );
    expect(body().queryByRole("button", { name: /Download/ })).toBeNull();
  });
});

describe("this phone in settings", () => {
  const forgetting = (forgot: string[], asked: Promise<void>) =>
    render(
      <ThisPhoneSection
        phone={{
          name: "iPhone",
          relay: "https://relay.test",
          words: PHONE_WORDS,
          versions: { here: "0.0.1", computer: null, outdated: false },
          forget: () => {
            forgot.push("forgot");
            return asked;
          },
        }}
      />,
    );

  test("forgetting asks first, named for the phone, with what it ends, and lands on Cancel; Cancel and Escape forget nothing", async () => {
    const forgot: string[] = [];
    forgetting(forgot, new Promise(() => {}));
    const press = body().getByRole("button", { name: "Forget this pairing" });
    fireEvent.click(press);
    const dialog = body().getByRole("alertdialog", {
      name: "Forget the pairing on iPhone?",
    });
    expect(dialog.textContent).toContain(
      "This phone stops reaching the computer, and the computer is asked to remove it from its list. To use Tend here again, pair with a new code from the computer.",
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(dialog).getByRole("button", { name: "Cancel" }),
      ),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    fireEvent.click(press);
    fireEvent.keyDown(body().getByRole("alertdialog"), { key: "Escape" });
    expect([
      forgot,
      body().queryByRole("alertdialog"),
      body().queryByRole("status"),
      (press as HTMLButtonElement).disabled,
    ]).toEqual([[], null, null, false]);
  });

  test("names the phone and its relay, and forgetting the pairing once confirmed says it is asking the computer while it asks", async () => {
    const forgot: string[] = [];
    const asked = Promise.withResolvers<void>();
    forgetting(forgot, asked.promise);
    expect(
      [body().getByText("iPhone"), body().getByText("https://relay.test")]
        .length,
    ).toBe(2);
    expect(body().queryByText(STAYS_LISTED)).toBeNull();
    forgetConfirmed();
    expect([
      forgot,
      body().getByRole("status").textContent,
      (
        body().getByRole("button", {
          name: "Forget this pairing",
        }) as HTMLButtonElement
      ).disabled,
      body().queryByRole("alertdialog"),
    ]).toEqual([
      ["forgot"],
      "Asking the computer to remove this phone from its list.",
      true,
      null,
    ]);
    await act(async () => asked.resolve());
  });
});

const thisPhoneGarden = (_client: Client, reach: GardenReach) =>
  reach.settings.kind === "own" ? (
    <ThisPhoneSection phone={reach.settings.phone} />
  ) : null;

const leaving = async (script: Script, held: readonly string[]) => {
  const fake = fakeWorld(FAKE_START);
  const daemon = await sceneDaemon(
    fake,
    {
      reachable: true,
      script: { ...SCRIPT, ...script },
      stream: [fixture()],
      live: [],
    },
    held,
  );
  const keep = memoryKeep();
  keepPairing(keep, { ...daemon.sealed, device: "d-1", name: "iPhone" });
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
      named={{ name: "iPhone", device: "phone" }}
      links={fakeLinks()}
      clock={fake.clock}
      every={() => () => {}}
      garden={thisPhoneGarden}
    />,
  );
  await waitFor(() =>
    expect(
      body().getByRole("button", { name: "Forget this pairing" }),
    ).toBeDefined(),
  );
  return { fake, daemon, keep };
};

const UNPAIRED: Script = {
  "phone.unpair": () => answered({ kind: "done", done: { unpaired: "d-1" } }),
};

describe("an iPad", () => {
  test("its pairing screen says iPad wherever a phone would say phone", async () => {
    const fake = fakeWorld(FAKE_START);
    const keep = memoryKeep();
    keep.write("not a pairing");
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
        named={{ name: "iPad", device: "iPad" }}
        links={fakeLinks()}
        clock={fake.clock}
        every={() => () => {}}
        garden={garden}
      />,
    );
    expect([pairingHeading(), body().getByRole("alert").textContent]).toEqual([
      LOOKING,
      "The pairing this iPad kept could not be read, so pair this iPad again. This iPad stays listed on the computer until you remove it there.",
    ]);
  });

  test("its settings are headed This iPad, and forgetting says it asks the computer to remove this iPad", async () => {
    const fake = fakeWorld(FAKE_START);
    const daemon = await sceneDaemon(
      fake,
      {
        reachable: true,
        script: {
          ...SCRIPT,
          "phone.unpair": () =>
            answered({ kind: "done", done: { unpaired: "d-1" } }),
        },
        stream: [fixture()],
        live: [],
      },
      ["phone.unpair"],
    );
    const keep = memoryKeep();
    keepPairing(keep, { ...daemon.sealed, device: "d-1", name: "iPad" });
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
        named={{ name: "iPad", device: "iPad" }}
        links={fakeLinks()}
        clock={fake.clock}
        every={() => () => {}}
        garden={thisPhoneGarden}
      />,
    );
    await waitFor(() =>
      expect(
        body().getByRole("button", { name: "Forget this pairing" }),
      ).toBeDefined(),
    );
    forgetConfirmed();
    expect([
      document.querySelector("[data-this-phone]")?.getAttribute("aria-label"),
      body().getByRole("status").textContent,
    ]).toEqual([
      "This iPad",
      "Asking the computer to remove this iPad from its list.",
    ]);
  });
});

describe("a phone that forgets its pairing", () => {
  test("asks the computer to remove it first; when the computer answers, the phone forgets and the pairing screen says nothing of the computer's list", async () => {
    const { daemon, keep } = await leaving(UNPAIRED, []);
    forgetConfirmed();
    await waitFor(() => expect(pairingHeading()).toBe(LOOKING));
    expect([
      daemon.asked
        .map((one) => one.path)
        .filter((path) => path !== "/v1/health"),
      keep.text(),
      body().queryByRole("status"),
      body().queryByRole("alert"),
    ]).toEqual([["/v1/rpc/phone.unpair"], null, null, null]);
  });

  test("when the computer says this phone's pairing was already revoked, the phone forgets and says nothing of the computer's list", async () => {
    const { keep } = await leaving(
      { "phone.unpair": () => failed(401, "unauthorized", PHONE_REVOKED) },
      [],
    );
    forgetConfirmed();
    await waitFor(() => expect(pairingHeading()).toBe(LOOKING));
    expect([
      keep.text(),
      body().queryByRole("status"),
      body().queryByRole("alert"),
    ]).toEqual([null, null, null]);
  });

  test("when the computer refuses for another reason, the phone still forgets, and says the computer may still list it", async () => {
    const { keep } = await leaving(
      { "phone.unpair": () => failed(500, "machine", "the disk is full") },
      [],
    );
    forgetConfirmed();
    await waitFor(() =>
      expect(body().getByRole("status").textContent).toBe(UNCONFIRMED),
    );
    expect([
      keep.text(),
      document
        .querySelector("[data-phone-card]")
        ?.getAttribute("data-phone-card"),
    ]).toEqual([null, "find"]);
  });

  test("when the computer does not answer, the phone forgets once the clock runs out, and says the computer may still list it", async () => {
    const { fake, daemon, keep } = await leaving(UNPAIRED, ["phone.unpair"]);
    forgetConfirmed();
    await waitFor(() =>
      expect(daemon.asked.map((one) => one.path)).toContain(
        "/v1/rpc/phone.unpair",
      ),
    );
    expect(keep.text()).not.toBeNull();
    act(() => fake.clock.advance(UNPAIR_MS));
    await waitFor(() =>
      expect(body().getByRole("status").textContent).toBe(UNCONFIRMED),
    );
    expect(keep.text()).toBeNull();
  });
});

const replacing = async (held: readonly string[]) => {
  const fake = fakeWorld(FAKE_START);
  const keep = memoryKeep();
  const unpairs: { readonly kept: string | null; readonly dialled: number }[] =
    [];
  const script: Script = {
    ...SCRIPT,
    "phone.unpair": () => {
      unpairs.push({
        kept: keptOf(keep)?.device ?? null,
        dialled: fake.lines.dialed().length,
      });
      return answered({ kind: "done", done: { unpaired: "d-1" } });
    },
  };
  const daemon = await sceneDaemon(
    fake,
    { reachable: true, script, stream: [fixture()], live: [] },
    held,
  );
  keepPairing(keep, { ...daemon.sealed, device: "d-1", name: "iPhone" });
  const links = fakeLinks();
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
      named={{ name: "iPhone", device: "phone" }}
      links={links}
      clock={fake.clock}
      every={() => () => {}}
      garden={garden}
    />,
  );
  await waitFor(() => expect(gardenShown()).toBe(true));
  const press = async (link: string): Promise<void> => {
    links.hand(link);
    act(() => links.front());
    await waitFor(() => expect(offer()).not.toBeNull());
    fireEvent.click(
      offer()!.getByRole("button", { name: "Pair with this instead" }),
    );
  };
  return { fake, daemon, keep, unpairs, press };
};

const unpairAsked = (daemon: SceneDaemon): number =>
  daemon.asked.filter((one) => one.path === "/v1/rpc/phone.unpair").length;

describe("a phone that pairs with a link in place of its kept pairing", () => {
  test("asks the computer it was paired with before to remove it only once the new pairing is kept, on the old line before it stops, and then says nothing of that computer's list", async () => {
    const { daemon, keep, unpairs, press } = await replacing([]);
    daemon.quiet("proof");
    await press(daemon.link);
    await waitFor(() => expect(daemon.held()).toBe(1));
    expect([unpairAsked(daemon), keptOf(keep)?.device]).toEqual([0, "d-1"]);
    act(() => daemon.quiet(null));
    await waitFor(() => expect(keptOf(keep)?.device).toBe("d-2"));
    await waitFor(() => expect([offer(), gardenShown()]).toEqual([null, true]));
    expect(unpairs).toEqual([{ kept: "d-2", dialled: 2 }]);
  });

  test("asks the computer it was paired with before nothing when the new pairing fails, and the kept pairing stays whole", async () => {
    const { daemon, keep, press } = await replacing([]);
    const kept = keep.text();
    await press(daemon.link.replace(CODE, "ZZZZ2345"));
    await waitFor(() =>
      expect(offer()?.getByRole("alert").textContent).toStartWith(
        "The computer refused the pairing",
      ),
    );
    expect([unpairAsked(daemon), keep.text() === kept, gardenShown()]).toEqual([
      0,
      true,
      true,
    ]);
  });

  test("waits for the computer it was paired with before no longer than the clock allows, keeps the new pairing, and says that computer may still list this phone", async () => {
    const { fake, daemon, keep, press } = await replacing(["phone.unpair"]);
    await press(daemon.link);
    await waitFor(() => expect(unpairAsked(daemon)).toBe(1));
    expect(keptOf(keep)?.device).toBe("d-2");
    act(() => fake.clock.advance(UNPAIR_MS));
    await waitFor(() =>
      expect(offer()?.getByRole("heading").textContent).toBe(
        "Paired with the new link",
      ),
    );
    expect([
      offer()?.getByRole("status").textContent,
      keptOf(keep)?.device,
    ]).toEqual([
      "The computer this phone was paired with before did not confirm, so it may still list this phone: revoke it there if it does.",
      "d-2",
    ]);
    await waitFor(() => expect(gardenShown()).toBe(true));
  });
});

type Asked = {
  readonly command: string;
  readonly args: Readonly<Record<string, unknown>>;
};

const phoneShell = (opened: () => string | null) => {
  const asked: Asked[] = [];
  let channels = 0;
  const shell: Shell = {
    invoke: async (command, args) => {
      asked.push({ command, args });
      if (command === "shell_kind") return "phone";
      if (command === "opened_link") return opened();
      if (
        command === "phone_surface" &&
        isRecord(args.request) &&
        args.request.kind === "clear"
      )
        return {};
      throw new Error(`${command} not allowed. Plugin not found`);
    },
    lines: () => {
      channels += 1;
      return { id: channels, channel: null };
    },
  };
  return { shell, asked, channels: () => channels };
};

describe("the page in the phone app's shell", () => {
  test("asks the shell only what kind it is, the link it was opened with and its native surfaces, never draws a refusal, and pairs from that link to the garden on the press", async () => {
    const fake = fakeWorld(FAKE_START);
    const daemon = await sceneDaemon(
      fake,
      { reachable: true, script: SCRIPT, stream: [fixture()], live: [] },
      [],
    );
    let link: string | null = daemon.link;
    const { shell, asked, channels } = phoneShell(() => {
      const taken = link;
      link = null;
      return taken;
    });
    const start = await startOf(shell, () => () => {});
    if (start.kind !== "phone") throw new Error(`the start was ${start.kind}`);
    render(
      <PhoneApp
        visibility={fakeVisibility()}
        kept={keptInMemory(memoryKeep())}
        reach={{
          lines: fake.lines,
          crypto: fake.world.crypto,
          clock: fake.clock,
          unpack: null,
        }}
        ours={OURS}
        named={{ name: "iPhone", device: "phone" }}
        links={start.links}
        clock={fake.clock}
        every={() => () => {}}
        garden={garden}
      />,
    );
    await pairPressed();
    await waitFor(() => expect(gardenShown()).toBe(true));
    expect([...new Set(asked.map((one) => one.command))].sort()).toEqual([
      "opened_link",
      "phone_surface",
      "shell_kind",
    ]);
    expect([
      channels(),
      document.body.textContent?.includes("not allowed"),
    ]).toEqual([0, false]);
  });

  test("pairs and reads the garden with every HTTP request refused: the relay is dialled as wss, and the daemon's health rides the sealed line", async () => {
    const fake = fakeWorld(FAKE_START);
    const daemon = await sceneDaemon(
      fake,
      { reachable: true, script: SCRIPT, stream: [fixture()], live: [] },
      [],
    );
    const refusedHttp: string[] = [];
    const lines: StoppableLines = {
      dialUntil: (url, heard, stop) =>
        /^wss?:\/\//.test(url)
          ? fake.lines.dialUntil(url, heard, stop)
          : Promise.resolve({ kind: "unreachable", why: `${url} is refused` }),
    };
    const fetched = globalThis.fetch;
    globalThis.fetch = Object.assign(async (input: string | URL | Request) => {
      refusedHttp.push(String(input));
      throw new TypeError("refused by the content security policy");
    }, fetched);
    try {
      const links = fakeLinks();
      links.hand(daemon.link);
      render(
        <PhoneApp
          visibility={fakeVisibility()}
          kept={keptInMemory(memoryKeep())}
          reach={{
            lines,
            crypto: fake.world.crypto,
            clock: fake.clock,
            unpack: null,
          }}
          ours={OURS}
          named={{ name: "iPhone", device: "phone" }}
          links={links}
          clock={fake.clock}
          every={() => () => {}}
          garden={garden}
        />,
      );
      await pairPressed();
      await waitFor(() => expect(gardenShown()).toBe(true));
      await waitFor(() =>
        expect(daemon.asked.map((one) => one.path)).toContain("/v1/health"),
      );
    } finally {
      globalThis.fetch = fetched;
    }
    expect([
      daemon.link.includes("relay=https%3A%2F%2Frelay.test"),
      refusedHttp,
      fake.lines.dialed().every((url) => url.startsWith("wss://relay.test/")),
    ]).toEqual([true, [], true]);
  });

  test("a shell that refuses what kind it is is the Mac's window, and no shell is a browser", async () => {
    const refusing: Shell = {
      invoke: async () => Promise.reject(new Error("shell_kind not allowed")),
      lines: () => ({ id: 0, channel: null }),
    };
    expect([
      (await startOf(refusing, () => () => {})).kind,
      (await startOf(null, () => () => {})).kind,
    ]).toEqual(["window", "browser"]);
  });

  test("the shell is asked for a link when the window gains focus, when the page is shown again and when it is seen again, and no more once let go", () => {
    const seen: string[] = [];
    const stop = shownIn(window, PHONE_SHOWN)(() => seen.push("asked"));
    window.dispatchEvent(new window.Event("focus"));
    window.dispatchEvent(new window.Event("pageshow"));
    document.dispatchEvent(new window.Event("visibilitychange"));
    stop();
    window.dispatchEvent(new window.Event("focus"));
    window.dispatchEvent(new window.Event("pageshow"));
    document.dispatchEvent(new window.Event("visibilitychange"));
    expect(seen).toEqual(["asked", "asked", "asked"]);
  });

  test("on the Mac what is shown is read again when the window gains focus or is seen again, and not when the page is shown again", () => {
    const seen: string[] = [];
    const stop = shownIn(window, WINDOW_SHOWN)(() => seen.push("read"));
    window.dispatchEvent(new window.Event("focus"));
    window.dispatchEvent(new window.Event("pageshow"));
    document.dispatchEvent(new window.Event("visibilitychange"));
    stop();
    expect(seen).toEqual(["read", "read"]);
  });

  test("the phone's page gets no reach to hand on, and the Mac's window and a plain browser get the window's", () => {
    const handed: string[] = [];
    const pages = {
      phone: (links: Links) =>
        handed.push(links === PHONE_LINKS ? "phone" : "other links"),
      window: (shell: Shell | null, reach: GardenReach) =>
        handed.push(
          `${shell === null ? "browser" : "window"} ${reach === WINDOW_REACH ? "window's reach" : "other reach"}`,
        ),
      overlay: () => handed.push("overlay"),
    };
    pageFor({ kind: "phone", links: PHONE_LINKS }, pages, "");
    pageFor(
      {
        kind: "window",
        shell: {
          invoke: async () => null,
          lines: () => ({ id: 0, channel: null }),
        },
      },
      pages,
      "",
    );
    pageFor({ kind: "browser" }, pages, "");
    expect(handed).toEqual([
      "phone",
      "window window's reach",
      "browser window's reach",
    ]);
  });

  test("only a window on the Mac takes the overlay's page; the phone and a browser asked for it get their own page", () => {
    const handed: string[] = [];
    const pages = {
      phone: () => handed.push("phone"),
      window: () => handed.push("window"),
      overlay: () => handed.push("overlay"),
    };
    pageFor({ kind: "phone", links: PHONE_LINKS }, pages, "?overlay");
    pageFor(
      {
        kind: "window",
        shell: {
          invoke: async () => null,
          lines: () => ({ id: 0, channel: null }),
        },
      },
      pages,
      "?overlay",
    );
    pageFor({ kind: "browser" }, pages, "?overlay");
    expect(handed).toEqual(["phone", "overlay", "window"]);
  });

  test("the preview has no native data to clear before pairing", async () => {
    const start = await startOf(
      devPhoneShell("?phone", true, () => {}),
      () => () => {},
    );
    if (start.kind !== "phone") throw new Error("expected a phone");
    expect(await start.links.surface.ask({ kind: "clear" })).toEqual({
      kind: "done",
    });
    expect(await start.links.surface.read()).toBeNull();
  });

  test("the phone shell for trying it out is made only when the build says it is the dev server", () => {
    expect([
      devPhoneShell("?phone", false, () => {}),
      devPhoneShell("?phone", true, () => {}) === null,
      devPhoneShell("", true, () => {}),
    ]).toEqual([null, false, null]);
  });

  test("a refused opened link is no link, not words on the screen", async () => {
    const { shell } = phoneShell(() => {
      throw new Error("opened_link not allowed");
    });
    const start = await startOf(shell, () => () => {});
    expect(
      start.kind === "phone" ? await start.links.take() : "window",
    ).toBeNull();
  });
});

describe("settings on the phone", () => {
  const JUNIPER = TendyId.spelled("t-juniper");

  const settingsAs = (reach: GardenReach, data: Data) => {
    const client = fakeClient({
      reachable: true,
      script: {},
      stream: [],
      live: [],
    });
    drawnSettingsReached(reach, JUNIPER, data, {
      call: client.call,
      opensOn: AT_THE_TOP,
      appearance: RESTING_APPEARANCE,
      updates: null,
      onShown: () => {},
    });
    return client;
  };

  const IPHONE = (forget: () => Promise<void>) =>
    relayReach({
      name: "iPhone",
      relay: "https://relay.test",
      words: PHONE_WORDS,
      versions: { here: "0.0.1", computer: null, outdated: false },
      forget,
    });

  const railWords = (): readonly (string | null)[] =>
    within(body().getByRole("navigation", { name: "Settings sections" }))
      .getAllByRole("button")
      .map((one) => one.textContent);

  test("through the relay, settings is this phone and then Home's Safety: its pairing is forgotten there, and none of the computer's other sections is drawn or read", () => {
    const forgot: string[] = [];
    const client = settingsAs(
      IPHONE(async () => {
        forgot.push("forgot");
      }),
      settingsData(JUNIPER, [], "local", []),
    );
    expect([
      railWords(),
      body().queryByText("Appearance"),
      body()
        .getByRole("region", { name: "This phone" })
        .textContent?.includes("iPhone"),
      body().getByRole("region", { name: "Safety and permissions" }) !== null,
    ]).toEqual([["This phone", "Safety and permissions"], null, true, true]);
    expect([
      body().queryByRole("region", { name: "Sign-ins" }),
      body().queryByRole("region", { name: "Gardens" }),
      body().queryByRole("region", { name: "Fallbacks" }),
      document.querySelector("[data-fallback-map]"),
    ]).toEqual([null, null, null, null]);
    forgetConfirmed();
    expect([
      forgot,
      [...new Set(client.calls.map((call) => call.name))].sort(),
    ]).toEqual([["forgot"], ["settings.list"]]);
  });

  test("through the relay with no Home to reach, settings is this phone alone, with nothing down the side and nothing refused", () => {
    const client = settingsAs(
      IPHONE(async () => {}),
      {
        ...settingsData(JUNIPER, [], "local", []),
        tendies: [],
      },
    );
    expect([
      body().queryByRole("navigation", { name: "Settings sections" }),
      body()
        .getByRole("region", { name: "This phone" })
        .textContent?.includes("iPhone"),
      body().queryByRole("region", { name: "Safety and permissions" }),
      body().queryByRole("alert"),
      client.calls.map((call) => call.name),
    ]).toEqual([null, true, null, null, []]);
  });

  test("on a phone, settings is headed once, This phone and Safety run in a single column as wide as the screen, and the only width set is the page's cap, wider than any phone", async () => {
    await mounted(true);
    await waitFor(() => expect(gardenShown()).toBe(true));
    fireEvent.click(
      within(
        document.querySelector("[data-shell-side]") as HTMLElement,
      ).getByRole("button", { name: "Settings" }),
    );
    await waitFor(() =>
      expect(body().getByRole("region", { name: "This phone" })).toBeDefined(),
    );
    const panel = document.querySelector(
      '[role="tabpanel"][aria-label="Settings"]',
    ) as HTMLElement;
    const sized = [panel, ...panel.querySelectorAll<HTMLElement>("*")].flatMap(
      (one) => [
        ...one.className
          .split(/\s+/)
          .filter((token) => /^(min-|max-)?w-\[/.test(token)),
        ...(one.style.maxWidth === "" ? [] : [one.style.maxWidth]),
        ...(one.style.width === "" ? [] : [one.style.width]),
      ],
    );
    const headings = [
      ...document.querySelectorAll("h1, h2, h3, [data-page-title]"),
    ].map((one) => one.textContent);
    expect([
      headings.filter((said) => said === "Settings").length,
      headings.includes("This phone"),
      headings.includes("Safety and permissions"),
      sized,
    ]).toEqual([1, true, true, ["max-w-[1120px]"]]);
  });

  test("on the Mac Settings has its sections down the side, and none of them is this phone's", async () => {
    await act(
      async () =>
        void settingsAs(WINDOW_REACH, settingsData(JUNIPER, [], "local", [])),
    );
    expect([
      body().getByRole("navigation", { name: "Settings sections" }) !== null,
      body().queryByRole("region", { name: "This phone" }),
    ]).toEqual([true, null]);
  });
});
