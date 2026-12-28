import "../../test-support/dom";

import { OnTheMac } from "../../test-support/reach";
import { useOutboxIn } from "../../test-support/outbox";
import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { useState } from "react";

import {
  answered,
  failed,
  fakeClient,
  type FakeClient,
  type Frame,
} from "../../../../packages/client/src/fake";
import {
  Effort,
  LadderName,
  ModelId,
  ProgramName,
  RoleId,
  TendyId,
  type Pickable,
  type PinnedOn,
  type TendyHosting,
} from "../../../../packages/protocol/src/index";
import type { Data } from "../../../../packages/view/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import {
  manualClock,
  seqIds,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import { stashKey } from "../composer/stash";
import type { Notice } from "../kit/refusal";
import { TimersContext } from "../kit/tip";
import { NOWHERE, type Place } from "../shell/tabs";
import { ScrollContext } from "../transcript/scroll";
import { fakeScroll } from "../../test-support/scroll";
import { pickingNothing } from "../../test-support/files";
import { UNSAID } from "../../test-support/picker";
import {
  NOT_POINTING,
  NOTHING_HELD,
  Talk,
  type Boxes,
  type Held,
} from "./conversation";
import { keptDraft, type KeptDraft } from "../../test-support/drafts";
import { ANSWER_PATIENCE_MS } from "../retry";
import { DRAFT_SAVE_MS } from "./draft";
import { UNSAVED } from "./use-draft";
import { VisibilityContext } from "../transcript/visibility";
import {
  fakeVisibility,
  type FakeVisibility,
} from "../../test-support/visibility";
import { stopsOf } from "./stop";

afterEach(cleanup);

const body = () => within(document.body);

const REED = TendyId.spelled("t-reed");
const MOSS = TendyId.spelled("t-moss");

const LEVELS = [
  Effort.spelled("low"),
  Effort.spelled("medium"),
  Effort.spelled("high"),
];

const offerOf = (efforts: readonly Effort[]) => ({
  id: ModelId.spelled("opus-x"),
  name: "Opus X",
  efforts,
  defaultEffort: null,
  preferred: true,
  ...UNSAID,
});

const picksOf = (efforts: readonly Effort[]): Pickable => ({
  entries: [
    {
      name: ProgramName.spelled("claude-code"),
      kind: "claude-code",
      shown: "Claude Code",
      on: true,
      models: {
        listed: { models: [offerOf(efforts)], at: "2026-11-18T09:00:00.000Z" },
        failed: null,
      },
      accounts: [],
    },
  ],
  ladders: [LadderName.spelled("default")],
  maps: [],
  banned: [],
});

const hostingOn = (effort: string | null): TendyHosting => ({
  displayName: "Thistle",
  alive: true,
  role: RoleId.spelled("builder"),
  pinned: null,
  ladders: [LadderName.spelled("default")],
  steps: [],
  worktree: false,
  facts: [],
  limit: null,
  usage: [],
  runsOn: {
    program: ProgramName.spelled("claude-code"),
    credential: null,
    model: "opus-x",
    modelShown: "opus-x",
    effort,
  },
  programs: [
    {
      name: ProgramName.spelled("claude-code"),
      kind: "claude-code",
      shown: "Claude Code",
    },
  ],
  can: { steer: false, compact: true },
  commands: [],
  widgets: [],
  continues: false,
});

type Daemon = {
  readonly kept: KeptDraft;
  draft: string;
  readonly saves: string[];
  readonly failures: Frame[];
  sent: readonly string[];
  readonly said: unknown[];
  hosting: TendyHosting;
  hostingRefused: string | null;
  picks: Pickable;
  readonly pins: PinnedOn[];
};

const daemonOf = (): Daemon => ({
  ...{ kept: keptDraft("") },
  get draft() {
    return this.kept.draft;
  },
  set draft(words) {
    this.kept.draft = words;
  },
  saves: [],
  failures: [],
  sent: [],
  said: [],
  hosting: hostingOn("low"),
  hostingRefused: null,
  picks: picksOf(LEVELS),
  pins: [],
});

const clientOf = (
  daemon: Daemon,
  over: Parameters<typeof fakeClient>[0]["script"] = {},
): FakeClient =>
  fakeClient({
    reachable: true,
    stream: [],
    live: [
      {
        kind: "stand",
        epoch: "e-1",
        n: 0,
        page: { rows: [], older: null, newer: null },
        open: [],
        queued: [],
      },
    ],
    script: {
      "tendies.heldDraft": () => answered(daemon.kept.held()),
      "tendies.replaceDraft": ({ version, draft }) => {
        const failure = daemon.failures.shift();
        if (failure !== undefined) return failure;
        const was = daemon.draft;
        const held = daemon.kept.replace(version, draft);
        if (held.draft !== was) daemon.saves.push(held.draft);
        return answered(held);
      },
      "tendies.sent": () => answered(daemon.sent),
      "tendies.say": (input) => {
        daemon.said.push({ words: input.words, goes: input.goes });
        return answered({ kind: "done", done: { said: true } });
      },
      "tendies.hosting": () =>
        daemon.hostingRefused === null
          ? answered(daemon.hosting)
          : failed(503, "unreachable", daemon.hostingRefused),
      "tendies.picks": () => answered(daemon.picks),
      "tendies.pin": ({ on }) => {
        daemon.pins.push(on);
        if (on.kind === "route")
          daemon.hosting = {
            ...daemon.hosting,
            runsOn: {
              program: on.route.program,
              credential: on.route.credential,
              model: on.route.model,
              modelShown: on.route.model,
              effort: on.route.effort,
            },
          };
        return answered({ kind: "done", done: { pinned: true } });
      },
      ...over,
    },
  });

const NO_BOXES: Boxes = { hold: () => () => {} };

const placeIn = (kept: Map<string, string>, tendy: TendyId): Place => ({
  read: () => kept.get(stashKey(tendy)) ?? null,
  write: (text) => void kept.set(stashKey(tendy), text),
});

const working = (tendy: TendyId): Data => ({
  ...fixture(),
  tendies: fixture().tendies.map((each) =>
    each.id === tendy
      ? {
          ...each,
          state: { kind: "working", verb: "working", silentFor: null },
        }
      : each,
  ),
});

type Boxed = {
  readonly client: FakeClient;
  readonly clock: ManualClock;
  readonly notices: Notice[];
  readonly seen: FakeVisibility;
  readonly field: () => HTMLTextAreaElement;
  readonly leave: () => void;
};

/** Holds a box between two visits to its chat, as the page does. */
type Shelf = { held: Held };

const boxed = (
  daemon: Daemon,
  given: {
    readonly client?: FakeClient;
    readonly tendy?: TendyId;
    readonly data?: Data;
    readonly stashes?: Map<string, string>;
    readonly boxes?: Boxes;
    readonly shelf?: Shelf;
    readonly clock?: ManualClock;
  } = {},
): Boxed => {
  const client = given.client ?? clientOf(daemon);
  const tendy = given.tendy ?? REED;
  const data = given.data ?? fixture();
  const stashes = given.stashes ?? new Map<string, string>();
  const clock = given.clock ?? manualClock(0);
  const shelf = given.shelf ?? { held: NOTHING_HELD };
  const notices: Notice[] = [];
  const scroll = fakeScroll();
  const seen = fakeVisibility();
  const stops = stopsOf();
  const Page = () => {
    const [held, setHeld] = useState<Held>(shelf.held);
    const outbox = useOutboxIn(client.call, clock, NOWHERE);
    return (
      <TimersContext.Provider value={clock}>
        <ScrollContext.Provider value={scroll}>
          <VisibilityContext.Provider value={seen}>
            <OnTheMac>
              <Talk
                sighting={null}
                lostKeyboard={false}
                platform="other"
                pointing={NOT_POINTING}
                asked="shown"
                transcript="shown"
                stops={stops}
                client={client}
                ids={seqIds()}
                data={data}
                tendy={data.tendies.find((each) => each.id === tendy)!}

                now={0}
                viewer={{ timeZone: "UTC", locale: "en-US" }}
                outside={{
                  open: () => {},
                  copy: async () => {},
                  file: async () => ({ kind: "opened" }),
                }}
                leaves={{ random: () => 0, still: () => true }}
                notice={(notice) => notices.push(notice)}
                held={held}
                onHeld={(change) => {
                  shelf.held = change(shelf.held);
                  setHeld(shelf.held);
                }}
                onSettings={() => {}}
                stashAt={placeIn(stashes, tendy)}
                outbox={outbox}
                readingAt={NOWHERE}
                boxes={given.boxes ?? NO_BOXES}
                onAct={() => {}}
                files={pickingNothing}
              />
            </OnTheMac>
          </VisibilityContext.Provider>
        </ScrollContext.Provider>
      </TimersContext.Provider>
    );
  };
  const view = render(<Page />);
  return {
    client,
    clock,
    notices,
    seen,
    field: () =>
      body().getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement,
    leave: () => view.unmount(),
  };
};

const settle = () => act(async () => {});

const type = async (box: Boxed, words: string): Promise<void> => {
  await settle();
  fireEvent.change(box.field(), { target: { value: words } });
};

const advance = (box: Boxed, ms: number) =>
  act(async () => box.clock.advance(ms));

const keyIn = (
  field: HTMLTextAreaElement,
  key: string,
  mods: Partial<{ metaKey: boolean; altKey: boolean; shiftKey: boolean }> = {},
) => fireEvent.keyDown(field, { key, ...mods });

const caretAt = (field: HTMLTextAreaElement, at: "start" | "end") => {
  const to = at === "start" ? 0 : field.value.length;
  field.setSelectionRange(to, to);
};

describe("the box's draft is the daemon's to keep", () => {
  test(`it is saved ${DRAFT_SAVE_MS} ms after the last key on the clock, and not before`, async () => {
    const daemon = daemonOf();
    const box = boxed(daemon);
    await type(box, "then");
    await advance(box, DRAFT_SAVE_MS - 1);
    await type(box, "then the honey");
    await advance(box, DRAFT_SAVE_MS - 1);
    expect(daemon.saves).toEqual([]);
    await advance(box, 1);
    await waitFor(() => expect(daemon.saves).toEqual(["then the honey"]));
  });

  test("a page put away saves what is typed at once, without waiting for the clock", async () => {
    const daemon = daemonOf();
    const box = boxed(daemon);
    await type(box, "half a thought");
    act(() => box.seen.hide());
    await waitFor(() => expect(daemon.saves).toEqual(["half a thought"]));
  });

  test("it is read back by a page mounted anew and by a second client, and leaving the box saves what is typed at once", async () => {
    const daemon = daemonOf();
    const first = boxed(daemon);
    await type(first, "then the honey");
    first.leave();
    await waitFor(() => expect(daemon.saves).toEqual(["then the honey"]));
    const again = boxed(daemon, { client: first.client });
    await waitFor(() => expect(again.field().value).toBe("then the honey"));
    again.leave();
    const other = boxed(daemon);
    await waitFor(() => expect(other.field().value).toBe("then the honey"));
  });

  test("a send clears it on the daemon at once", async () => {
    const daemon = daemonOf();
    const box = boxed(daemon);
    await type(box, "put jam on the shelf");
    await advance(box, DRAFT_SAVE_MS);
    keyIn(box.field(), "Enter");
    await waitFor(() =>
      expect(daemon.saves).toEqual(["put jam on the shelf", ""]),
    );
    expect(box.field().value).toBe("");
  });

  test("a save that fails loses nothing typed and is tried again; a passing failure says nothing, another says why", async () => {
    const daemon = daemonOf();
    daemon.failures.push(
      failed(503, "unreachable", "the link to devbox is down"),
      failed(
        400,
        "invalid",
        "A conversation draft may be at most 16384 UTF-8 bytes.",
      ),
    );
    const box = boxed(daemon);
    await type(box, "then the honey");
    await advance(box, DRAFT_SAVE_MS);
    expect([box.field().value, box.notices]).toEqual(["then the honey", []]);
    await type(box, "then the honey and");
    await advance(box, DRAFT_SAVE_MS);
    await waitFor(() =>
      expect(box.notices).toEqual([
        {
          words: `${UNSAVED}: A conversation draft may be at most 16384 UTF-8 bytes.`,
          tone: "error",
        },
      ]),
    );
    await type(box, "then the honey and jam");
    await advance(box, DRAFT_SAVE_MS);
    await waitFor(() =>
      expect(daemon.saves).toEqual(["then the honey and jam"]),
    );
    expect(box.field().value).toBe("then the honey and jam");
  });

  test("a draft read that arrives after the person began typing goes before their words, the cursor stays after them, and both are saved", async () => {
    const daemon = daemonOf();
    daemon.draft = "an older draft";
    const client = clientOf(daemon);
    const release = client.holds();
    const box = boxed(daemon, { client });
    fireEvent.change(box.field(), { target: { value: "new words" } });
    release();
    await settle();
    const both = "an older draft\n\nnew words";
    expect([box.field().value, box.field().selectionStart]).toEqual([
      both,
      both.length,
    ]);
    await advance(box, DRAFT_SAVE_MS);
    await waitFor(() => expect(daemon.saves).toEqual([both]));
  });

  test("a draft whose read the line refused is read once the line is back, and what is typed meanwhile is saved after it, never over it", async () => {
    const daemon = daemonOf();
    daemon.draft = "an older draft";
    const client = clientOf(daemon);
    client.reaches(false);
    const box = boxed(daemon, { client });
    await type(box, "new words");
    client.reaches(true);
    await advance(box, DRAFT_SAVE_MS);
    const both = "an older draft\n\nnew words";
    expect([box.field().value, daemon.saves]).toEqual([both, [both]]);
  });

  test("a box left empty while the line is down shows the kept draft once it is back", async () => {
    const daemon = daemonOf();
    daemon.draft = "an older draft";
    const client = clientOf(daemon);
    client.reaches(false);
    const box = boxed(daemon, { client });
    await settle();
    client.reaches(true);
    await advance(box, 1_000);
    expect([box.field().value, daemon.saves]).toEqual(["an older draft", []]);
  });

  test("a line sent before its draft was saved still empties what the daemon keeps, and a page mounted anew opens empty", async () => {
    const daemon = daemonOf();
    const box = boxed(daemon);
    await type(box, "put honey on the shelf");
    keyIn(box.field(), "Enter");
    await waitFor(() =>
      expect(daemon.said).toEqual([
        { words: "put honey on the shelf", goes: "now" },
      ]),
    );
    await advance(box, DRAFT_SAVE_MS);
    expect(daemon.draft).toBe("");
    box.leave();
    const again = boxed(daemon);
    await settle();
    expect(again.field().value).toBe("");
  });

  test.each([
    ["typed on", "hello there, a long letter"],
    ["cut", "hell"],
  ])(
    "a chat left and opened again knows its own words, though no answer came for them: %s, they are saved as they stand",
    async (_, words) => {
      const daemon = daemonOf();
      const client = clientOf(daemon);
      const shelf: Shelf = { held: NOTHING_HELD };
      const clock = manualClock(0);
      const first = boxed(daemon, { client, shelf, clock });
      await type(first, "hello");
      daemon.failures.push(failed(503, "unreachable", "the answer was lost"));
      await advance(first, DRAFT_SAVE_MS);
      daemon.draft = "hello";
      client.reaches(false);
      await type(first, words);
      first.leave();
      await settle();
      client.reaches(true);
      const again = boxed(daemon, { client, shelf, clock });
      await settle();
      await advance(again, DRAFT_SAVE_MS);
      expect([again.field().value, daemon.draft]).toEqual([words, words]);
    },
  );

  test("a chat left and opened again before its save was answered takes the next key, and a send still empties the kept draft", async () => {
    const daemon = daemonOf();
    const client = clientOf(daemon);
    const shelf: Shelf = { held: NOTHING_HELD };
    const clock = manualClock(0);
    const first = boxed(daemon, { client, shelf, clock });
    await type(first, "hello");
    const release = client.holds();
    first.leave();
    const again = boxed(daemon, { client, shelf, clock });
    fireEvent.change(again.field(), { target: { value: "hell" } });
    release();
    await settle();
    await advance(again, DRAFT_SAVE_MS);
    expect([again.field().value, daemon.draft]).toEqual(["hell", "hell"]);
    keyIn(again.field(), "Enter");
    await settle();
    await advance(again, DRAFT_SAVE_MS);
    expect(daemon.draft).toBe("");
  });

  test("a machine that is away is named once, and what is typed is saved when it is back", async () => {
    const daemon = daemonOf();
    const box = boxed(daemon);
    await settle();
    daemon.failures.push(
      failed(503, "machine", "the link to devbox is down, so it got no answer"),
    );
    await type(box, "water the tomatoes");
    await advance(box, DRAFT_SAVE_MS);
    expect(daemon.saves).toEqual([]);
    await advance(box, 1_000);
    expect([box.notices.length, daemon.saves]).toEqual([
      1,
      ["water the tomatoes"],
    ]);
  });

  test("a send asks for the kept draft to go in the same moment as the message, so a page put away at once leaves none", async () => {
    const daemon = daemonOf();
    const box = boxed(daemon);
    await type(box, "put jam on the shelf");
    await advance(box, DRAFT_SAVE_MS);
    await advance(box, 60_000);
    const before = box.client.calls.length;
    keyIn(box.field(), "Enter");
    expect(
      box.client.calls
        .slice(before)
        .map(({ name }) => name)
        .filter((name) => name.startsWith("tendies.")),
    ).toEqual(["tendies.say", "tendies.replaceDraft"]);
    await settle();
    expect(daemon.draft).toBe("");
  });

  test("a computer that hangs with the line open is waited for half a minute and then asked again, and what it does late is undone by what came after", async () => {
    const daemon = daemonOf();
    const client = clientOf(daemon);
    const box = boxed(daemon, { client });
    await settle();
    const wakes = client.holds();
    await type(box, "hello");
    await advance(box, DRAFT_SAVE_MS);
    fireEvent.change(box.field(), { target: { value: "" } });
    await advance(box, ANSWER_PATIENCE_MS);
    await advance(box, 1_000);
    const asked = client.calls.filter(
      ({ name }) => name === "tendies.replaceDraft",
    ).length;
    await act(async () => wakes());
    await settle();
    await advance(box, 2_000);
    expect([asked, box.field().value, daemon.draft]).toEqual([2, "", ""]);
  });

  test("a machine on an older Tend, which cannot compare, is read first and saved to only when it still holds what was known", async () => {
    const daemon = daemonOf();
    const older = failed(404, "unknown", "devbox runs an older Tend");
    const client = clientOf(daemon, {
      "tendies.heldDraft": () => older,
      "tendies.replaceDraft": () => older,
      "tendies.draft": () => answered(daemon.draft),
      "tendies.keepDraft": ({ tendy, draft }) => {
        daemon.draft = draft;
        return answered({ kept: tendy });
      },
    });
    const box = boxed(daemon, { client });
    await type(box, "mine");
    await advance(box, DRAFT_SAVE_MS);
    const first = daemon.draft;
    daemon.draft = "theirs";
    await type(box, "mine, and more");
    await advance(box, DRAFT_SAVE_MS);
    await settle();
    expect([first, daemon.draft, box.notices]).toEqual([
      "mine",
      "theirs\n\nmine, and more",
      [],
    ]);
  });

  test("a page shown again looks at the kept draft, so words sent from another screen meanwhile are gone from its box", async () => {
    const daemon = daemonOf();
    const box = boxed(daemon);
    await type(box, "buy milk");
    await advance(box, DRAFT_SAVE_MS);
    act(() => box.seen.hide());
    daemon.draft = "";
    await act(async () => box.seen.show());
    await settle();
    expect([box.field().value, daemon.draft]).toEqual(["", ""]);
  });

  test("coming back to the field looks at the kept draft, so words sent from another screen are gone from it", async () => {
    const daemon = daemonOf();
    const box = boxed(daemon);
    await type(box, "buy milk");
    await advance(box, DRAFT_SAVE_MS);
    daemon.draft = "";
    fireEvent.focus(box.field());
    await settle();
    expect(box.field().value).toBe("");
  });

  test.each([
    ["the field is left", (box: Boxed) => void fireEvent.blur(box.field())],
    ["the page is hidden", (box: Boxed) => box.seen.hide()],
  ])(
    "composing that never says it ended is over once %s",
    async (_, leaves) => {
      const daemon = daemonOf();
      const box = boxed(daemon);
      await settle();
      fireEvent.compositionStart(box.field());
      await act(async () => leaves(box));
      daemon.draft = "written on the phone";
      await act(async () => box.seen.show());
      fireEvent.focus(box.field());
      await advance(box, DRAFT_SAVE_MS);
      expect(box.field().value).toBe("written on the phone");
    },
  );

  test("a draft that arrives is in the field at once, so the next key lands in it", async () => {
    const daemon = daemonOf();
    daemon.draft = "an older draft";
    const client = clientOf(daemon);
    const release = client.holds();
    const box = boxed(daemon, { client });
    fireEvent.change(box.field(), { target: { value: "new words" } });
    await act(async () => {
      release();
      for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
      const next = `${box.field().value}!`;
      fireEvent.change(box.field(), { target: { value: next } });
    });
    await advance(box, DRAFT_SAVE_MS);
    expect(daemon.draft).toBe("an older draft\n\nnew words!");
  });

  test("a draft asked for on an earlier visit goes before the words typed since the chat was opened again", async () => {
    const daemon = daemonOf();
    daemon.draft = "an older draft";
    const client = clientOf(daemon);
    const shelf: Shelf = { held: NOTHING_HELD };
    const clock = manualClock(0);
    const release = client.holds();
    boxed(daemon, { client, shelf, clock }).leave();
    const again = boxed(daemon, { client, shelf, clock });
    fireEvent.change(again.field(), { target: { value: "dear Ana" } });
    release();
    await settle();
    await advance(again, DRAFT_SAVE_MS);
    const both = "an older draft\n\ndear Ana";
    expect([again.field().value, daemon.draft]).toEqual([both, both]);
  });

  test("a line sent before the kept draft arrived goes alone, and the draft is there after it", async () => {
    const daemon = daemonOf();
    daemon.draft = "an older draft";
    const client = clientOf(daemon);
    const release = client.holds();
    const box = boxed(daemon, { client });
    fireEvent.change(box.field(), { target: { value: "new words" } });
    keyIn(box.field(), "Enter");
    release();
    await waitFor(() =>
      expect(daemon.said).toEqual([{ words: "new words", goes: "now" }]),
    );
    await advance(box, DRAFT_SAVE_MS);
    expect([box.field().value, daemon.draft]).toEqual([
      "an older draft",
      "an older draft",
    ]);
  });
});

describe("⌘S puts the draft aside", () => {
  test("⌘S with words stashes them as a chip and empties the box; ⌘S on an empty box brings the latest back", async () => {
    const box = boxed(daemonOf());
    await type(box, "first thought");
    keyIn(box.field(), "s", { metaKey: true });
    await type(box, "second thought");
    keyIn(box.field(), "s", { metaKey: true });
    expect(box.field().value).toBe("");
    expect(
      [...document.querySelectorAll("[data-stashed]")].map(
        (chip) => chip.textContent,
      ),
    ).toEqual(["stashed · first thought", "stashed · second thought"]);
    keyIn(box.field(), "s", { metaKey: true });
    expect(box.field().value).toBe("second thought");
    expect(document.querySelectorAll("[data-stashed]").length).toBe(1);
  });

  test("a chip's presses each carry a glyph: Restore swaps it with what is typed, Discard drops it", async () => {
    const box = boxed(daemonOf());
    await type(box, "first thought");
    keyIn(box.field(), "s", { metaKey: true });
    await type(box, "second thought");
    keyIn(box.field(), "s", { metaKey: true });
    const presses = [...document.querySelectorAll("[data-stashed] button")];
    expect(
      presses.map((press) => [
        press.getAttribute("title"),
        press.querySelector("svg") !== null,
      ]),
    ).toEqual([
      ["Restore", true],
      ["Discard", true],
      ["Restore", true],
      ["Discard", true],
    ]);
    await type(box, "typing");
    fireEvent.click(
      body().getByRole("button", {
        name: "Restore stashed message: first thought",
      }),
    );
    expect(box.field().value).toBe("first thought");
    expect(
      [...document.querySelectorAll("[data-stashed]")].map(
        (chip) => chip.textContent,
      ),
    ).toEqual(["stashed · second thought", "stashed · typing"]);
    fireEvent.click(
      body().getAllByRole("button", { name: "Discard stashed message" })[0]!,
    );
    expect(
      [...document.querySelectorAll("[data-stashed]")].map(
        (chip) => chip.textContent,
      ),
    ).toEqual(["stashed · typing"]);
  });

  test("the stash is kept across a page mounted anew, and each Tendy has its own", async () => {
    const stashes = new Map<string, string>();
    const daemon = daemonOf();
    const first = boxed(daemon, { stashes });
    await type(first, "for Thistle");
    keyIn(first.field(), "s", { metaKey: true });
    first.leave();
    boxed(daemon, { stashes });
    await settle();
    expect(
      [...document.querySelectorAll("[data-stashed]")].map(
        (chip) => chip.textContent,
      ),
    ).toEqual(["stashed · for Thistle"]);
    cleanup();
    boxed(daemon, { stashes, tendy: MOSS });
    await settle();
    expect(document.querySelectorAll("[data-stashed]").length).toBe(0);
  });
});

describe("↑ and ↓ walk what the person sent", () => {
  test("↑ only at the start of the box walks back through the daemon's list, newest first; ↓ only at the end walks forward to the draft you had", async () => {
    const daemon = daemonOf();
    daemon.sent = ["first", "second"];
    const box = boxed(daemon);
    await type(box, "half typed");
    const field = box.field();
    caretAt(field, "end");
    keyIn(field, "ArrowUp");
    expect(field.value).toBe("half typed");
    caretAt(field, "start");
    keyIn(field, "ArrowUp");
    expect(field.value).toBe("second");
    keyIn(field, "ArrowUp");
    expect(field.value).toBe("first");
    keyIn(field, "ArrowUp");
    expect(field.value).toBe("first");
    caretAt(field, "start");
    keyIn(field, "ArrowDown");
    expect(field.value).toBe("first");
    caretAt(field, "end");
    keyIn(field, "ArrowDown");
    expect(field.value).toBe("second");
    keyIn(field, "ArrowDown");
    expect(field.value).toBe("half typed");
    expect(
      box.client.calls.filter((call) => call.name === "tendies.transcript"),
    ).toEqual([]);
  });

  test("after ↑ the caret stands at the start so ↑ walks on, and after ↓ at the end", async () => {
    const daemon = daemonOf();
    daemon.sent = ["one line"];
    const box = boxed(daemon);
    await type(box, "mine");
    const field = box.field();
    caretAt(field, "start");
    keyIn(field, "ArrowUp");
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual([
      "one line",
      0,
      0,
    ]);
    caretAt(field, "end");
    keyIn(field, "ArrowDown");
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual([
      "mine",
      4,
      4,
    ]);
  });
});

describe("⌥↑ and ⌥↓ step the effort", () => {
  const routeLine = () =>
    body()
      .getByRole("button", { name: /^Choose the program and model\./ })
      .getAttribute("aria-label")!
      .replace(/^Choose the program and model\. Runs on (.+)\.$/, "$1");

  test("through the model's levels, pinned as the route picker pins a route, shown on the route line at once, and round at each end", async () => {
    const daemon = daemonOf();
    const box = boxed(daemon);
    await waitFor(() => expect(routeLine()).toBe("Claude Code · opus-x · low"));
    keyIn(box.field(), "ArrowUp", { altKey: true });
    await waitFor(() =>
      expect(routeLine()).toBe(
        "Claude Code · the machine's own sign-in · opus-x · medium",
      ),
    );
    keyIn(box.field(), "ArrowUp", { altKey: true });
    await waitFor(() =>
      expect(routeLine()).toBe(
        "Claude Code · the machine's own sign-in · opus-x · high",
      ),
    );
    keyIn(box.field(), "ArrowUp", { altKey: true });
    await waitFor(() =>
      expect(routeLine()).toBe(
        "Claude Code · the machine's own sign-in · opus-x · low",
      ),
    );
    keyIn(box.field(), "ArrowDown", { altKey: true });
    await waitFor(() =>
      expect(routeLine()).toBe(
        "Claude Code · the machine's own sign-in · opus-x · high",
      ),
    );
    expect(
      daemon.pins.map((on) =>
        on.kind === "route" ? String(on.route.effort) : null,
      ),
    ).toEqual(["medium", "high", "low", "high"]);
    expect(daemon.pins[0]).toEqual({
      kind: "route",
      route: {
        program: ProgramName.spelled("claude-code"),
        credential: { kind: "own" },
        model: ModelId.spelled("opus-x"),
        effort: Effort.spelled("medium"),
      },
    });
  });

  test("while the Tendy follows its fallbacks on an account the person added, a step pins that account, never the machine's own sign-in", async () => {
    const daemon = daemonOf();
    daemon.hosting = {
      ...daemon.hosting,
      runsOn: {
        ...daemon.hosting.runsOn!,
        credential: { kind: "home", name: "seat one" },
      },
    };
    const box = boxed(daemon);
    await waitFor(() =>
      expect(routeLine()).toBe("Claude Code · seat one · opus-x · low"),
    );
    keyIn(box.field(), "ArrowUp", { altKey: true });
    await waitFor(() => expect(daemon.pins).toHaveLength(1));
    expect(daemon.pins[0]).toEqual({
      kind: "route",
      route: {
        program: ProgramName.spelled("claude-code"),
        credential: { kind: "home", name: "seat one" },
        model: ModelId.spelled("opus-x"),
        effort: Effort.spelled("medium"),
      },
    });
  });

  test("while the program shown was not read again, the keys are refused in the words for a program with no effort, and nothing is pinned", async () => {
    const daemon = daemonOf();
    const box = boxed(daemon);
    await waitFor(() => expect(routeLine()).toBe("Claude Code · opus-x · low"));
    daemon.hostingRefused = "Tend is not answering";
    keyIn(box.field(), "ArrowUp", { altKey: true });
    await waitFor(() =>
      expect(document.querySelector("[data-route-unread]")).not.toBeNull(),
    );
    keyIn(box.field(), "ArrowUp", { altKey: true });
    await waitFor(() =>
      expect(box.notices).toEqual([
        {
          words: "The program has not described its effort yet.",
          tone: "error",
        },
      ]),
    );
    expect(daemon.pins.length).toBe(1);
  });

  test("with no levels on the model the keys do nothing", async () => {
    const daemon = daemonOf();
    daemon.picks = picksOf([]);
    const box = boxed(daemon);
    await waitFor(() => expect(routeLine()).toBe("Claude Code · opus-x · low"));
    keyIn(box.field(), "ArrowUp", { altKey: true });
    await settle();
    await settle();
    expect([daemon.pins, routeLine()]).toEqual([
      [],
      "Claude Code · opus-x · low",
    ]);
  });
});

describe("how words go into a live run is the person's choice", () => {
  const said = async (
    data: Data,
    key: string,
    mods: Partial<{ metaKey: boolean }> = {},
  ) => {
    const daemon = daemonOf();
    const box = boxed(daemon, { data });
    await type(box, "and the jam");
    keyIn(box.field(), key, mods);
    await settle();
    return daemon.said;
  };

  test("with a run live, ↵ says now, ⌘↵ and Tab say after", async () => {
    expect(await said(working(REED), "Enter")).toEqual([
      { words: "and the jam", goes: "now" },
    ]);
    cleanup();
    expect(await said(working(REED), "Enter", { metaKey: true })).toEqual([
      { words: "and the jam", goes: "after" },
    ]);
    cleanup();
    expect(await said(working(REED), "Tab")).toEqual([
      { words: "and the jam", goes: "after" },
    ]);
  });

  test("with no run live, ↵ and ⌘↵ are an ordinary send and Tab moves on", async () => {
    expect(await said(fixture(), "Enter")).toEqual([
      { words: "and the jam", goes: "now" },
    ]);
    cleanup();
    expect(await said(fixture(), "Enter", { metaKey: true })).toEqual([
      { words: "and the jam", goes: "now" },
    ]);
    cleanup();
    expect(await said(fixture(), "Tab")).toEqual([]);
  });

  test("a composer key run from the palette acts in the box it names", async () => {
    const held = new Map<
      TendyId,
      (command: Parameters<Parameters<Boxes["hold"]>[1]>[0]) => void
    >();
    const boxes: Boxes = {
      hold: (tendy, run) => (held.set(tendy, run), () => held.delete(tendy)),
    };
    const daemon = daemonOf();
    const box = boxed(daemon, { boxes, data: working(REED) });
    await type(box, "and the jam");
    act(() => held.get(REED)!({ kind: "stash" }));
    expect(box.field().value).toBe("");
    act(() => held.get(REED)!({ kind: "stash" }));
    act(() => held.get(REED)!({ kind: "follow-up" }));
    await settle();
    expect(daemon.said).toEqual([{ words: "and the jam", goes: "after" }]);
  });
});
