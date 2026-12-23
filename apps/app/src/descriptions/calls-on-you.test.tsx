import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import {
  answersOf,
  withQuestions,
  questionsOf,
  waitOf,
  CallId,
  TendyId,
  type Revival,
} from "../../../../packages/protocol/src/index";
import { asksCalling } from "../../../../packages/view/src/calls";
import { callsReach } from "../../../../packages/view/src/snooze";
import {
  ASK_PACE,
  BACKYARD,
  FIXTURE_NOW,
  backyardsFixture,
  fixture,
  pacedIn,
  snoozedFixture,
} from "../../../../packages/view/src/fake";
import {
  fillBoard,
  gardenFactsOf,
  waitingPoseOf,
  tendyRowOf,
} from "../../../../packages/view/src/fill";
import {
  boardOf,
  isTroubleView,
  type Data,
  type ShapeViews,
} from "../../../../packages/view/src/index";
import {
  drawnLive,
  drawnLiveAt,
} from "../../test-support/descriptions/seen-live";
import { NONE_DRAWN, nextWaiting } from "../frame/next";
import { GARDEN_IN_VIEW } from "./live";
import { grownOf } from "./parts/plot/plot";

afterEach(cleanup);

const at = (id: string) => TendyId.spelled(id);

const FERN = at("t-fern");
const EMBER = at("t-ember");
const REED = at("t-reed");
const DUSK_OTTER = at("t-dusk-otter");

const GONE_ROLE =
  "Poppy wears the role fixer, which is no longer in the code folder";

const quiet = (): Data => ({
  ...fixture(),
  asks: [],
  waiting: [],
  tendies: fixture().tendies.map((one) =>
    one.state.kind === "waitingOnYou"
      ? { ...one, state: { kind: "idle" } }
      : one,
  ),
});

type Switch = "on" | "off";

const emberStopped = (
  revival: Revival,
  standsIn: Switch,
  own: Switch,
): Data => {
  const data = quiet();
  const set: Readonly<Record<string, Switch>> = {
    [FERN]: standsIn,
    [EMBER]: own,
  };
  return {
    ...data,
    tendies: data.tendies.map((one) =>
      one.id === EMBER
        ? { ...one, state: { kind: "stoppedByDaemon", revival } }
        : one,
    ),
    automations: data.automations.map((one) => ({
      ...one,
      automations: set[one.garden] ?? one.automations,
    })),
  };
};

const rowIn = (
  container: HTMLElement,
  data: Data,
  id: TendyId,
): HTMLElement => {
  const above = (one: TendyId | null): readonly TendyId[] =>
    one === null
      ? []
      : [
          ...above(
            data.tendies.find((tendy) => tendy.id === one)?.parent ?? null,
          ),
          one,
        ];
  for (const garden of above(
    data.tendies.find((tendy) => tendy.id === id)?.parent ?? null,
  )) {
    const line = container.querySelector<HTMLElement>(
      `[data-garden="${garden}"][aria-expanded="false"]`,
    );
    if (line !== null) fireEvent.keyDown(line, { key: "ArrowRight" });
  }
  return container.querySelector<HTMLElement>(`[data-garden="${id}"]`)!;
};

const seen = (data: Data, id: TendyId) => {
  const { view } = drawnLive(
    'root = Stack("stack", [Gardens("Gardens")])',
    data,
  );
  const row = rowIn(view.container, data, id);
  const shown = {
    look: row.querySelector<HTMLElement>("[data-leaf]")!.dataset.look,
    told: row.getAttribute("aria-description"),
    why: row.querySelector("[data-row-unrevived]")?.textContent ?? null,
  };
  cleanup();
  const stop = nextWaiting(
    {
      data,
      now: FIXTURE_NOW,
      here: FERN,
      inView: GARDEN_IN_VIEW,
      act: () => {},
    },
    NONE_DRAWN,
  );
  return {
    state: tendyRowOf(data, FIXTURE_NOW, id)!.state,
    ...shown,
    stop: stop === null ? null : stop.asker.id,
  };
};

const needsYouOn = (data: Data, garden: TendyId): ShapeViews["asks"] => {
  const subject = { kind: "tendy", tendy: garden } as const;
  const region = fillBoard(
    subject,
    boardOf(data, subject)!,
    data,
    FIXTURE_NOW,
  ).regions.find((one) => one.view?.shape === "asks")!;
  return region.view!.view as ShapeViews["asks"];
};

const troublesOn = (data: Data, garden: TendyId) =>
  needsYouOn(data, garden)
    .calls.filter(isTroubleView)
    .map((call) => call.wants.shown);

describe("one meaning of calls on you: the row's state, its leaf and the T key agree", () => {
  test("a call refused on the machine it was held for calls on you: the row needs you, its leaf waits, and T stops there", () => {
    const data: Data = {
      ...quiet(),
      waiting: fixture().waiting.filter((call) => call.refused !== null),
    };
    expect(seen(data, REED)).toEqual({
      state: "needs",
      look: "waits",
      told: "waits on you",
      why: null,
      stop: REED,
    });
  });

  test("a call still held for its link does not call on you", () => {
    const data: Data = {
      ...quiet(),
      waiting: fixture().waiting.filter((call) => call.refused === null),
    };
    expect(seen(data, REED)).toEqual({
      state: "idle",
      look: "resting",
      told: null,
      why: null,
      stop: null,
    });
  });

  test("an ask the Tendy went ahead on calls on you, from a Tendy that is not waiting: the row needs you, its leaf waits, T stops there, and it is noticed", () => {
    const went = fixture().asks.find(
      (ask) => waitOf(ask).kind === "assumption",
    )!;
    const data: Data = { ...quiet(), asks: [{ ...went, from: DUSK_OTTER }] };
    expect([
      seen(data, DUSK_OTTER),
      asksCalling(data).map((ask) => ask.id),
    ]).toEqual([
      {
        state: "needs",
        look: "waits",
        told: "waits on you",
        why: null,
        stop: DUSK_OTTER,
      },
      [went.id],
    ]);
  });

  test("a Tendy whose revival after a restart was refused calls on you, and its row says why", () => {
    expect(
      seen(
        emberStopped({ kind: "refused", why: GONE_ROLE }, "on", "on"),
        EMBER,
      ),
    ).toEqual({
      state: "needs",
      look: "waits",
      told: "waits on you",
      why: `Not revived after the restart: ${GONE_ROLE}`,
      stop: EMBER,
    });
  });

  test("a refused revival reaches Needs you on the garden that holds it, and Home's bubble", () => {
    const data = emberStopped({ kind: "refused", why: GONE_ROLE }, "on", "on");
    expect([
      troublesOn(data, FERN),
      waitingPoseOf(data),
      waitingPoseOf(quiet()),
    ]).toEqual([
      [
        {
          kind: "state",
          who: "Poppy",
          words: `Not revived after the restart: ${GONE_ROLE}`,
          acts: [],
        },
      ],
      "presenting",
      "quiet",
    ]);
  });

  test("a Tendy cut by a restart whose garden has Automations off does not call on you, even when a revival was refused, and its row gives no reason in the colour that waits", () => {
    const seenOff = seen(
      emberStopped({ kind: "refused", why: GONE_ROLE }, "off", "off"),
      EMBER,
    );
    expect([
      seenOff.state,
      seenOff.look,
      seenOff.why,
      seenOff.stop,
      troublesOn(
        emberStopped({ kind: "refused", why: GONE_ROLE }, "off", "off"),
        FERN,
      ),
    ]).toEqual(["idle", "stuck", null, null, []]);
  });

  test("a refused revival is read by the Automations of the garden the Tendy stands in, not its own setting", () => {
    const standsInOn = seen(
      emberStopped({ kind: "refused", why: GONE_ROLE }, "on", "off"),
      EMBER,
    );
    const standsInOff = seen(
      emberStopped({ kind: "refused", why: GONE_ROLE }, "off", "on"),
      EMBER,
    );
    expect([
      [standsInOn.state, standsInOn.stop],
      [standsInOff.state, standsInOff.stop],
    ]).toEqual([
      ["needs", EMBER],
      ["idle", null],
    ]);
  });

  test("a Tendy that calls on you says so everywhere its face shows: its header, its plot card and its sprite", () => {
    const data = emberStopped({ kind: "refused", why: GONE_ROLE }, "on", "on");
    const live = {
      data,
      now: FIXTURE_NOW,
      here: FERN,
      inView: GARDEN_IN_VIEW,
      act: () => {},
    };
    const grown = grownOf(live, EMBER)!;
    expect([
      gardenFactsOf({ kind: "tendy", tendy: EMBER }, data, FIXTURE_NOW).header
        .facts[0],
      grown.word,
      grown.pose,
    ]).toEqual(["needs you", "Needs you", "attentive"]);
  });

  test("a Tendy waiting on an ask that is gone does not call on you anywhere its face shows", () => {
    const data: Data = {
      ...quiet(),
      tendies: quiet().tendies.map((one) =>
        one.id === EMBER
          ? {
              ...one,
              state: {
                kind: "waitingOnYou",
                ask: fixture().asks[0]!.id,
                since: "2026-11-11T11:00:00Z",
              },
            }
          : one,
      ),
    };
    const live = {
      data,
      now: FIXTURE_NOW,
      here: FERN,
      inView: GARDEN_IN_VIEW,
      act: () => {},
    };
    const grown = grownOf(live, EMBER)!;
    expect([
      seen(data, EMBER).state,
      gardenFactsOf({ kind: "tendy", tendy: EMBER }, data, FIXTURE_NOW).header
        .facts[0],
      grown.word,
      grown.pose,
    ]).toEqual(["idle", "idle", "Idle", "quiet"]);
  });

  test("an ask the Tendy went ahead on is counted by its garden's Needs you heading", () => {
    const went = fixture().asks.find(
      (ask) => waitOf(ask).kind === "assumption",
    )!;
    const data: Data = { ...quiet(), asks: [{ ...went, from: DUSK_OTTER }] };
    const { view } = drawnLiveAt(
      'root = Stack("stack", [Region("asks")])',
      data,
      DUSK_OTTER,
    );
    expect(view.getByRole("heading").getAttribute("aria-label")).toBe(
      "Needs you: 1 question, 1 went ahead",
    );
  });

  test("an ask from a Tendy the page does not know yet is still noticed, so no question goes unheard while its Tendy is on its way", () => {
    const data = fixture();
    const stray = {
      ...data.asks[0]!,
      id: CallId.spelled("ask-stray"),
      from: at("t-not-here-yet"),
    };
    expect(
      asksCalling({ ...data, asks: [...data.asks, stray] }).map(
        (ask) => ask.id,
      ),
    ).toContain(stray.id);
  });

  test("a Tendy cut by a restart that has not been revived yet does not call on you", () => {
    const seenUntried = seen(
      emberStopped({ kind: "untried" }, "on", "on"),
      EMBER,
    );
    expect([
      seenUntried.state,
      seenUntried.look,
      seenUntried.why,
      seenUntried.stop,
    ]).toEqual(["idle", "stuck", null, null]);
  });
});

const JUNIPER = at("t-juniper");
const MOSS = at("t-moss");
const TIDAL_WREN = at("t-tidal-wren");
const QUIET_HERON = at("t-quiet-heron");
const CALM_MOTH = at("t-calm-moth");
const ASK_CAP = CallId.spelled("ask-cap");
const ASK_GATE = CallId.spelled("ask-gate");

const woken = (data: Data): Data => ({
  ...data,
  snoozes: [],
  tendies: data.tendies.map((one) =>
    one.id === QUIET_HERON ? { ...one, parent: MOSS } : one,
  ),
});

const alone = (data: Data): Data => ({
  ...data,
  waiting: [],
  asks: data.asks.filter((ask) => ask.id !== ASK_CAP),
  tendies: data.tendies.map((one) =>
    one.id === TIDAL_WREN ? { ...one, state: { kind: "idle" } } : one,
  ),
});

const neededOn = (data: Data, garden: TendyId) =>
  needsYouOn(data, garden).calls.map((call) => call.key);

describe("a garden under the Backyard calls on no one until it wakes", () => {
  test("an ask under a snoozed garden, its own or a nested child's, gives no row needs, no T stop and no line on Home's Needs you, while an awake Tendy's still calls", () => {
    const data = snoozedFixture();
    expect([
      seen(data, QUIET_HERON),
      tendyRowOf(data, FIXTURE_NOW, CALM_MOTH)!.state,
      seen(data, TIDAL_WREN).state,
    ]).toEqual([
      {
        state: "idle",
        look: "resting",
        told: null,
        why: null,
        stop: TIDAL_WREN,
      },
      "idle",
      "needs",
    ]);
    expect([
      seen(alone(data), QUIET_HERON).stop,
      seen(data, QUIET_HERON).stop,
    ]).toEqual([null, TIDAL_WREN]);
    expect(asksCalling(data).map((ask) => ask.id)).toEqual([ASK_CAP]);
    expect(neededOn(data, JUNIPER)).toEqual([ASK_CAP]);
    expect(
      grownOf(
        {
          data,
          now: FIXTURE_NOW,
          here: JUNIPER,
          inView: GARDEN_IN_VIEW,
          act: () => {},
        },
        BACKYARD,
      )!.word,
    ).toBe("Idle");
  });

  test("a snoozed Tendy whose question waits says quietly that it waits for the wake on its sidebar row, its plot card and its header", () => {
    const data = snoozedFixture();
    const live = {
      data,
      now: FIXTURE_NOW,
      here: BACKYARD,
      inView: GARDEN_IN_VIEW,
      act: () => {},
    };
    const grown = grownOf(live, QUIET_HERON)!;
    const { view } = drawnLive(
      'root = Stack("stack", [Gardens("Gardens")])',
      data,
    );
    const row = rowIn(view.container, data, QUIET_HERON);
    expect([
      row.getAttribute("aria-label"),
      row.querySelector("[data-row-wake]")?.textContent,
      row.querySelector<HTMLElement>("[data-leaf]")!.dataset.look,
    ]).toEqual([
      "Rowan, waits for the wake, wakes Fri 9:00",
      "waits for the wake",
      "resting",
    ]);
    expect([
      grown.word,
      grown.pose,
      gardenFactsOf({ kind: "tendy", tendy: QUIET_HERON }, data, FIXTURE_NOW)
        .header.facts[0],
      tendyRowOf(data, FIXTURE_NOW, QUIET_HERON)!.state,
    ]).toEqual(["Waits for the wake", "quiet", "waits for the wake", "idle"]);
  });

  test("a snoozed Tendy waiting for a free turn says so quietly on its sidebar row, its plot card and its header", () => {
    const data = pacedIn(backyardsFixture());
    const grown = grownOf(
      {
        data,
        now: FIXTURE_NOW,
        here: BACKYARD,
        inView: GARDEN_IN_VIEW,
        act: () => {},
      },
      FERN,
    )!;
    const { view } = drawnLive(
      'root = Stack("stack", [Gardens("Gardens")])',
      data,
    );
    const row = rowIn(view.container, data, FERN);
    expect([
      row.getAttribute("aria-label"),
      row.querySelector("[data-row-wake]")?.textContent,
      row.querySelector<HTMLElement>("[data-leaf]")!.dataset.look,
    ]).toEqual([
      "Fern, waits for a free turn, wakes 25 Nov 9:00",
      "waits for a free turn",
      "resting",
    ]);
    expect([
      grown.word,
      grown.pose,
      gardenFactsOf({ kind: "tendy", tendy: FERN }, data, FIXTURE_NOW).header
        .facts[0],
      tendyRowOf(data, FIXTURE_NOW, FERN)!.state,
    ]).toEqual([
      "Waits for a free turn",
      "quiet",
      "waits for a free turn",
      "idle",
    ]);
  });

  test("a snoozed Tendy with no question waiting shows its real state", () => {
    const data = snoozedFixture();
    const asked: Data = {
      ...data,
      asks: data.asks.filter((ask) => ask.from !== QUIET_HERON),
      tendies: data.tendies.map((one) =>
        one.id === QUIET_HERON
          ? {
              ...one,
              state: { kind: "working", verb: "writing", silentFor: null },
            }
          : one,
      ),
    };
    const { view } = drawnLive(
      'root = Stack("stack", [Gardens("Gardens")])',
      asked,
    );
    const row = rowIn(view.container, asked, QUIET_HERON);
    expect([
      row.getAttribute("aria-label"),
      row.querySelector("[data-row-wake]"),
      gardenFactsOf({ kind: "tendy", tendy: QUIET_HERON }, asked, FIXTURE_NOW)
        .header.facts[0],
    ]).toEqual(["Rowan, wakes Fri 9:00", null, "working"]);
  });

  test("a snoozed Tendy that went ahead on its question shows its real state, working or silent, not the wake", () => {
    const data = snoozedFixture();
    const as = (state: Data["tendies"][number]["state"]): Data => ({
      ...data,
      asks: data.asks.map((ask) =>
        ask.from === QUIET_HERON
          ? {
              ...ask,
              wants: {
                ...answersOf(ask.wants)!,
                wait: {
                  kind: "assumption" as const,
                  assumption: "a day after",
                },
              },
            }
          : ask,
      ),
      tendies: data.tendies.map((one) =>
        one.id === QUIET_HERON ? { ...one, state } : one,
      ),
    });
    const shown = (state: Data["tendies"][number]["state"]) => {
      const row = tendyRowOf(as(state), FIXTURE_NOW, QUIET_HERON)!;
      return [
        row.state,
        row.wake,
        gardenFactsOf(
          { kind: "tendy", tendy: QUIET_HERON },
          as(state),
          FIXTURE_NOW,
        ).header.facts[0],
      ];
    };
    expect([
      shown({ kind: "working", verb: "writing", silentFor: null }),
      shown({ kind: "working", verb: "working", silentFor: 3 * 3_600_000 }),
    ]).toEqual([
      ["working", null, "working"],
      ["working", null, "working · quiet 3 h"],
    ]);
  });

  test("a snoozed Tendy not revived after a restart is no question: it, or the one it helps, shows its real state and not the wake", () => {
    const data = snoozedFixture();
    const refused = {
      kind: "stoppedByDaemon",
      revival: { kind: "refused", why: "no seat" },
    } as const;
    const unrevived = (
      who: TendyId,
      rowan: Data["tendies"][number]["state"],
    ): Data => ({
      ...data,
      asks: data.asks.filter((ask) => ask.from !== QUIET_HERON),
      automations: [
        ...data.automations.map((one) => ({
          ...one,
          automations: "on" as const,
        })),
        { garden: BACKYARD, automations: "on" },
      ],
      tendies: data.tendies.map((one) =>
        one.id === who
          ? {
              ...one,
              parent: who === QUIET_HERON ? one.parent : QUIET_HERON,
              state: refused,
            }
          : one.id === QUIET_HERON
            ? { ...one, state: rowan }
            : one,
      ),
    });
    const shown = (seen: Data) => [
      tendyRowOf(seen, FIXTURE_NOW, QUIET_HERON)!.wake,
      gardenFactsOf({ kind: "tendy", tendy: QUIET_HERON }, seen, FIXTURE_NOW)
        .header.facts[0],
    ];
    expect([
      shown(unrevived(QUIET_HERON, refused)),
      shown(unrevived(at("t-pale-rush"), { kind: "idle" })),
    ]).toEqual([
      [null, "not revived after a restart"],
      [null, "idle"],
    ]);
  });

  test("the snoozed asks are the first thing on the Backyard's board, the one that blocks before the one that went ahead", () => {
    const { view } = drawnLiveAt(
      snoozedFixture().descriptions.find((one) => one.tendy === BACKYARD)!.text,
      snoozedFixture(),
      BACKYARD,
    );
    expect(neededOn(snoozedFixture(), BACKYARD)).toEqual([ASK_PACE, ASK_GATE]);
    const text = view.container.textContent ?? "";
    expect(view.container.querySelector("[data-asks]")?.textContent).toBe(
      "Rowan asks: Ship the notes with the release, or a day after?Maple asks: Let Maple run bun install?",
    );
    expect(text.indexOf("Rowan asks") < text.indexOf("Snoozed here")).toBe(
      true,
    );
  });

  test("a sleeper's question that blocks comes before one that went ahead on the Backyard's board, even from a garden snoozed later", () => {
    const data = snoozedFixture();
    const went = data.asks.map((ask) =>
      ask.id === ASK_PACE
        ? {
            ...ask,
            wants: {
              ...answersOf(ask.wants)!,
              wait: {
                kind: "assumption" as const,
                assumption: "with the release",
              },
            },
          }
        : ask,
    );
    const pace = data.asks.find((ask) => ask.id === ASK_PACE)!;
    const reedAsk = {
      ...pace,
      id: CallId.spelled("ask-reed"),
      from: REED,
      wants: withQuestions(pace.wants, [
        { ...questionsOf(pace)[0]!, question: "Keep the old shelf?" },
      ]),
    };
    const reed = data.tendies.find((one) => one.id === REED)!;
    const later: Data = {
      ...data,
      waiting: [],
      asks: [...went, reedAsk],
      snoozes: [
        ...data.snoozes,
        { garden: REED, until: data.snoozes[0]!.until },
      ],
      tendies: [
        ...data.tendies.filter((one) => one.id !== REED),
        { ...reed, parent: BACKYARD, state: { kind: "idle" } },
      ],
    };
    const { view } = drawnLiveAt(
      later.descriptions.find((one) => one.tendy === BACKYARD)!.text,
      later,
      BACKYARD,
    );
    const listed =
      view.container.querySelector("[data-asks]")?.textContent ?? "";
    expect([
      listed.includes("Ship the notes"),
      listed.indexOf("Keep the old shelf?") < listed.indexOf("Ship the notes"),
    ]).toEqual([true, true]);
  });

  test("one sleeper is not heard from inside another, and both are heard from the Backyard", () => {
    const data = snoozedFixture();
    const two: Data = {
      ...data,
      snoozes: [
        ...data.snoozes,
        { garden: REED, until: data.snoozes[0]!.until },
      ],
      tendies: data.tendies.map((one) =>
        one.id === REED ? { ...one, parent: BACKYARD } : one,
      ),
    };
    expect([
      callsReach(two, QUIET_HERON, REED),
      callsReach(two, QUIET_HERON, CALM_MOTH),
      callsReach(two, BACKYARD, REED),
      callsReach(two, REED, QUIET_HERON),
    ]).toEqual([false, true, true, false]);
  });

  test("a snoozed Tendy whose revival after a restart was refused gives its row no reason in the colour that waits, and the Backyard's board still lists the trouble", () => {
    const data = snoozedFixture();
    const stopped: Data = {
      ...data,
      asks: data.asks.filter((ask) => ask.from !== QUIET_HERON),
      tendies: data.tendies.map((one) =>
        one.id === QUIET_HERON
          ? {
              ...one,
              state: {
                kind: "stoppedByDaemon",
                revival: { kind: "refused", why: GONE_ROLE },
              },
            }
          : one,
      ),
      automations: [
        ...data.automations,
        { garden: BACKYARD, automations: "on" },
      ],
    };
    const shown = seen(stopped, QUIET_HERON);
    expect([
      shown.state,
      shown.why,
      tendyRowOf(stopped, FIXTURE_NOW, QUIET_HERON)!.unrevived,
      troublesOn(stopped, BACKYARD),
    ]).toEqual([
      "idle",
      null,
      null,
      [
        {
          kind: "state",
          who: "Rowan",
          words: `Not revived after the restart: ${GONE_ROLE}`,
          acts: [],
        },
      ],
    ]);
  });

  test("after the wake its asks call again: rows need you, T stops there, and Home's Needs you lists them", () => {
    const data = woken(alone(snoozedFixture()));
    expect([
      seen(data, QUIET_HERON),
      tendyRowOf(data, FIXTURE_NOW, CALM_MOTH)!.state,
    ]).toEqual([
      {
        state: "needs",
        look: "waits",
        told: "waits on you",
        why: null,
        stop: QUIET_HERON,
      },
      "needs",
    ]);
    expect([
      asksCalling(data).map((ask) => ask.id),
      neededOn(data, JUNIPER),
    ]).toEqual([
      [ASK_GATE, ASK_PACE],
      [ASK_PACE, ASK_GATE],
    ]);
  });
});
