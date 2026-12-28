import "../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import { answered, fakeClient } from "../../../../../packages/client/src/fake";
import { refusal, type Call } from "../../../../../packages/client/src/index";
import {
  RESOURCES_REGION,
  lockedBoard,
  TendyId,
  ToolkitId,
  type ListedRow,
  type MachineResources,
} from "../../../../../packages/protocol/src/index";
import {
  FIXTURE_NOW,
  fixture,
  linkDownFixture,
} from "../../../../../packages/view/src/fake";
import { homeOf, type Data } from "../../../../../packages/view/src/index";
import { drawnLiveStoring } from "../../../test-support/descriptions/seen-live";
import { computer } from "../../../test-support/stored";
import { manualClock } from "../../../../../packages/world/src/fake";
import { fakeStored } from "../../stored/fake";
import type { Stored } from "../../stored/stored";
import { resourcesShown } from "./resources-shown";
import { UNREAD, type MachineRead } from "./use-resources";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");
const REED = TendyId.spelled("t-reed");

const row = (opens: TendyId, title: string, toolkit: string): ListedRow => ({
  id: opens,
  reference: null,
  title,
  end: "full",
  word: "ready",
  tone: "ok",
  address: "127.0.0.1:54322",
  opens,
  asks: null,
  press: {
    label: "Release",
    tool: `${toolkit}.releaseFor`,
    input: { tendy: opens },
    open: [],
    glyph: "trash",
  },
  also: {
    label: "Keep",
    tool: `${toolkit}.keep`,
    input: { tendy: opens, kept: true },
    open: [],
    glyph: "on",
  },
  group: toolkit,
  tags: [],
  progress: null,
});

const kindOf = (
  toolkit: string,
  name: string,
  ...rows: readonly ListedRow[]
): MachineResources["kinds"][number] => ({
  toolkit: ToolkitId.spelled(toolkit),
  name,
  leases: { kind: "read", rows },
});

const QUIET: MachineResources = {
  load: { average: 3.1, cores: 12 },
  memory: { total: 36 * 2 ** 30, free: 15 * 2 ** 30 },
  disk: { total: 1000e9, free: 388e9 },
  kinds: [],
};

const BUSY: MachineResources = {
  load: { average: 23.2, cores: 8 },
  memory: { total: 32 * 2 ** 30, free: 5 * 2 ** 30 },
  disk: { total: 500e9, free: 19e9 },
  kinds: [
    kindOf("databases", "Databases", row(REED, "Thistle", "databases")),
    kindOf("kilns", "Kilns", row(REED, "Thistle", "kilns")),
  ],
};

const onHome = (data: Data): Data => ({
  ...data,
  tendies: data.tendies.map((tendy) =>
    tendy.parent === null
      ? {
          ...tendy,
          board: lockedBoard({ id: "board.home", regions: [RESOURCES_REGION] }),
          readings: [],
        }
      : tendy,
  ),
});

const TEXT = 'root = Stack("stack", [Listed("resources")])';

type Machines = Readonly<Record<string, MachineResources | "never answers">>;

const drawn = (
  data: Data,
  machines: Machines,
  stored: Stored = fakeStored(),
) => {
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "resources.read": ({ machine }) =>
        answered(machines[machine] as MachineResources),
      "resources.press": () =>
        answered({ kind: "done", done: { released: true } }),
    },
  });
  const call: Call = (name, input) =>
    name === "resources.read" &&
    machines[(input as { readonly machine: string }).machine] ===
      "never answers"
      ? new Promise(() => {})
      : client.call(name, input);
  return drawnLiveStoring(TEXT, onHome(data), call, stored);
};

const heldOf = async (stored: Stored, garden: TendyId) => {
  const read = await stored.read(`tend.resources.held.${garden}`, "once");
  if (read.kind !== "read") throw new Error(read.why);
  return read.value;
};

const machineNamed = (container: HTMLElement, machine: string) =>
  container.querySelector<HTMLElement>(`[data-resources-machine="${machine}"]`);

const textOf = (element: Element | null): string => element?.textContent ?? "";

test("each machine shows its room above what it holds by kind, a kind nobody wrote a drawing for among them, and only what is high is marked", async () => {
  const { view } = drawn(fixture(), {
    local: QUIET,
    devbox: BUSY,
  });
  await waitFor(() =>
    expect(machineNamed(view.container, "devbox")).toBeTruthy(),
  );
  const devbox = machineNamed(view.container, "devbox")!;
  await waitFor(() =>
    expect(
      [...devbox.querySelectorAll("[data-gauge]")].map((one) => [
        textOf(one),
        one.hasAttribute("data-high"),
      ]),
    ).toEqual([
      ["Load23 on 8 cores", true],
      ["Memory27 of 32 GB", false],
      ["Disk96% full, 19 GB left", true],
    ]),
  );
  expect([
    [...devbox.querySelectorAll("h5")].map(textOf),
    textOf(machineNamed(view.container, "local")).includes(
      "Nothing is leased here.",
    ),
  ]).toEqual([["Databases1", "Kilns1"], true]);
});

test("Release goes to the machine and toolkit that hold the lease, and that machine is read again", async () => {
  const { view, seen } = drawn(fixture(), {
    local: QUIET,
    devbox: BUSY,
  });
  const kilns = await view.findByRole("region", { name: "Kilns" });
  const read = () =>
    seen.acts.filter(
      (one) => one.kind === "readResources" && one.machine === "devbox",
    ).length;
  const before = read();
  await act(
    async () =>
      void fireEvent.click(
        within(kilns).getByRole("button", { name: /^Release/ }),
      ),
  );
  await waitFor(() => expect(read()).toBe(before + 1));
  expect(seen.acts.filter((one) => one.kind === "pressResource")).toEqual([
    {
      kind: "pressResource",
      machine: "devbox",
      garden: homeOf(fixture())!.id,
      toolkit: ToolkitId.spelled("kilns"),
      label: "Release",
      tool: "kilns.releaseFor",
      input: { tendy: REED },
    },
  ]);
});

test("a machine that goes out of reach keeps what it last held, says since when, and offers no press", async () => {
  const { view, movedTo } = drawn(fixture(), {
    local: QUIET,
    devbox: BUSY,
  });
  await view.findByRole("region", { name: "Kilns" });
  await act(async () => movedTo(onHome(linkDownFixture()), FIXTURE_NOW));
  const devbox = machineNamed(view.container, "devbox")!;
  expect([
    textOf(devbox.querySelector("[role=status]")),
    devbox.querySelectorAll("[data-list-row]").length,
    within(devbox).queryAllByRole("button", { name: /Release|Keep/ }).length,
    devbox.querySelectorAll("[data-gauge]").length,
  ]).toEqual([
    expect.stringMatching(/^Out of reach since .*This is what it held at /),
    2,
    0,
    0,
  ]);
});

test("a machine that has not answered yet is waited for by name, and does not hold up the others", async () => {
  const { view } = drawn(fixture(), {
    local: BUSY,
    devbox: "never answers",
  });
  await view.findByRole("region", { name: "Kilns" });
  expect(
    textOf(
      machineNamed(view.container, "devbox")!.querySelector("[role=status]"),
    ),
  ).toBe("Waiting for devbox to answer.");
});

test("nothing is drawn while nothing is leased and no machine runs high", async () => {
  const { view, seen } = drawn(fixture(), {
    local: QUIET,
    devbox: QUIET,
  });
  await waitFor(() => expect(seen.acts.length).toBe(2));
  await act(async () => {});
  expect(view.container.querySelector("[data-resources]")).toBeNull();
});

const shownFor = (
  over: Partial<Parameters<typeof resourcesShown>[0]>,
): ReturnType<typeof resourcesShown> =>
  resourcesShown({
    everyMachine: true,
    runsOn: new Set(["local", "devbox"]),
    held: {},
    machines: fixture().machines,
    reads: new Map([
      [
        "local",
        {
          heard: {
            resources: {
              ...QUIET,
              kinds: [
                kindOf(
                  "databases",
                  "Databases",
                  row(MOSS, "Moss", "databases"),
                ),
              ],
            },
            at: FIXTURE_NOW,
          },
          refused: null,
          late: "no",
        },
      ],
      [
        "devbox",
        {
          heard: { resources: BUSY, at: FIXTURE_NOW },
          refused: null,
          late: "no",
        },
      ],
    ]),
    nameOf: (machine) => machine,
    mayPress: true,
    now: FIXTURE_NOW,
    viewer: { timeZone: "UTC", locale: "en-US" },
    ...over,
  });

test("a garden's own board leaves out a machine where it holds nothing", () => {
  const holding = (everyMachine: boolean) =>
    shownFor({
      everyMachine,
      reads: new Map([
        [
          "local",
          {
            heard: { resources: QUIET, at: FIXTURE_NOW },
            refused: null,
            late: "no",
          },
        ],
        [
          "devbox",
          {
            heard: { resources: BUSY, at: FIXTURE_NOW },
            refused: null,
            late: "no",
          },
        ],
      ]),
    }).map((one) => one.machine);
  expect([holding(true), holding(false)]).toEqual([
    ["local", "devbox"],
    ["devbox"],
  ]);
});

const OLDER =
  "devbox runs an older Tend, which serves no resources.read: update Tend there";

const answering = (devbox: Partial<MachineRead>) =>
  new Map<string, MachineRead>([
    ["local", { ...UNREAD, heard: { resources: QUIET, at: FIXTURE_NOW } }],
    ["devbox", { ...UNREAD, ...devbox }],
  ]);

const saidFor = (devbox: Partial<MachineRead>, everyMachine: boolean) =>
  shownFor({ everyMachine, reads: answering(devbox) }).map((one) => [
    one.machine,
    one.said,
  ]);

test("a connected machine that cannot be read or never answers is said to be, on Home and on a garden's own board, though all the rest is quiet", () => {
  const unread = `devbox could not be read: ${OLDER}`;
  const slow = "devbox is slow to answer.";
  expect([
    saidFor({ refused: OLDER }, true),
    saidFor({ refused: OLDER }, false),
    saidFor({ late: "unanswered" }, true),
    saidFor({ late: "unanswered" }, false),
  ]).toEqual([
    [
      ["local", null],
      ["devbox", unread],
    ],
    [["devbox", unread]],
    [
      ["local", null],
      ["devbox", slow],
    ],
    [["devbox", slow]],
  ]);
});

test("a machine whose last read was refused shows what it held before without presses or gauges, and one that is only slow keeps both", () => {
  const heard = { resources: BUSY, at: FIXTURE_NOW };
  const shownWhen = (devbox: Partial<MachineRead>) =>
    shownFor({ reads: answering({ heard, ...devbox }) })
      .filter((one) => one.machine === "devbox")
      .map((one) => {
        const rows = one.kinds.flatMap(({ leases }) =>
          leases.kind === "read" ? leases.items : [],
        );
        return [
          one.said,
          rows.length,
          rows.filter((row) => row.press !== null || row.also !== null).length,
          one.gauges.length,
        ];
      });
  expect([
    shownWhen({ refused: "devbox did not answer within 15 s" }),
    shownWhen({ late: "slow" }),
  ]).toEqual([
    [
      [
        expect.stringMatching(
          /^devbox could not be read: .*This is what it held at /,
        ),
        2,
        0,
        0,
      ],
    ],
    [[expect.stringMatching(/^devbox is slow to answer\./), 2, 2, 3]],
  ]);
});

test("a garden's own board says which of a machine's lists could not be read", () => {
  const broken: MachineResources = {
    ...QUIET,
    kinds: [
      {
        toolkit: ToolkitId.spelled("databases"),
        name: "Databases",
        leases: { kind: "failed", why: "Leasehold did not answer" },
      },
    ],
  };
  expect(
    shownFor({
      everyMachine: false,
      reads: answering({ heard: { resources: broken, at: FIXTURE_NOW } }),
    }).map((one) => [one.machine, one.kinds.map((kind) => kind.leases)]),
  ).toEqual([
    [
      "devbox",
      [
        {
          kind: "failed",
          words: "Databases could not be read: Leasehold did not answer",
        },
      ],
    ],
  ]);
});

test("a machine whose load, memory or disk cannot be read is not taken for a quiet one", () => {
  const blind = { ...QUIET, load: null, disk: null };
  expect(
    shownFor({
      reads: answering({ heard: { resources: blind, at: FIXTURE_NOW } }),
    }).map((one) => [one.machine, one.unmeasured]),
  ).toEqual([
    ["local", null],
    ["devbox", "Load and disk could not be read."],
  ]);
});

test("a machine that is switched off with nothing known to be held does not bring Home's list up", () => {
  expect(
    shownFor({
      machines: linkDownFixture().machines,
      reads: answering({}),
    }),
  ).toEqual([]);
});

test("what a linked machine held is still shown after a reload finds it out of reach, and its leases carry no press", async () => {
  const stored = fakeStored();
  const first = drawn(fixture(), { local: QUIET, devbox: BUSY }, stored);
  await first.view.findByRole("region", { name: "Kilns" });
  await act(async () => {});
  first.view.unmount();
  const { view } = drawn(linkDownFixture(), { local: QUIET }, stored);
  await view.findByRole("region", { name: "Kilns" });
  const devbox = machineNamed(view.container, "devbox")!;
  expect([
    textOf(devbox.querySelector("[role=status]")),
    devbox.querySelectorAll("[data-list-row]").length,
    within(devbox).queryAllByRole("button", { name: /Release|Keep/ }).length,
  ]).toEqual([
    expect.stringMatching(/^Out of reach since .*This is what it held at /),
    2,
    0,
  ]);
});

test("a machine that does not answer in 10 seconds is said to be slow", async () => {
  const { view, clock } = drawn(fixture(), {
    local: BUSY,
    devbox: "never answers",
  });
  await view.findByRole("region", { name: "Kilns" });
  await act(async () => clock.advance(10_000));
  expect(
    textOf(
      machineNamed(view.container, "devbox")!.querySelector("[role=status]"),
    ),
  ).toBe("devbox is slow to answer.");
});

test("machines are read each minute while the window is seen, and not while it is hidden", async () => {
  const { seen, clock, visibility } = drawn(fixture(), {
    local: QUIET,
    devbox: BUSY,
  });
  const reads = () =>
    seen.acts.filter((one) => one.kind === "readResources").length;
  await waitFor(() => expect(reads()).toBe(2));
  await act(async () => {});
  await act(async () => clock.advance(60_000));
  const shown = reads();
  await act(async () => visibility.hide());
  await act(async () => clock.advance(180_000));
  const hidden = reads();
  await act(async () => visibility.show());
  expect([shown, hidden, reads()]).toEqual([4, 4, 6]);
});

test("where presses are not offered, as on a phone, the leases are shown without them", () => {
  expect(
    shownFor({ mayPress: false }).flatMap((one) =>
      one.kinds.flatMap((kind) =>
        kind.leases.kind === "read"
          ? kind.leases.items.map((item) => [item.title, item.press, item.also])
          : [],
      ),
    ),
  ).toEqual([
    ["Moss", null, null],
    ["Thistle", null, null],
    ["Thistle", null, null],
  ]);
});

test("going from one garden to another starts afresh, so neither shows nor keeps the other's leases", async () => {
  const stored = fakeStored();
  const both = fixture();
  const data: Data = {
    ...both,
    tendies: both.tendies.map((tendy) =>
      tendy.id === MOSS
        ? {
            ...tendy,
            board: lockedBoard({
              id: "board.garden",
              regions: [RESOURCES_REGION],
            }),
          }
        : tendy,
    ),
  };
  const machines: Record<string, MachineResources | "never answers"> = {
    local: QUIET,
    devbox: BUSY,
  };
  const { view, wentTo } = drawn(data, machines, stored);
  await view.findByRole("region", { name: "Kilns" });
  machines.local = "never answers";
  machines.devbox = "never answers";
  await act(async () => wentTo(MOSS));
  expect([
    view.queryByRole("region", { name: "Kilns" }),
    view.queryAllByRole("button", { name: /^Release/ }).length,
    await heldOf(stored, MOSS),
  ]).toEqual([null, 0, null]);
});

test("what a machine out of reach held is not lost when the line was down as the board opened", async () => {
  const facts = computer();
  const home = homeOf(fixture())!.id;
  const key = `tend.resources.held.${home}`;
  const earlier = drawn(
    fixture(),
    { local: QUIET, devbox: BUSY },
    facts.line("an earlier window", manualClock(0)).stored,
  );
  await earlier.view.findByRole("region", { name: "Kilns" });
  await waitFor(() => expect(facts.at(key)).not.toBeNull());
  const kept = facts.at(key) as Record<string, unknown>;
  earlier.view.unmount();
  const lineClock = manualClock(0);
  const line = facts.line("this window", lineClock);
  line.cut();
  const machines: Record<string, MachineResources> = { local: QUIET };
  const { view, clock } = drawn(linkDownFixture(), machines, line.stored);
  await act(async () => {});
  line.mend();
  await act(async () => lineClock.advance(1_000));
  machines.local = BUSY;
  await act(async () => clock.advance(60_000));
  await waitFor(() => expect(facts.at(key)).toHaveProperty("local"));
  expect([
    (facts.at(key) as Record<string, unknown>).devbox,
    machineNamed(view.container, "devbox")!.querySelectorAll("[data-list-row]")
      .length,
  ]).toEqual([kept.devbox, 2]);
});

test("held leases that cannot be read are never written over", async () => {
  const written: unknown[] = [];
  const stored: Stored = {
    ...fakeStored(),
    read: async () => ({ kind: "refused", why: "stored.read is not served" }),
    change: async (_, next) => (written.push(next(null)), null),
  };
  const { view } = drawn(fixture(), { local: QUIET, devbox: BUSY }, stored);
  await view.findByRole("region", { name: "Kilns" });
  await act(async () => {});
  expect(written).toEqual([]);
});

test("the last-held copy leaves the store once nothing is held, rather than stay empty", async () => {
  const stored = fakeStored();
  const home = homeOf(fixture())!.id;
  const machines: Record<string, MachineResources> = {
    local: QUIET,
    devbox: BUSY,
  };
  const { view, clock } = drawn(fixture(), machines, stored);
  await view.findByRole("region", { name: "Kilns" });
  await waitFor(async () => expect(await heldOf(stored, home)).not.toBeNull());
  machines.devbox = QUIET;
  await act(async () => clock.advance(60_000));
  await act(async () => {});
  expect(await heldOf(stored, home)).toBeNull();
});

test("an address from an older machine is shown without the login or the query it carries", async () => {
  const lease = row(REED, "Thistle", "databases");
  const { view } = drawn(fixture(), {
    local: QUIET,
    devbox: {
      ...QUIET,
      kinds: [
        kindOf("databases", "Databases", {
          ...lease,
          address: "postgres://reed:hunter2@127.0.0.1:5432/app?key=s3cret",
        }),
      ],
    },
  });
  const kind = await view.findByRole("region", { name: "Databases" });
  expect([
    textOf(kind).includes("postgres://127.0.0.1:5432/app"),
    /reed:|hunter2|s3cret/.test(kind.outerHTML),
  ]).toEqual([true, false]);
});

test("a double click on Keep keeps the lease, though the row turns to Stop keeping between its two clicks", async () => {
  let kept = false;
  const pressed: unknown[] = [];
  const holding = (): MachineResources => {
    const held = row(REED, "Thistle", "kilns");
    return {
      ...QUIET,
      kinds: [
        kindOf("kilns", "Kilns", {
          ...held,
          also: {
            ...held.also!,
            label: kept ? "Stop keeping" : "Keep",
            input: { tendy: REED, kept: !kept },
          },
        }),
      ],
    };
  };
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "resources.read": ({ machine }) =>
        answered(machine === "local" ? holding() : QUIET),
      "resources.press": ({ input }) => {
        pressed.push(input);
        kept = (input as { readonly kept: boolean }).kept;
        return answered({ kind: "done", done: { kept } });
      },
    },
  });
  const { view } = drawnLiveStoring(
    TEXT,
    onHome(fixture()),
    client.call,
    fakeStored(),
  );
  const keep = await view.findByRole("button", { name: "Keep" });
  await act(async () => void fireEvent.click(keep, { detail: 1 }));
  await waitFor(() => expect(keep.textContent).toBe("Stop keeping"));
  await act(async () => void fireEvent.click(keep, { detail: 2 }));
  expect([pressed, kept]).toEqual([[{ tendy: REED, kept: true }], true]);
});

test("with nothing leased, a waking machine that answers after 12 seconds never brings Home's list up", async () => {
  let wake = (): void => {};
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: { "resources.read": () => answered(QUIET) },
  });
  const call: Call = (name, input) =>
    name === "resources.read" &&
    (input as { readonly machine: string }).machine === "devbox"
      ? new Promise((answer) => {
          wake = () => void client.call(name, input).then(answer);
        })
      : client.call(name, input);
  const { view, clock } = drawnLiveStoring(
    TEXT,
    onHome(fixture()),
    call,
    fakeStored(),
  );
  const list = () => view.queryByRole("region", { name: "Resources" });
  await act(async () => {});
  await act(async () => clock.advance(9_000));
  const before = list() !== null;
  await act(async () => clock.advance(3_000));
  const waking = list() !== null;
  await act(async () => wake());
  expect([before, waking, list() !== null]).toEqual([false, false, false]);
});

test("with nothing leased, a machine that never answers brings Home's list up after 30 seconds, and one that refuses at once", async () => {
  const { view, clock } = drawn(fixture(), {
    local: QUIET,
    devbox: "never answers",
  });
  const list = () => view.queryByRole("region", { name: "Resources" }) !== null;
  await act(async () => {});
  await act(async () => clock.advance(29_000));
  const waking = list();
  await act(async () => clock.advance(1_000));
  expect([waking, list(), saidFor({ refused: OLDER }, true).length]).toEqual([
    false,
    true,
    2,
  ]);
});

test("a slow machine is named only in a list that already shows, and what it held before a reload brings none up by itself", () => {
  const held = {
    devbox: { kinds: BUSY.kinds, at: FIXTURE_NOW - 60_000 },
  };
  const quiet = answering({ late: "slow" });
  const busy = new Map(quiet).set("local", {
    ...UNREAD,
    heard: { resources: BUSY, at: FIXTURE_NOW },
  });
  const said = (
    reads: typeof quiet,
    everyMachine: boolean,
    kept: typeof held | {},
  ) =>
    shownFor({ everyMachine, reads, held: kept }).map((one) => [
      one.machine,
      one.said?.split(".")[0] ?? null,
    ]);
  const named = [
    ["local", null],
    ["devbox", "devbox is slow to answer"],
  ];
  expect(
    [true, false].flatMap((every) => [
      said(quiet, every, {}),
      said(quiet, every, held),
      said(busy, every, {}),
    ]),
  ).toEqual([[], [], named, [], [], named]);
});

const linkedAnswering = (answers: () => Promise<unknown>) => {
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: { "resources.read": () => answered(QUIET) },
  });
  const call: Call = (name, input) =>
    name === "resources.read" &&
    (input as { readonly machine: string }).machine === "devbox"
      ? (answers() as never)
      : client.call(name, input);
  const drawnOn = drawnLiveStoring(TEXT, onHome(fixture()), call, fakeStored());
  const list = () =>
    drawnOn.view.queryByRole("region", { name: "Resources" }) !== null;
  const passing = async (seconds: number): Promise<void> => {
    for (let at = 0; at < seconds; at += 1)
      await act(async () => drawnOn.clock.advance(1_000));
  };
  return { ...drawnOn, list, passing };
};

test("a link that gives up after 15 seconds is no refusal: the list waits for 30, and never comes up for a machine that answers before", async () => {
  const gaveUp = async (on: () => ReturnType<typeof linkedAnswering>) => {
    await Promise.resolve();
    return new Promise((answer) => {
      on().clock.setTimeout(
        () => answer(refusal("machine", "devbox did not answer within 15 s")),
        15_000,
      );
    });
  };
  const silent: ReturnType<typeof linkedAnswering> = linkedAnswering(() =>
    gaveUp(() => silent),
  );
  await act(async () => {});
  await silent.passing(29);
  const before = silent.list();
  await silent.passing(2);
  const after = silent.list();
  cleanup();
  let asked = 0;
  const waking: ReturnType<typeof linkedAnswering> = linkedAnswering(() => {
    asked += 1;
    return asked === 1 ? gaveUp(() => waking) : Promise.resolve(QUIET);
  });
  await act(async () => {});
  await waking.passing(40);
  expect([before, after, asked > 1, waking.list()]).toEqual([
    false,
    true,
    true,
    false,
  ]);
});

test("a machine that refuses, as an older Tend does, still brings the list up at once", async () => {
  const older = linkedAnswering(async () => refusal("unknown", OLDER));
  await act(async () => {});
  expect(older.list()).toBe(true);
});

test("Again on a list that came up for a machine that never answers keeps the list up", async () => {
  const silent = linkedAnswering(() => new Promise(() => {}));
  await act(async () => {});
  await silent.passing(31);
  const before = silent.list();
  await act(
    async () =>
      void fireEvent.click(silent.view.getByRole("button", { name: "Again" })),
  );
  await silent.passing(12);
  expect([before, silent.list()]).toEqual([true, true]);
});

test("a connected machine whose read failed brings the list up at once, with its reason", async () => {
  const why = "devbox refused it: the disk could not be read";
  const broken = linkedAnswering(async () => refusal("failed", why));
  await act(async () => {});
  expect(
    textOf(
      machineNamed(broken.view.container, "devbox")?.querySelector(
        "[role=status]",
      ) ?? null,
    ),
  ).toContain(why);
});
