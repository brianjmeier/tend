import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import { useContext, useEffect } from "react";

import {
  answered,
  failed,
  type Script,
} from "../../../../packages/client/src/fake";
import type { Client } from "../../../../packages/client/src/index";
import {
  keepPairing,
  memoryKeep,
} from "../../../../packages/client/src/pairing";
import { sceneDaemon } from "../../../../packages/client/test-support/relay-scene";
import {
  SayId,
  TendyId,
  UploadId,
} from "../../../../packages/protocol/src/index";
import { WIRE_MARK } from "../../../../packages/protocol/src/wire";
import { fixture } from "../../../../packages/view/src/fake";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { readFile } from "../../test-support/files";
import { pairingOn, phoneStorage } from "../../test-support/kept";
import { fakeVisibility } from "../../test-support/visibility";
import type { Picked } from "../composer/attachments";
import { draftsKey, sendsKey, sendsOpenKey, stashKey } from "../composer/stash";
import { keptText } from "../conversation/outgoing";
import { useOutbox } from "../conversation/use-outbox";
import type { GardenReach } from "../kit/offered";
import { NO_CAMERA } from "./camera";
import { openedOnPhone, type PairingKeeps } from "./kept";
import { memoryLast } from "./last-seen";
import { SURFACE_EVERY_MS } from "./native";
import { PhoneApp } from "./phone-app";
import { SharedContext } from "./share";
import {
  NO_SURFACE,
  type Share,
  type Surface,
  type SurfaceAsk,
} from "./surface";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");
const FILM = UploadId.spelled("film");

const picked: Picked = {
  name: "film.mov",
  mimeType: "video/quicktime",
  sizeBytes: 4,
  piece: async () => "",
  blob: null,
};

const WAITING = {
  [sendsOpenKey("window")]: JSON.stringify([MOSS]),
  [sendsKey(MOSS, "window")]: keptText([
    {
      id: SayId.spelled("say-1"),
      way: "talk",
      words: "put jam on the shelf",
      goes: "now",
      pointed: [],
      sight: null,
      slots: [{ kind: "attaching", key: FILM, picked, sent: 0, stalled: null }],
      first: false,
      handed: false,
      travel: { kind: "held" },
    },
  ]),
  [stashKey(MOSS)]: JSON.stringify(["set aside"]),
  [draftsKey("window")]: JSON.stringify({ drafts: [], unsent: [] }),
};

const SCRIPT: Script = {
  "phone.unpair": () => answered({ kind: "done", done: { unpaired: "d-1" } }),
  "files.begin": () => failed(503, "machine", "no room for it"),
  "tendies.say": () => answered({ kind: "done", done: { said: true } }),
};

function Garden({
  client,
  reach,
  keeps,
  timers,
}: {
  readonly client: Client;
  readonly reach: GardenReach;
  readonly keeps: PairingKeeps;
  readonly timers: Parameters<typeof useOutbox>[0]["timers"];
}) {
  useOutbox({
    call: client.call,
    timers,
    stashes: keeps.stashes,
    from: "window",
    files: filesOver(keeps),
  });
  useEffect(() => {
    const stop = new AbortController();
    void client.data(stop.signal, () => {}).catch(() => {});
    return () => stop.abort();
  }, [client]);
  const shared = useContext(SharedContext)?.draft ?? null;
  const { settings } = reach;
  return settings.kind === "own" ? (
    <>
      <button type="button" onClick={() => void settings.phone.forget()}>
        Forget
      </button>
      <button
        type="button"
        onClick={() => keeps.stashes(stashKey(MOSS)).write("a newer draft")}
      >
        Set aside
      </button>
      {shared === null ? null : <p data-shared="">{shared.text}</p>}
    </>
  ) : null;
}

const made = new WeakMap<
  PairingKeeps,
  Parameters<typeof useOutbox>[0]["files"]
>();
const filesOver = (keeps: PairingKeeps) => {
  const files = made.get(keeps) ?? { read: readFile, kept: keeps.sends };
  made.set(keeps, files);
  return files;
};

const waiting = async (
  surface: (asks: SurfaceAsk[]) => Surface = () => NO_SURFACE,
  held: readonly string[] = [],
) => {
  const fake = fakeWorld(FAKE_START);
  const daemon = await sceneDaemon(
    fake,
    { reachable: false, script: SCRIPT, stream: [fixture()], live: [] },
    held,
  );
  const keep = memoryKeep();
  keepPairing(keep, { ...daemon.sealed, device: "d-1", name: "iPhone" });
  const last = memoryLast({ device: "d-1", at: 1, data: fixture() });
  const phone = phoneStorage(keep, WAITING);
  await phone.ports.sends().keep(FILM, new Blob(["film"]));
  let link: string | null = null;
  let front = (): void => {};
  const looks = new Set<() => void>();
  let isFull = false;
  let isUnwritable = false;
  let slow: Promise<void> = Promise.resolve();
  const asks: SurfaceAsk[] = [];
  const links = {
    take: async () => {
      const taken = link;
      link = null;
      return taken;
    },
    shown: (again: () => void) => {
      front = again;
      return () => {};
    },
    surface: surface(asks),
    camera: NO_CAMERA,
  };
  const kept = await openedOnPhone(
    {
      ...phone.ports,
      record: {
        ...keep,
        write: (text) =>
          isUnwritable
            ? { kind: "refused", why: "the storage is full" }
            : keep.write(text),
      },
      swept: async (goes) => {
        if (isFull) throw new Error("the disk is busy");
        await slow;
        return phone.ports.swept(goes);
      },
    },
    async () => last,
  );
  render(
    <PhoneApp
      visibility={fakeVisibility()}
      kept={kept}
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
      every={(ms, look) => {
        if (ms === SURFACE_EVERY_MS) looks.add(look);
        return () => looks.delete(look);
      }}
      garden={(client, reach, keeps) => (
        <Garden
          client={client}
          reach={reach}
          keeps={keeps}
          timers={fake.clock}
        />
      )}
    />,
  );
  const body = within(document.body);
  await waitFor(() =>
    expect(body.queryByRole("button", { name: "Forget" })).not.toBeNull(),
  );
  const device = (): string | null => {
    const read = pairingOn(keep);
    return read.kind === "kept" ? read.pairing.device : null;
  };
  const passes = (seconds: number) =>
    act(async () => {
      for (let second = 0; second < seconds; second += 1) {
        fake.clock.advance(1_000);
        await new Promise((resolve) => setImmediate(resolve));
      }
    });
  const until = (holds: () => void): Promise<void> =>
    waitFor(
      async () => {
        await passes(1);
        holds();
      },
      { timeout: 4_000, interval: 5 },
    );
  const gardensAsked = (): number =>
    daemon.asked.filter(({ path }) => path === "/v1/data/stream").length;
  return {
    asks,
    body,
    daemon,
    last,
    device,
    until,
    drops: () => act(async () => void fake.lines.drop()),
    unpaired: async () => {
      daemon.unpairs();
      daemon.answering(true);
      await until(() =>
        expect(
          body.getByRole("heading", {
            name: "This phone is not paired any more",
          }),
        ).toBeDefined(),
      );
    },
    slows: () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      slow = promise;
      return {
        ends: () => act(async () => resolve()),
        isLate: () => act(async () => phone.clock.advance(10_000)),
      };
    },
    /** The phone's own side is looked at, as it is every few seconds. */
    looks: () =>
      act(async () => {
        looks.forEach((look) => look());
        await new Promise((resolve) => setImmediate(resolve));
      }),
    refusesRecords: () => {
      isUnwritable = true;
    },
    storageFails: (now: boolean) => {
      isFull = now;
    },
    keptHere: () => [...phone.held.values()],
    arrives: async () => {
      link = daemon.link;
      await act(async () => front());
    },
    offers: async () => {
      link = daemon.link;
      await act(async () => front());
      daemon.answering(true);
      fireEvent.click(
        await body.findByRole("button", { name: "Pair with this instead" }),
      );
    },
    front: () => act(async () => front()),
    left: () => ({
      written: Object.keys(WAITING).filter((key) => phone.held.has(key)),
      files: phone.files.size,
    }),
    sent: () =>
      daemon.asked
        .map(({ path }) => path.replace("/v1/rpc/", ""))
        .filter((path) => path === "files.begin" || path === "tendies.say"),
    forgets: async () => {
      fireEvent.click(body.getByRole("button", { name: "Forget" }));
      await until(() => expect(device()).toBeNull());
    },
    pairs: async (press: string) => {
      link = daemon.link;
      await act(async () => front());
      daemon.answering(true);
      fireEvent.click(await body.findByRole("button", { name: press }));
      await waitFor(() => expect(device()).toBe("d-2"));
      await until(() => expect(gardensAsked()).toBeGreaterThan(0));
      await passes(60);
    },
  };
};

const NONE = { written: [], files: 0 };

const LEFT_OVER = "This phone could not remove everything it kept before this";

const notice = (): string | null =>
  [...document.querySelectorAll("[data-phone-offer]")]
    .map((sheet) => sheet.textContent)
    .find((text) => text?.includes(LEFT_OVER)) ?? null;

const shown = (): string | null =>
  document.querySelector("[data-shared]")?.textContent ?? null;

/** A phone whose own side holds a share, and clears it only once it is let. */
const nativeHolding = (first: string) => {
  let refuses = true;
  let share: Share | null = {
    id: "3f8b1b52-8d0e-4c1a-9d55-0f5f0a1c2b3d",
    text: first,
  };
  return {
    lets: () => {
      refuses = false;
    },
    shares: (text: string) => {
      share = { id: "5a1c0c4e-2f3b-4f6e-8b7a-6d2e9f0b1c2d", text };
    },
    surface: (asks: SurfaceAsk[]): Surface => ({
      ...NO_SURFACE,
      read: async () => ({
        platform: "ios",
        push: { kind: "off" },
        pin: null,
        bubble: false,
        open: null,
        share,
        talk: null,
        assistant: "unavailable",
        update: false,
      }),
      ask: async (ask) => {
        asks.push(ask);
        if (ask.kind !== "clear") return { kind: "done" };
        if (refuses) return { kind: "refused", why: "not now" };
        share = null;
        return { kind: "done" };
      },
    }),
  };
};

test("a message with a file that waits goes once the computer answers its own pairing", async () => {
  const phone = await waiting();
  expect(phone.left()).toEqual({ written: Object.keys(WAITING), files: 1 });
  phone.daemon.answering(true);
  await phone.until(() => expect(phone.sent()).toContain("files.begin"));
});

test("Forget removes what waits to be sent, and a new pairing with the same computer begins nothing of it", async () => {
  const phone = await waiting();
  await phone.forgets();
  expect([phone.left(), phone.last.held()]).toEqual([NONE, null]);
  await phone.pairs("Pair with the computer");
  expect([phone.left(), phone.sent()]).toEqual([NONE, []]);
});

test("pairing with another link instead removes what waited for the pairing before", async () => {
  const phone = await waiting();
  await phone.pairs("Pair with this instead");
  expect([phone.left(), phone.sent()]).toEqual([NONE, []]);
});

test("a computer that says the phone is not paired any more empties the phone, its own side too, while the pairing is still shown", async () => {
  const phone = await waiting((asks) => ({
    ...NO_SURFACE,
    ask: async (ask) => {
      asks.push(ask);
      return { kind: "done" };
    },
  }));
  await phone.unpaired();
  expect([
    phone.left(),
    phone.last.held(),
    phone.sent(),
    phone.asks.filter(({ kind }) => kind === "clear").length,
    phone.device(),
  ]).toEqual([NONE, null, [], 1, "d-1"]);
  fireEvent.click(phone.body.getByRole("button", { name: "Pair again" }));
  await phone.pairs("Pair with the computer");
  expect([phone.left(), phone.sent()]).toEqual([NONE, []]);
});

test("Forget that could not remove everything says so, and finishes when the app is opened again", async () => {
  const phone = await waiting();
  phone.storageFails(true);
  await phone.forgets();
  expect(phone.body.getByRole("alert").textContent).toBe(
    "This phone forgot its pairing, but could not remove everything it kept: the disk is busy. Tend tries again each time you open it. The computer did not confirm, so it may still list this phone: revoke it there if it does.",
  );
  expect(phone.left()).toEqual({ written: [], files: 1 });
  phone.storageFails(false);
  await phone.front();
  await phone.until(() =>
    expect([phone.left(), phone.body.queryByRole("alert")]).toEqual([
      NONE,
      null,
    ]),
  );
});

test("a new pairing that cannot be saved leaves the old one with all that waits, and asks its computer to take the phone off again", async () => {
  const phone = await waiting();
  phone.refusesRecords();
  await phone.offers();
  await phone.until(() =>
    expect(phone.body.getByRole("alert").textContent).toContain(
      "could not keep the pairing: the storage is full",
    ),
  );
  expect([
    phone.device(),
    phone.left(),
    phone.daemon.asked.some(({ path }) => path === "/v1/rpc/phone.unpair"),
    document.body.textContent?.includes("stays listed"),
  ]).toEqual(["d-1", { written: Object.keys(WAITING), files: 1 }, true, false]);
  await phone.until(() => expect(phone.sent()).toContain("files.begin"));
});

test("a clean-up that fails never holds up the new pairing: it is on the phone, keeps what is written for it, and says what is still there until it is gone", async () => {
  const phone = await waiting();
  phone.storageFails(true);
  await phone.pairs("Pair with this instead");
  expect(document.body.textContent).toContain(
    "This phone could not remove everything it kept before this pairing: the disk is busy.",
  );
  fireEvent.click(phone.body.getByRole("button", { name: "Set aside" }));
  expect([phone.keptHere().includes("a newer draft"), phone.sent()]).toEqual([
    true,
    [],
  ]);
  phone.storageFails(false);
  await phone.front();
  await phone.until(() => expect(notice()).toBeNull());
  expect([phone.left(), phone.keptHere().includes("a newer draft")]).toEqual([
    NONE,
    true,
  ]);
});

test("the phone's own side refusing to clear never puts the old pairing back, and it is asked again until it has", async () => {
  let refuses = true;
  const phone = await waiting((asks) => ({
    ...NO_SURFACE,
    ask: async (ask) => {
      asks.push(ask);
      return ask.kind === "clear" && refuses
        ? { kind: "refused", why: "not now" }
        : { kind: "done" };
    },
  }));
  await phone.pairs("Pair with this instead");
  const clears = () => phone.asks.filter(({ kind }) => kind === "clear").length;
  expect([
    phone.device(),
    document.body.textContent?.includes("stays paired as it was"),
    document.body.textContent?.includes("not now"),
  ]).toEqual(["d-2", false, true]);
  fireEvent.click(phone.body.getByRole("button", { name: "Set aside" }));
  refuses = false;
  await phone.front();
  await phone.until(() => expect(phone.left()).toEqual(NONE));
  const asked = clears();
  await phone.front();
  expect([phone.keptHere().includes("a newer draft"), clears()]).toEqual([
    true,
    asked,
  ]);
});

test("a second link waits while the phone moves to the first, which it is then on", async () => {
  const phone = await waiting(() => NO_SURFACE, ["phone.unpair"]);
  phone.daemon.answering(true);
  await phone.until(() => expect(phone.sent()).toContain("files.begin"));
  await phone.offers();
  await waitFor(() => expect(phone.device()).toBe("d-2"));
  await phone.arrives();
  const during = phone.body.queryByRole("button", {
    name: "Pair with this instead",
  });
  await phone.until(() =>
    expect(
      phone.body.queryByRole("button", { name: "Pair with this instead" }),
    ).not.toBeNull(),
  );
  expect([during, phone.device(), phone.left()]).toEqual([null, "d-2", NONE]);
});

test("while the phone's own side has not cleared, a new pairing finds nothing of what it holds, and what is shared after it has is the new pairing's", async () => {
  const native = nativeHolding("shared for the old computer");
  const phone = await waiting(native.surface);
  await phone.until(() => expect(shown()).toBe("shared for the old computer"));
  await phone.pairs("Pair with this instead");
  await phone.looks();
  expect([phone.device(), shown(), notice()?.includes("not now")]).toEqual([
    "d-2",
    null,
    true,
  ]);
  native.lets();
  await phone.front();
  await phone.until(() => expect(notice()).toBeNull());
  native.shares("shared for the new one");
  await phone.looks();
  await phone.until(() => expect(shown()).toBe("shared for the new one"));
});

test("a first pairing says that the phone's own side has not cleared, until it has", async () => {
  const native = nativeHolding("shared for the old computer");
  const phone = await waiting(native.surface);
  await phone.forgets();
  await phone.pairs("Pair with the computer");
  expect([phone.device(), notice()?.includes("not now"), shown()]).toEqual([
    "d-2",
    true,
    null,
  ]);
  native.lets();
  await phone.front();
  await phone.until(() => expect(notice()).toBeNull());
});

test("a notice put away stays away while Tend tries again", async () => {
  const phone = await waiting();
  phone.storageFails(true);
  await phone.pairs("Pair with this instead");
  expect(notice()).not.toBeNull();
  fireEvent.click(phone.body.getByRole("button", { name: "Close" }));
  await phone.front();
  expect(notice()).toBeNull();
});

test("a garden still shown after its pairing was let go writes no draft", async () => {
  const phone = await waiting();
  phone.daemon.answering(true);
  await phone.until(() => expect(phone.sent()).toContain("files.begin"));
  phone.daemon.unpairs();
  await phone.drops();
  await phone.unpaired();
  await phone.until(() => expect(phone.left()).toEqual(NONE));
  fireEvent.click(phone.body.getByRole("button", { name: "Set aside" }));
  expect([phone.left(), phone.keptHere().includes("a newer draft")]).toEqual([
    NONE,
    false,
  ]);
});

test("a clean-up that was too slow to be waited for, and ends later, takes its notice away as Tend is opened", async () => {
  const phone = await waiting();
  const storage = phone.slows();
  await phone.pairs("Pair with this instead");
  await storage.isLate();
  await phone.until(() =>
    expect(notice()).toContain("its storage did not answer in time"),
  );
  await storage.ends();
  await phone.until(() => expect(phone.left()).toEqual(NONE));
  await phone.front();
  await phone.until(() => expect(notice()).toBeNull());
});
