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
  draft: "",
  saves: [],
  failures: [],
  sent: [],
  said: [],
  hosting: hostingOn("low"),
  hostingRefused: null,
  picks: picksOf(LEVELS),
  pins: [],
});

const clientOf = (daemon: Daemon): FakeClient =>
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
      "tendies.draft": () => answered(daemon.draft),
      "tendies.keepDraft": (input) => {
        const failure = daemon.failures.shift();
        if (failure !== undefined) return failure;
        daemon.draft = input.draft;
        daemon.saves.push(input.draft);
        return answered({ kept: input.tendy });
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

const boxed = (
  daemon: Daemon,
  given: {
    readonly client?: FakeClient;
    readonly tendy?: TendyId;
    readonly data?: Data;
    readonly stashes?: Map<string, string>;
    readonly boxes?: Boxes;
  } = {},
): Boxed => {
  const client = given.client ?? clientOf(daemon);
  const tendy = given.tendy ?? REED;
  const data = given.data ?? fixture();
  const stashes = given.stashes ?? new Map<string, string>();
  const clock = manualClock(0);
  const notices: Notice[] = [];
  const scroll = fakeScroll();
  const seen = fakeVisibility();
  const stops = stopsOf();
  const Page = () => {
    const [held, setHeld] = useState<Held>(NOTHING_HELD);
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
                onHeld={(change) => setHeld(change)}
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

  test("a draft read that arrives after the person began typing does not overwrite them, and what they typed is saved", async () => {
    const daemon = daemonOf();
    daemon.draft = "an older draft";
    const client = clientOf(daemon);
    const release = client.holds();
    const box = boxed(daemon, { client });
    fireEvent.change(box.field(), { target: { value: "new words" } });
    release();
    await settle();
    expect(box.field().value).toBe("new words");
    await advance(box, DRAFT_SAVE_MS);
    await waitFor(() => expect(daemon.saves).toEqual(["new words"]));
  });

  test("a line sent before its draft was saved still empties what the daemon keeps, and a page mounted anew opens empty", async () => {
    const daemon = daemonOf();
    daemon.draft = "put jam on the shelf";
    const client = clientOf(daemon);
    const release = client.holds();
    const box = boxed(daemon, { client });
    fireEvent.change(box.field(), {
      target: { value: "put honey on the shelf" },
    });
    release();
    await settle();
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
