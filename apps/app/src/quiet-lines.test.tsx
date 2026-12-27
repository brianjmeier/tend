import "../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, render } from "@testing-library/react";

import {
  answered,
  fakeClient,
  type Script,
} from "../../../packages/client/src/fake";
import {
  readingData,
  refusal,
  type Client,
  type Read,
} from "../../../packages/client/src/index";
import {
  lineBetween,
  RoleId,
  tendJobListed,
  textsOf,
  type TendyHosting,
} from "../../../packages/protocol/src/index";
import {
  archivedFixture,
  FIXTURE_NOW,
  fixture,
} from "../../../packages/view/src/fake";
import type { Data } from "../../../packages/view/src/index";
import type { Random } from "../../../packages/world/src/index";
import {
  manualClock,
  seededRandom,
  seqIds,
} from "../../../packages/world/src/fake";
import { RESTING_APPEARANCE } from "../test-support/appearance";
import { memoryStashes } from "../test-support/bubbles";
import { pickingNothing } from "../test-support/files";
import {
  manualEvery,
  NOWHERE_OUTSIDE,
  TURNS_AT_ONCE,
  WREN,
} from "../test-support/garden-app-harness";
import { HOME_RUNS } from "../test-support/home-runs";
import { bubbleOpened, ON_THE_PAGE } from "../test-support/page";
import { DESK_SCREENS, heldScreens } from "../test-support/screens";
import { fakeScroll } from "../test-support/scroll";
import { memoryNotes } from "../test-support/starts";
import { fakeVisibility } from "../test-support/visibility";
import { NO_ALERTS } from "./asks/alerts";
import { revealInBrowser } from "./files/downloads";
import { FirstWindow } from "./first-home";
import { GardenApp, HOME_OPENING } from "./garden-app";
import { WINDOW_REACH } from "./kit/offered";
import { QuietLinesGiven, quietLines } from "./quiet-lines";
import type { Screens } from "./screen/screen";
import { HomeOnHaikuRow, type HomeHaikuCalls } from "./settings/home-on-haiku";
import { openingOf, type Opening } from "./shell/tabs";
import { fakeStored } from "./stored/fake";
import { NOW_EVERY_MS } from "./use-now";

afterEach(cleanup);

/** What a line hands the page: the document it was, or a new one on every line, as the page got before a quiet line kept it. */
type Handed = "kept" | "always new";

type View = {
  readonly data: Data;
  readonly opening: Opening;
  readonly screens: Screens;
  readonly script: Script;
  readonly chat: boolean;
};

const DROPPED = "the daemon closed the stream";

const LONGEST_REDIAL_MS = 3_000;

const streamed = (first: Data, script: Script, handed: Handed) => {
  const talk = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: { ...ON_THE_PAGE, ...script },
  });
  let data = first;
  let sequence = 0;
  let starts: "whole" | "empty" = "whole";
  let read: (line: string) => Read = () => ({ kind: "read" });
  let broke: (error: Error) => void = () => {};
  const send = (line: string): void => {
    sequence += 1;
    const heard = read(line);
    if (heard.kind === "broken") broke(heard.error);
  };
  const empty = (): void =>
    send(lineBetween(textsOf(data), textsOf(data), sequence));
  const whole = (): void => send(lineBetween(null, textsOf(data), sequence));
  const client: Client = {
    ...talk,
    data: (signal, seen) =>
      new Promise((resolve, reject) => {
        sequence = 0;
        broke = reject;
        read = readingData((one) => seen(handed === "kept" ? one : { ...one }));
        signal.addEventListener("abort", () => resolve());
        if (starts === "whole") whole();
        else empty();
        starts = "whole";
      }),
  };
  return {
    client,
    calls: talk.calls,
    empty,
    whole,
    changed: (next: Data) => {
      const line = lineBetween(textsOf(data), textsOf(next), sequence);
      data = next;
      send(line);
    },
    drops: (next: "whole" | "empty") => {
      starts = next;
      broke(new Error(DROPPED));
    },
    data: () => data,
  };
};

const shown = async (view: View, handed: Handed) => {
  const stream = streamed(view.data, view.script, handed);
  const clock = manualClock(FIXTURE_NOW);
  const ticks = manualEvery();
  const drawn = { times: 0 };
  const screens: Screens = {
    ...view.screens,
    now: () => {
      drawn.times += 1;
      return view.screens.now();
    },
  };
  const { container } = render(
    <FirstWindow.Provider value="main">
      <GardenApp
        practice={null}
        stashes={memoryStashes()}
        stored={fakeStored()}
        starts={memoryNotes().notes}
        client={stream.client}
        clock={clock}
        every={ticks.every}
        opening={view.opening}
        viewer={{ timeZone: "UTC", locale: "en-US" }}
        outside={NOWHERE_OUTSIDE}
        leaves={{ random: () => 0, still: () => true }}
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
        screens={screens}
        reach={WINDOW_REACH}
        platform="other"
      />
    </FirstWindow.Provider>,
  );
  const step = (does: () => void): Promise<void> =>
    act(async () => {
      does();
    });
  await step(() => {});
  if (view.chat) await bubbleOpened(container);
  await step(() => {});
  return { ...stream, clock, ticks, drawn, container, step };
};

const HOSTING: TendyHosting = {
  displayName: "Moss",
  alive: true,
  role: RoleId.spelled("builder"),
  pinned: null,
  ladders: [],
  steps: [],
  worktree: false,
  facts: [],
  limit: null,
  usage: [],
  runsOn: null,
  programs: [],
  can: { steer: false, compact: true },
  commands: [],
  widgets: [],
  continues: false,
};

const FIRST_RUN_ASKED: Script = {
  "settings.list": () =>
    answered([
      {
        ...HOME_RUNS[0],
        setting: {
          id: "first-run",
          path: [],
          label: "first-run",
          value: "asks",
          control: { kind: "json" },
        },
        job: tendJobListed("gardens"),
      },
    ]),
  "machines.hosts": () => answered({ hosts: [], notes: [] }),
  "machines.links": () => answered([]),
  "machines.programs": () => answered([]),
};

const viewOf = (
  opening: Opening,
  script: Script,
  screens: Screens,
  chat: boolean,
): View => ({ data: fixture(), opening, screens, script, chat });

const pageOf = (kind: "archive" | "settings"): Opening =>
  openingOf([{ kind }], { kind });

const ONE_PANE = heldScreens("phone", "one");

const HOSTED: Script = {
  "tendies.hosting": () => answered(HOSTING),
};

const ARCHIVED: Script = {
  "tendies.archived": () => answered(archivedFixture()),
};

const VIEWS = {
  "Home with its chat open": viewOf(HOME_OPENING, HOSTED, DESK_SCREENS, true),
  "a garden with its chat open": viewOf(
    openingOf([{ kind: "tendy", tendy: WREN }], { kind: "tendy", tendy: WREN }),
    HOSTED,
    DESK_SCREENS,
    true,
  ),
  "the archive": viewOf(pageOf("archive"), ARCHIVED, DESK_SCREENS, false),
  settings: viewOf(pageOf("settings"), {}, DESK_SCREENS, false),
  "the first page": viewOf(HOME_OPENING, FIRST_RUN_ASKED, DESK_SCREENS, false),
  "a phone": viewOf(HOME_OPENING, HOSTED, ONE_PANE, false),
} as const satisfies Record<string, View>;

type ViewName = keyof typeof VIEWS;

const VIEW_NAMES = Object.keys(VIEWS) as readonly ViewName[];

type Page = Awaited<ReturnType<typeof shown>>;

const callsIn = async (
  page: Page,
  does: () => void,
): Promise<readonly string[]> => {
  const from = page.calls.length;
  await page.step(does);
  return page.calls
    .slice(from)
    .map(({ name, input }) => `${name} ${JSON.stringify(input)}`)
    .sort();
};

const renamed = (data: Data, n: number): Data => ({
  ...data,
  tendies: data.tendies.map((one, at) =>
    at === n % data.tendies.length
      ? { ...one, line: `Slice ${n} is up.` }
      : one,
  ),
});

test.each(VIEW_NAMES)("an empty line draws nothing again: %s", async (name) => {
  const page = await shown(VIEWS[name], "kept");
  await page.step(() => page.changed(renamed(page.data(), 1)));
  await page.step(page.empty);
  const before = page.drawn.times;
  for (let k = 0; k < 5; k += 1) await page.step(page.empty);
  const quiet = page.drawn.times - before;
  await page.step(() => page.changed(renamed(page.data(), 2)));
  expect([quiet, page.drawn.times > before]).toEqual([0, true]);
});

const REREAD: Readonly<Record<ViewName, readonly string[]>> = {
  "Home with its chat open": ["downloads.list", "tendies.hosting"],
  "a garden with its chat open": ["downloads.list", "tendies.hosting"],
  "the archive": ["downloads.list", "tendies.archived"],
  settings: [
    "downloads.list",
    "settings.list",
    "tendies.picks",
    "tendies.settings",
    "tendy.options",
  ],
  "the first page": ["machines.links"],
  "a phone": ["downloads.list"],
};

test.each(VIEW_NAMES)(
  "an empty line still re-reads, and lines that come together re-read once: %s",
  async (name) => {
    const page = await shown(VIEWS[name], "kept");
    const one = await callsIn(page, page.empty);
    const five = await callsIn(page, () => {
      for (let k = 0; k < 5; k += 1) page.empty();
    });
    const names = [...new Set(one.map((call) => call.split(" ")[0]!))];
    expect([names, five]).toEqual([[...REREAD[name]], one]);
    if (name !== "settings") expect(one).toHaveLength(REREAD[name].length);
  },
);

test("an empty line still re-reads whether Home answers on Haiku", async () => {
  const lines = quietLines();
  const reads: string[] = [];
  const haiku: HomeHaikuCalls = {
    read: async () => {
      reads.push("read");
      return { on: false, why: null };
    },
    put: async () => refusal("unreachable", "nothing is put here"),
  };
  render(
    <QuietLinesGiven lines={lines} data={fixture()}>
      <HomeOnHaikuRow haiku={haiku} fresh="the same" />
    </QuietLinesGiven>,
  );
  await act(async () => {});
  const first = reads.length;
  await act(async () => lines.tell());
  expect([first, reads.length]).toEqual([1, 2]);
});

const lostSaid = (): boolean =>
  document.querySelector("[data-board-lost]") !== null;

test("a stream dropped while its lines are empty is lost, stays lost while its first line is refused, and is back on a line with equal data", async () => {
  const page = await shown(VIEWS["Home with its chat open"], "kept");
  await page.step(page.empty);
  const seen = [lostSaid()];
  await page.step(() => page.drops("empty"));
  seen.push(lostSaid());
  await page.step(() => page.clock.advance(LONGEST_REDIAL_MS));
  seen.push(lostSaid());
  const back = await callsIn(page, () => page.clock.advance(LONGEST_REDIAL_MS));
  seen.push(lostSaid());
  const quiet = await callsIn(page, page.empty);
  expect([seen, back.length, quiet.length]).toEqual([
    [false, true, true, false],
    2,
    2,
  ]);
});

type Step = (page: Page) => void;

const below = (random: Random, n: number): number => {
  const bytes = new Uint8Array(4);
  random.fill(bytes);
  return new DataView(bytes.buffer).getUint32(0, true) % n;
};

const stepsDrawn = (seed: bigint, count: number): readonly Step[] => {
  const random = seededRandom(seed);
  const line = (): Step => {
    const n = below(random, 1_000);
    const roll = below(random, 6);
    if (roll === 0) return (page) => page.whole();
    if (roll === 1) return (page) => page.changed(renamed(page.data(), n));
    return (page) => page.empty();
  };
  return Array.from({ length: count }, (): Step => {
    const roll = below(random, 10);
    if (roll === 0) {
      const next = below(random, 3) === 0 ? "empty" : "whole";
      return (page) => page.drops(next);
    }
    if (roll === 1) return (page) => page.clock.advance(LONGEST_REDIAL_MS);
    if (roll === 2)
      return (page) => {
        page.clock.advance(NOW_EVERY_MS);
        page.ticks.tick(NOW_EVERY_MS);
      };
    const lines = Array.from({ length: 1 + below(random, 3) }, line);
    return (page) => lines.forEach((sends) => sends(page));
  });
};

/** React counts its ids over every page drawn in the file, so each id is named by where it first stands in this one. */
const pageNow = (): string => {
  const ids = new Map<string, string>();
  return document.body.innerHTML.replace(/_r_[a-z0-9]+_/g, (id) => {
    const named = ids.get(id) ?? `id-${ids.size}`;
    ids.set(id, named);
    return named;
  });
};

const played = async (view: View, handed: Handed, steps: readonly Step[]) => {
  const page = await shown(view, handed);
  const seen: { readonly html: string; readonly calls: readonly string[] }[] =
    [];
  for (const step of steps) {
    const calls = await callsIn(page, () => step(page));
    seen.push({ html: pageNow(), calls });
  }
  cleanup();
  return { seen, drawn: page.drawn.times };
};

/** A row's picks are read once for the listing a line brings. A page drawn on every line read them once more for the drawing. */
const besidePicks = (calls: readonly string[]): readonly string[] =>
  calls.filter((call) => !call.startsWith("tendies.picks "));

describe("over drawn runs of whole, changed, empty and dropped lines, the page and its calls are those of a page handed a new document on every line", () => {
  test.each(
    VIEW_NAMES.flatMap((name, at) =>
      [1, 2].map((run) => [name, BigInt(at * 10 + run)] as const),
    ),
  )("%s, run %s", async (name, seed) => {
    const steps = stepsDrawn(seed, name === "settings" ? 12 : 30);
    const old = await played(VIEWS[name], "always new", steps);
    const now = await played(VIEWS[name], "kept", steps);
    const differing = steps.flatMap((_, at) => {
      const [was, is] = [old.seen[at]!, now.seen[at]!];
      return was.html === is.html &&
        Bun.deepEquals(besidePicks(was.calls), besidePicks(is.calls)) &&
        Bun.deepEquals(new Set(was.calls), new Set(is.calls))
        ? []
        : [{ at, html: was.html === is.html, was: was.calls, is: is.calls }];
    });
    expect(differing).toEqual([]);
    expect(now.drawn).toBeLessThan(old.drawn);
  });
});
