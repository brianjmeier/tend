import "../../test-support/dom";
import { TURNS_AT_ONCE } from "../../test-support/garden-app-harness";

import { afterEach, expect, test } from "bun:test";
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
  wireLines,
  type Script,
} from "../../../../packages/client/src/fake";
import type { Client } from "../../../../packages/client/src/index";
import {
  keepPairing,
  memoryKeep,
} from "../../../../packages/client/src/pairing";
import { sceneDaemon } from "../../../../packages/client/test-support/relay-scene";
import {
  CallId,
  FileId,
  projectCard,
  projectQuestionKey,
  SayId,
  TendyId,
  type Json,
} from "../../../../packages/protocol/src/index";
import { WIRE_MARK } from "../../../../packages/protocol/src/wire";
import {
  FIXTURE_NOW,
  fixture,
  fixtureBodies,
} from "../../../../packages/view/src/fake";
import { homeOf, type Data } from "../../../../packages/view/src/index";
import {
  FAKE_START,
  fakeWorld,
  manualClock,
  seqIds,
} from "../../../../packages/world/src/fake";
import { RESTING_APPEARANCE } from "../../test-support/appearance";
import { pickingNothing } from "../../test-support/files";
import { answersBodies } from "../../test-support/pages";
import { heldScreens } from "../../test-support/screens";
import { keptDraft } from "../../test-support/drafts";
import { fakeScroll } from "../../test-support/scroll";
import { memoryNotes } from "../../test-support/starts";
import { keptInMemory } from "../../test-support/kept";
import { fakeVisibility } from "../../test-support/visibility";
import { NO_ALERTS } from "../asks/alerts";
import {
  draftsKey,
  sendsKey,
  sendsOpenKey,
  type Stashes,
} from "../composer/stash";
import { DRAFT_SAVE_MS } from "../conversation/draft";
import { keptText } from "../conversation/outgoing";
import { seenKey } from "../descriptions/seen-key";
import { revealInBrowser } from "../files/downloads";
import { ASK_CLOSED, GardenApp, HOME_OPENING } from "../garden-app";
import type { GardenReach } from "../kit/offered";
import { storedOver } from "../stored/stored";
import { LOOKED_KEY } from "../talks/use-talks";
import { NO_CAMERA } from "./camera";
import { GOES_EARLY, memoryLast } from "./last-seen";
import { PhoneApp } from "./phone-app";
import { NO_SURFACE } from "./surface";
import {
  DATA_STREAM,
  PACKED_DATA_STREAM,
} from "../../../../packages/protocol/src/phone";
import { realUnpack } from "../../../../packages/world/src/real-unpack";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");
const HOME_ASK = CallId.spelled("ask-home");
const DRAFT = "a draft the computer kept";

const body = () => within(document.body);
const waits = () => document.querySelectorAll("[data-waits-here]").length;
const box = () =>
  document.querySelector<HTMLTextAreaElement>("[data-composer] textarea");

/** The gardens before Moss drew its plan anew, so its board reads as an older one. */
const older = (now: Data): Data => ({
  ...now,
  drawn: now.drawn.map((one) =>
    one.by === MOSS ? { ...one, at: "2026-11-01T08:00:00.000Z" } : one,
  ),
});

const opened = async ({
  stored = {},
  kept = {},
  copy = older(fixture()),
  packs = null,
}: {
  readonly stored?: Record<string, Json>;
  readonly kept?: Record<string, string>;
  readonly copy?: Data;
  /** What the computer answers a phone that asks for the gardens packed; null is a phone that never asks. */
  readonly packs?: 404 | null;
} = {}) => {
  const fake = fakeWorld(FAKE_START);
  const clock = manualClock(FIXTURE_NOW);
  const box = keptDraft(DRAFT);
  const values = new Map(Object.entries(stored));
  const drafts: string[] = [];
  const script: Script = {
    "tendies.transcript": () =>
      answered({ rows: [], older: null, newer: null }),
    "boards.page": answersBodies(fixtureBodies()),
    "tendies.picks": () => answered({ entries: [], ladders: ["agents"] }),
    "tendies.heldDraft": () => answered(box.held()),
    "tendies.replaceDraft": ({ version, draft }) => {
      const held = box.replace(version, draft);
      if (held.draft === draft) drafts.push(draft);
      return answered(held);
    },
    "tendies.say": () => answered({ kind: "done", done: { said: true } }),
    "stored.read": ({ key }) => answered({ value: values.get(key) ?? null }),
    "stored.write": ({ key, value }) => {
      if (value === null) values.delete(key);
      else values.set(key, value);
      return answered({ kind: "done", done: { stored: key } });
    },
    "stored.next": ({ held }) => {
      const news = held.find(({ heard }) => heard.kind === "nothing");
      return news === undefined
        ? answered({ kind: "replaced" })
        : answered({
            kind: "changed",
            key: news.key,
            value: values.get(news.key) ?? null,
          });
    },
  };
  const daemon = await sceneDaemon(
    fake,
    { reachable: false, script, stream: [], live: [] },
    [],
  );
  if (packs !== null) daemon.refusePacked(packs);
  const keep = memoryKeep();
  keepPairing(keep, { ...daemon.sealed, device: "d-1", name: "iPhone" });
  const notes = new Map(Object.entries(kept));
  const stashes: Stashes = (key) => ({
    read: () => notes.get(key) ?? null,
    write: (text) => void notes.set(key, text),
  });
  const screens = heldScreens("phone", "one");
  const ids = seqIds();
  const storeds = new WeakMap<Client, ReturnType<typeof storedOver>>();
  const storedFor = (client: Client) => {
    const held =
      storeds.get(client) ?? storedOver(client.call, clock, "the phone");
    storeds.set(client, held);
    return held;
  };
  const scroll = fakeScroll();
  const visibility = fakeVisibility();
  const starts = memoryNotes().notes;
  render(
    <PhoneApp
      visibility={visibility}
      kept={keptInMemory(
        keep,
        memoryLast({ device: "d-1", at: 1, data: copy }),
      )}
      reach={{
        lines: fake.lines,
        crypto: fake.world.crypto,
        clock: fake.clock,
        unpack: packs === null ? null : realUnpack(),
      }}
      ours={{ wire: WIRE_MARK, version: "0.1.1" }}
      named={{ name: "iPhone", device: "phone" }}
      links={{
        take: async () => null,
        shown: () => () => {},
        surface: NO_SURFACE,
        camera: NO_CAMERA,
      }}
      clock={fake.clock}
      every={() => () => {}}
      garden={(client: Client, reach: GardenReach) => (
        <GardenApp
          practice={null}
          stashes={stashes}
          stored={storedFor(client)}
          starts={starts}
          client={client}
          clock={clock}
          every={() => () => {}}
          opening={HOME_OPENING}
          viewer={{ timeZone: "UTC", locale: "en-US" }}
          outside={{
            open: () => {},
            copy: async () => {},
            file: async () => ({ kind: "opened" }),
          }}
          leaves={{ random: () => 0, still: () => true }}
          turn={TURNS_AT_ONCE}
          appearance={RESTING_APPEARANCE}
          ids={ids}
          scroll={scroll}
          visibility={visibility}
          files={pickingNothing}
          reveal={revealInBrowser}
          alerts={NO_ALERTS}
          updates={null}
          overlay={null}
          screens={screens}
          reach={reach}
          platform="other"
        />
      )}
    />,
  );
  await waitFor(() =>
    expect(body().queryByRole("tabpanel", { name: "Home" })).not.toBeNull(),
  );
  const rests = async (ms: number) => {
    for (let turn = 0; turn < 10; turn += 1)
      await act(async () => {
        clock.advance(ms / 10);
        await new Promise((resolve) => setImmediate(resolve));
      });
  };
  const calls = (): readonly string[] =>
    daemon.asked.flatMap(({ path }) =>
      path === "/v1/health" || path.startsWith(DATA_STREAM)
        ? []
        : [path.replace("/v1/rpc/", "")],
    );
  return {
    calls,
    streams: () =>
      daemon.asked
        .map(({ path }) => path)
        .filter((path) => path.startsWith(DATA_STREAM)),
    drafts,
    values,
    notes,
    rests,
    banner: () => document.querySelector("[data-phone-line]"),
    word: () =>
      document.querySelector("[data-line-word]")?.getAttribute("aria-label") ??
      null,
    late: async () => {
      for (let second = 0; second < 6; second += 1)
        await act(async () => {
          fake.clock.advance(1_000);
          await new Promise((resolve) => setImmediate(resolve));
        });
    },
    presses: async (name: RegExp | string) => {
      fireEvent.click(body().getAllByRole("button", { name })[0]!);
      await rests(100);
    },
    lineUp: async () => {
      daemon.answering(true);
      await waitFor(
        async () => {
          await act(async () => fake.clock.advance(1_000));
          expect(daemon.asked.map(({ path }) => path)).toContain(
            "/v1/data/stream",
          );
        },
        { timeout: 4_000, interval: 5 },
      );
    },
    gardens: async () => {
      act(() => daemon.tell(`${wireLines([fixture()])[0]!}\n`));
      await waitFor(() => expect(waits()).toBe(0));
      await rests(100);
    },
  };
};

test.each([
  ["", null],
  [" of an older version, which has no packed stream", 404],
] as const)(
  "on a kept copy, a chat, a board and a question wait for the computer%s, and nothing the phone does by itself reaches the computer before the gardens do",
  async (_version, packs) => {
    const phone = await opened({ packs });
    await phone.presses(/^Moss/);
    expect([
      body().getByText("Moss’s chat opens when the computer answers.") !== null,
      box(),
      waits(),
    ]).toEqual([true, null, 1]);
    await phone.presses(/^Board/);
    expect(
      body().getByText("Moss’s board opens when the computer answers."),
    ).toBeDefined();
    await phone.presses("Close board");
    await phone.presses("Conversations");
    fireEvent.click(document.querySelector("[data-need-from='t-tidal-wren']")!);
    await phone.rests(100);
    expect([
      body().getByText("Linden’s chat opens when the computer answers.") !==
        null,
      body().queryByRole("dialog"),
    ]).toEqual([true, null]);
    await phone.lineUp();
    await phone.rests(120_000);
    await phone.late();
    expect(phone.calls().filter((name) => !(name in GOES_EARLY))).toEqual([]);
    expect([phone.banner(), phone.word()]).toEqual([
      null,
      expect.stringMatching(/^Catching up as of /),
    ]);
    await phone.gardens();
    await waitFor(() =>
      expect(body().queryByRole("dialog", { name: "Question" })).not.toBeNull(),
    );
    await waitFor(() => expect(box()?.value).toBe(DRAFT));
    expect([phone.banner(), phone.word()]).toEqual([null, null]);
    const once = (call: string): number =>
      phone.calls().filter((name) => name === call).length;
    expect([once("tendies.heldDraft"), once("/v1/live")]).toEqual([1, 1]);
    expect(phone.streams()).toEqual(
      packs === null ? [DATA_STREAM] : [PACKED_DATA_STREAM, DATA_STREAM],
    );
  },
);

test("a draft the computer kept is in the box before a word can be typed over it, though its chat was opened before the line first failed to come up", async () => {
  const phone = await opened();
  await phone.presses(/^Moss/);
  await phone.lineUp();
  await phone.rests(10_000);
  expect(box()).toBeNull();
  await phone.gardens();
  await waitFor(() => expect(box()?.value).toBe(DRAFT));
  fireEvent.change(box()!, { target: { value: `${DRAFT}, and more` } });
  await phone.rests(DRAFT_SAVE_MS * 2);
  await waitFor(() => expect(phone.drafts).toEqual([`${DRAFT}, and more`]));
});

test("what the person has read on a board stays read when the board was opened on an older copy of it", async () => {
  const first = await opened();
  await first.lineUp();
  await first.gardens();
  await first.presses(/^Moss/);
  await first.presses(/^Board/);
  await waitFor(() => expect(first.values.has(seenKey(MOSS))).toBe(true));
  const read = first.values.get(seenKey(MOSS))!;
  expect(Object.keys(read as object).length).toBeGreaterThan(0);
  cleanup();
  const phone = await opened({ stored: { [seenKey(MOSS)]: read } });
  await phone.presses(/^Moss/);
  await phone.presses(/^Board/);
  await phone.lineUp();
  await phone.rests(60_000);
  await phone.gardens();
  await phone.rests(60_000);
  expect(phone.values.get(seenKey(MOSS))).toEqual(read);
});

test("a chat that waits shows what the person wrote for it that has not gone yet, and still lets them go back", async () => {
  const phone = await opened({
    kept: {
      [sendsOpenKey("window")]: JSON.stringify([MOSS]),
      [sendsKey(MOSS, "window")]: keptText([
        {
          id: SayId.spelled("say-1"),
          way: "talk",
          words: "put jam on the shelf",
          goes: "now",
          pointed: [],
          sight: null,
          slots: [
            {
              kind: "attached",
              key: "up-1",
              file: {
                id: FileId.spelled("file-1"),
                name: "shelf.pdf",
                mimeType: "application/pdf",
                sizeBytes: 9,
              },
              picked: null,
            },
          ],
          first: false,
          handed: false,
          travel: { kind: "held" },
        },
      ]),
      [draftsKey("window")]: JSON.stringify({
        drafts: [
          {
            id: "draft-1",
            letter: {
              kind: "comments",
              to: MOSS,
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
      }),
    },
  });
  await phone.presses(/^Moss/);
  const here = within(
    await body().findByRole("list", { name: "Written here" }),
  );
  expect(here.getAllByRole("listitem").map((one) => one.textContent)).toEqual([
    expect.stringMatching(/^put jam on the shelf\nshelf\.pdf/),
    "Is this shelf level?Comment not sent yet",
  ]);
  await phone.late();
  expect([
    phone.banner(),
    phone.word(),
    document.querySelectorAll(
      "[data-faces] [aria-current=page] [data-line-word]",
    ).length,
  ]).toEqual([null, expect.stringMatching(/^Not connected as of /), 1]);
  await phone.lineUp();
  for (let turn = 0; turn < 40 && phone.calls().length === 0; turn += 1)
    await phone.rests(5_000);
  expect(phone.calls()).toEqual(["tendies.say"]);
  await phone.presses("Conversations");
  expect(waits()).toBe(0);
});

test("Stop is not offered on a kept copy, so what the person wrote before still goes and nothing is stopped from an older view", async () => {
  const phone = await opened({
    kept: {
      [sendsOpenKey("window")]: JSON.stringify([MOSS]),
      [sendsKey(MOSS, "window")]: keptText([
        {
          id: SayId.spelled("say-1"),
          way: "talk",
          words: "put jam on the shelf",
          goes: "now",
          pointed: [],
          sight: null,
          slots: [],
          first: false,
          handed: false,
          travel: { kind: "held" },
        },
      ]),
    },
  });
  await phone.presses(/^Moss/);
  await body().findByRole("list", { name: "Written here" });
  fireEvent.keyDown(document.body, { key: "Escape" });
  await phone.rests(100);
  await phone.lineUp();
  for (let turn = 0; turn < 40 && phone.calls().length === 0; turn += 1)
    await phone.rests(5_000);
  expect(phone.calls()).toEqual(["tendies.say"]);
});

test("New Tendy is not offered on a kept copy, where the garden it would start in may have ended, and is once the gardens are current", async () => {
  const phone = await opened();
  const offered = () =>
    body().queryAllByRole("button", { name: /^New Tendy/ }).length > 0;
  const kept = offered();
  await phone.lineUp();
  await phone.gardens();
  await waitFor(() => expect(offered()).toBe(true));
  expect(kept).toBe(false);
});

test("the list says nothing is new, and marks nothing as looked at, from an older copy", async () => {
  const phone = await opened();
  await phone.lineUp();
  await phone.rests(10_000);
  expect(phone.notes.get(LOOKED_KEY)).toBeUndefined();
  await phone.gardens();
  await waitFor(() => expect(phone.notes.has(LOOKED_KEY)).toBe(true));
  expect(body().queryAllByRole("button", { name: /, new$/ })).toHaveLength(0);
});

/** The same gardens with one question asked by Home's own Tendy. */
const homeAsks = (now: Data): Data => ({
  ...now,
  asks: now.asks.map((one, at) =>
    at === 0 ? { ...one, id: HOME_ASK, from: homeOf(now)!.id } : one,
  ),
});

test("a question tapped on a kept copy opens nothing once the person has gone back to the list, Home's own too, and says so when it is no longer open", async () => {
  const phone = await opened({ copy: homeAsks(fixture()) });
  const asked = () =>
    document.querySelector<HTMLElement>(
      `[data-need-from='${homeOf(fixture())!.id}']`,
    )!;
  fireEvent.click(asked());
  await phone.rests(100);
  expect(waits()).toBe(1);
  await phone.presses("Conversations");
  await phone.lineUp();
  await phone.gardens();
  await phone.rests(1_000);
  expect([
    body().queryByRole("dialog"),
    body().queryByText(ASK_CLOSED),
  ]).toEqual([null, null]);
  cleanup();
  const again = await opened({ copy: homeAsks(fixture()) });
  fireEvent.click(asked());
  await again.rests(100);
  await again.lineUp();
  await again.gardens();
  await waitFor(() => expect(body().getByText(ASK_CLOSED)).toBeDefined());
});

test("a question about a project's own settings shows nothing of what the project runs on a kept copy, and is not opened once it was answered elsewhere", async () => {
  const runs = "./setup.sh --from-the-copy";
  const copy = homeAsks(fixture());
  const phone = await opened({
    copy: {
      ...copy,
      asks: copy.asks.map((one) =>
        one.id === HOME_ASK
          ? {
              ...one,
              askedBy: "reminder" as const,
              key: projectQuestionKey("github.com/acme/shop", "v1"),
              context: projectCard({
                lines: [{ says: "When an agent starts, runs", code: runs }],
                folds: [],
              }),
            }
          : one,
      ),
    },
  });
  const shows = () => document.body.textContent?.includes(runs);
  expect(shows()).toBe(false);
  fireEvent.click(
    document.querySelector<HTMLElement>(
      `[data-need-from='${homeOf(fixture())!.id}']`,
    )!,
  );
  await phone.rests(100);
  expect([waits(), shows(), body().queryByRole("dialog")]).toEqual([
    1,
    false,
    null,
  ]);
  await phone.lineUp();
  await phone.gardens();
  await waitFor(() => expect(body().getByText(ASK_CLOSED)).toBeDefined());
  expect(shows()).toBe(false);
});
