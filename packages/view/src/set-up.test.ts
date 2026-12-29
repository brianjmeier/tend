import { describe, expect, test } from "bun:test";

import {
  BuildId,
  RoleId,
  TendyId,
  type Json,
  type MachineEntry,
  type MachineLink,
  type NewHome,
} from "../../protocol/src/index";
import { FIXTURE_NOW, fixture } from "./fake";
import { phoneWordsFor } from "./phone-line";
import {
  ALL_LINKED,
  homeElsewhereShown,
  homeKnownOf,
  homeOutOf,
  homeRuns,
  laddersFor,
  hostsAwayWords,
  keptRefusal,
  linkedMachinesOf,
  linkedNamed,
  nameTaken,
  NO_SSH_HOSTS,
  NONE_LINKED,
  programOffersOf,
  READING_HOSTS,
  unlinkLines,
  type HomeOut,
  type HomeOutShown,
  type HostsRead,
  type LinkedSeen,
  type ProgramsRead,
} from "./set-up";

const DOWN: MachineLink["link"] = {
  kind: "down",
  since: "2026-11-11T11:00:00.000Z",
};

const linkOf = (
  machine: string,
  host: string,
  link: MachineLink["link"],
  start: MachineLink["start"],
  ownHandOff: MachineLink["ownHandOff"],
): MachineLink => ({
  machine,
  host,
  link,
  seen: null,
  build: null,
  start,
  ownHandOff,
});

const CLEAR: MachineLink["ownHandOff"] = { kind: "clear" };

const hostsRead = (
  hosts: readonly string[],
  notes: readonly string[],
): HostsRead => ({ kind: "read", hosts: { hosts, notes } });

const here = (
  links: readonly MachineLink[],
  entries: readonly MachineEntry[],
): LinkedSeen => ({ kind: "here", links, entries });

describe("the linked machines, as rows, read the same way the first screen reads them", () => {
  test("each machine kept is a row with its name and the ssh host that reaches it, in the order kept, saying how its link stands", () => {
    const links = [
      linkOf(
        "devbox",
        "tend-devbox",
        { kind: "connected" },
        { kind: "steady" },
        CLEAR,
      ),
      linkOf("studio", "studio", DOWN, { kind: "starting" }, CLEAR),
    ];
    const shown = linkedMachinesOf(
      { devbox: "tend-devbox", studio: "studio" },
      here(links, []),
      hostsRead([], []),
      FIXTURE_NOW,
    );
    expect([shown.rows, shown.none]).toEqual([
      [
        {
          machine: "devbox",
          host: "tend-devbox",
          stage: { kind: "connected" },
          handOff: null,
        },
        {
          machine: "studio",
          host: "studio",
          stage: { kind: "connecting", words: "starting Tend on studio" },
          handOff: null,
        },
      ],
      null,
    ]);
  });

  test("a link that failed says why, a hand-off of your folder that failed says why beside it, and a machine not heard says how lately it was", () => {
    const failed = linkOf(
      "devbox",
      "devbox",
      DOWN,
      { kind: "failed", why: "the ssh host devbox did not answer" },
      CLEAR,
    );
    const handOff = linkOf(
      "studio",
      "studio",
      { kind: "connected" },
      { kind: "steady" },
      {
        kind: "failed",
        why: "your folder was not handed to studio: the disk is full",
      },
    );
    const heard: MachineEntry = {
      kind: "notConnected",
      machine: "attic",
      lastConnected: "2026-11-11T09:30:00.000Z",
      reach: { kind: "trying" },
      redials: true,
    };
    const shown = linkedMachinesOf(
      { devbox: "devbox", studio: "studio", attic: "attic" },
      here([failed, handOff], [heard]),
      hostsRead([], []),
      FIXTURE_NOW,
    );
    expect(shown.rows).toEqual([
      {
        machine: "devbox",
        host: "devbox",
        stage: {
          kind: "failed",
          words:
            "Tend did not start on devbox: the ssh host devbox did not answer",
        },
        handOff: null,
      },
      {
        machine: "studio",
        host: "studio",
        stage: { kind: "connected" },
        handOff: "your folder was not handed to studio: the disk is full",
      },
      {
        machine: "attic",
        host: "attic",
        stage: { kind: "notConnected", heard: "last heard 2h ago" },
        handOff: null,
      },
    ]);
  });

  test("with no machine kept, it says none is linked yet, and nothing is refused", () => {
    expect(
      linkedMachinesOf({}, here([], []), hostsRead([], []), FIXTURE_NOW),
    ).toMatchObject({ rows: [], none: NONE_LINKED, refused: null });
    expect(NONE_LINKED).toBe("No machine is linked yet.");
  });

  test("a kept value the rows cannot read is said in words, whole, beside the rows it can read, and never as none linked", () => {
    for (const kept of [null, "devbox", ["devbox"]])
      expect(
        linkedMachinesOf(kept, here([], []), hostsRead([], []), FIXTURE_NOW),
      ).toMatchObject({ rows: [], none: null, refused: keptRefusal(kept) });
    const mixed = linkedMachinesOf(
      { devbox: 3, studio: "studio" },
      here([], []),
      hostsRead([], []),
      FIXTURE_NOW,
    );
    expect([
      mixed.rows.map((row) => row.machine),
      mixed.none,
      mixed.refused,
    ]).toEqual([
      ["studio"],
      null,
      keptRefusal({ devbox: 3, studio: "studio" }),
    ]);
    expect(keptRefusal({ devbox: 3 })).toBe(
      'What is kept for the linked machines is not each machine\'s name and the ssh host that reaches it, so Tend follows none of them: {"devbox":3}',
    );
  });

  test("a name is taken when a machine kept already has it, and the same words answer the offer and the name typed", () => {
    const kept = { studio: "studio-old", box: "devbox" };
    expect([
      nameTaken(kept, "box"),
      nameTaken(kept, "studio-2"),
      nameTaken(kept, "studio"),
    ]).toEqual([
      "box already names the machine reached by devbox: give this one a name of its own",
      null,
      linkedMachinesOf(
        kept,
        here([], []),
        hostsRead(["studio"], []),
        FIXTURE_NOW,
      ).offers[0]!.taken,
    ]);
  });

  test("Add a machine offers each ssh host not linked yet, named as the host is, and a host already reached is not offered again", () => {
    const shown = linkedMachinesOf(
      { box: "devbox" },
      here([], []),
      hostsRead(["devbox", "studio", "attic"], []),
      FIXTURE_NOW,
    );
    expect([shown.offers, shown.notes]).toEqual([
      [
        { host: "studio", name: "studio", taken: null },
        { host: "attic", name: "attic", taken: null },
      ],
      [],
    ]);
  });

  test("a host whose name already names a linked machine is offered with the words that say so, for a name of its own", () => {
    const shown = linkedMachinesOf(
      { studio: "studio-old" },
      here([], []),
      hostsRead(["studio"], []),
      FIXTURE_NOW,
    );
    expect(shown.offers).toEqual([
      {
        host: "studio",
        name: "studio",
        taken:
          "studio already names the machine reached by studio-old: give this one a name of its own",
      },
    ]);
  });

  test("each state of the ssh hosts has words: reading, none left, none named, the config's own note, a refusal whole", () => {
    const notesOf = (
      hosts: HostsRead,
      kept: { readonly [name: string]: string },
    ) => linkedMachinesOf(kept, here([], []), hosts, FIXTURE_NOW).notes;
    const missing = "~/.ssh/config is not there, so no ssh hosts are offered.";
    expect([
      notesOf({ kind: "reading" }, {}),
      notesOf(hostsRead(["devbox"], []), { devbox: "devbox" }),
      notesOf(hostsRead([], []), {}),
      notesOf(hostsRead([], [missing]), {}),
      notesOf(
        {
          kind: "refused",
          why: "the ssh hosts are read on the machine you sit at, and devbox is a machine it links",
        },
        {},
      ),
    ]).toEqual([
      [READING_HOSTS],
      [ALL_LINKED],
      [NO_SSH_HOSTS],
      [missing],
      [
        "the ssh hosts are read on the machine you sit at, and devbox is a machine it links",
      ],
    ]);
    expect([READING_HOSTS, ALL_LINKED]).toEqual([
      "Reading the ssh hosts in ~/.ssh/config.",
      "Every ssh host in ~/.ssh/config is linked.",
    ]);
  });

  test("on a linked machine, its rows show name and host alone, nothing there can be changed, and the words say machines are linked from the machine you sit at", () => {
    const shown = linkedMachinesOf(
      { studio: "studio" },
      { kind: "away", machine: "devbox" },
      hostsRead(["attic"], []),
      FIXTURE_NOW,
    );
    expect(shown).toEqual({
      rows: [{ machine: "studio", host: "studio", stage: null, handOff: null }],
      none: null,
      refused: null,
      changes: false,
      offers: [],
      notes: [hostsAwayWords("devbox")],
    });
    expect(hostsAwayWords("devbox")).toBe(
      "Machines are linked from the machine you sit at, and devbox is a machine it links.",
    );
    expect(
      linkedMachinesOf({}, here([], []), hostsRead([], []), FIXTURE_NOW)
        .changes,
    ).toBe(true);
  });

  test("a machine is linked under the name given, beside what is kept, and the value kept stays a map of name to host", () => {
    expect(linkedNamed({ devbox: "tend-devbox" }, "attic-2", "attic")).toEqual({
      devbox: "tend-devbox",
      "attic-2": "attic",
    });
    expect(linkedNamed(null, "studio", "studio")).toEqual({ studio: "studio" });
  });

  test("removing a machine says what stops, and that Tend on that machine itself is left running", () => {
    expect(
      unlinkLines({
        machine: "devbox",
        host: "tend-devbox",
        stage: null,
        handOff: null,
      }),
    ).toEqual([
      "Tend stops linking to devbox through the ssh host tend-devbox.",
      "Tendies on devbox are no longer reached from here.",
      "Tend keeps running on devbox itself: stop its daemon in devbox's section first to end it there.",
    ]);
  });
});

describe("a garden read where Home cannot be started", () => {
  test("with no Home yet it says Home is started on the Mac, and how; with Home there it says nothing, so the garden opens", () => {
    const noHome = {
      ...fixture(),
      tendies: [],
      machines: [
        {
          kind: "here" as const,
          machine: "local",
          newHome: { kind: "offered" as const },
          unreached: null,
        },
      ],
    };
    const unheard = { ...fixture(), tendies: [], machines: [] };
    const shown = phoneWordsFor("phone").homeElsewhere;
    expect([
      homeElsewhereShown(noHome, shown),
      homeElsewhereShown(unheard, shown),
      homeElsewhereShown(fixture(), shown),
    ]).toEqual([shown, shown, null]);
  });
});

describe("the screen of a window whose Home is not on its machine", () => {
  const SHED: MachineEntry = {
    kind: "here",
    machine: "the shed",
    newHome: { kind: "offered" },
    unreached: null,
  };
  const LOFT_CONNECTED: MachineEntry = {
    kind: "connected",
    machine: "the loft",
  };
  const LOFT_UNHEARD: MachineEntry = {
    kind: "notConnected",
    machine: "the loft",
    lastConnected: null,
    reach: { kind: "trying" },
    redials: true,
  };
  const ATTIC_HEARD: MachineEntry = {
    kind: "notConnected",
    machine: "the attic",
    lastConnected: "2026-11-11T11:25:00.000Z",
    reach: { kind: "trying" },
    redials: true,
  };
  const on = (machines: readonly MachineEntry[]) => ({
    ...fixture(),
    tendies: [],
    machines,
  });
  const OFFERED = { kind: "offered" } as const;
  const waitingOn = (...machines: readonly string[]) =>
    ({ kind: "waiting", machines }) as const;
  const toLoft = (newHome: NewHome): HomeOut => ({
    kind: "away",
    to: { kind: "machine", machine: "the loft" },
    newHome,
  });
  const unnamed = (newHome: NewHome): HomeOut => ({
    kind: "away",
    to: { kind: "unnamed" },
    newHome,
  });
  const READ_NONE = { kind: "read", links: [] } as const;
  const seen = (shown: HomeOutShown) => ({
    rows: shown.rows.map((row) => [
      row.machine,
      row.stage.kind,
      row.retry !== null,
    ]),
    none: shown.none !== null,
    offered: shown.again !== null,
  });

  test("away to a machine that has not answered rows it to try again and offers no new Home", () => {
    expect(
      seen(
        homeOutOf(
          toLoft(waitingOn("the loft")),
          on([SHED, LOFT_UNHEARD]),
          READ_NONE,
          FIXTURE_NOW,
        ),
      ),
    ).toEqual({
      rows: [["the loft", "notConnected", true]],
      none: false,
      offered: false,
    });
  });

  test("a connected machine the daemon still waits on has not answered; once it has, it holds no Home and a new Home is offered", () => {
    const waiting = seen(
      homeOutOf(
        toLoft(waitingOn("the loft")),
        on([SHED, LOFT_CONNECTED]),
        READ_NONE,
        FIXTURE_NOW,
      ),
    );
    const answered = seen(
      homeOutOf(
        toLoft(OFFERED),
        on([SHED, LOFT_CONNECTED]),
        READ_NONE,
        FIXTURE_NOW,
      ),
    );
    expect([waiting, answered]).toEqual([
      { rows: [["the loft", "connected", false]], none: false, offered: false },
      {
        rows: [["the loft", "holdsNoHome", false]],
        none: false,
        offered: true,
      },
    ]);
  });

  test("unheard never offers a new Home, with machines or without", () => {
    const offered = [on([SHED, LOFT_CONNECTED]), on([SHED])].map(
      (data) =>
        seen(homeOutOf({ kind: "unheard" }, data, READ_NONE, FIXTURE_NOW))
          .offered,
    );
    expect(offered).toEqual([false, false]);
  });

  test("with two machines of which one is still waited on, each row has its own stage, the named machine first, and no new Home", () => {
    expect(
      seen(
        homeOutOf(
          toLoft(waitingOn("the attic")),
          on([SHED, ATTIC_HEARD, LOFT_CONNECTED]),
          READ_NONE,
          FIXTURE_NOW,
        ),
      ),
    ).toEqual({
      rows: [
        ["the loft", "holdsNoHome", false],
        ["the attic", "notConnected", true],
      ],
      none: false,
      offered: false,
    });
  });

  test("Home shows update progress until the machine is lost, then offers recovery even with the previous link reading", () => {
    const updating = linkOf(
      "the loft",
      "loft-host",
      { kind: "updating" },
      {
        kind: "placing",
        build: BuildId.spelled("b1d2"),
        step: { kind: "fetching" },
      },
      CLEAR,
    );
    const row = (reach: typeof LOFT_UNHEARD.reach) =>
      homeOutOf(
        toLoft(waitingOn("the loft")),
        on([SHED, { ...LOFT_UNHEARD, reach }]),
        { kind: "read", links: [updating] },
        FIXTURE_NOW,
      ).rows[0]!;
    expect(row({ kind: "trying" })).toMatchObject({
      words: "The loft is downloading Tend b1d2.",
      retry: null,
    });
    const lost = { since: DOWN.since, cause: "no route", alerting: false };
    expect(row({ kind: "down", ...lost })).toMatchObject({
      stage: { kind: "notConnected" },
      retry: "Try again",
      signsIn: false,
    });
    expect(row({ kind: "signedOut", ...lost })).toMatchObject({
      stage: { kind: "notConnected" },
      retry: "Try again",
      signsIn: true,
    });
  });

  test("a machine whose start failed rows as failed, to try again", () => {
    const failed = linkOf(
      "the loft",
      "loft-host",
      DOWN,
      { kind: "failed", why: "the disk is full" },
      CLEAR,
    );
    expect(
      seen(
        homeOutOf(
          toLoft(waitingOn("the loft")),
          on([SHED, LOFT_UNHEARD]),
          { kind: "read", links: [failed] },
          FIXTURE_NOW,
        ),
      ).rows,
    ).toEqual([["the loft", "failed", true]]);
  });

  test("a machine whose start failed while signed out offers a sign-in; one failed for another reason does not", () => {
    const signsIn = (link: MachineLink["link"]) =>
      homeOutOf(
        toLoft(waitingOn("the loft")),
        on([SHED, LOFT_UNHEARD]),
        {
          kind: "read",
          links: [
            linkOf(
              "the loft",
              "loft-host",
              link,
              { kind: "failed", why: "no" },
              CLEAR,
            ),
          ],
        },
        FIXTURE_NOW,
      ).rows.map((row) => row.signsIn);
    expect([signsIn({ kind: "signedOut" }), signsIn(DOWN)]).toEqual([
      [true],
      [false],
    ]);
  });

  test("with no machine linked, it says none once the links are read, and offers what the daemon offers", () => {
    const reading = seen(
      homeOutOf(unnamed(OFFERED), on([SHED]), { kind: "reading" }, FIXTURE_NOW),
    );
    const read = seen(
      homeOutOf(unnamed(OFFERED), on([SHED]), READ_NONE, FIXTURE_NOW),
    );
    expect([reading, read]).toEqual([
      { rows: [], none: false, offered: true },
      { rows: [], none: true, offered: true },
    ]);
  });

  test("with Home on a machine out of reach, Home's listing is not opened: Home's machine rows to try again, the gardens here open, the others are faint, and Move Home here is offered only with a copy kept", () => {
    const LOFT_DOWN: MachineEntry = {
      kind: "notConnected",
      machine: "the loft",
      lastConnected: "2026-11-11T11:25:00.000Z",
      reach: {
        kind: "down",
        since: "2026-11-11T11:25:00.000Z",
        cause: "no route",
        alerting: true,
      },
      redials: true,
    };
    const gardens = [
      {
        id: TendyId.spelled("t-fern"),
        name: "Fern",
        role: RoleId.spelled("builder"),
        stands: "here",
      },
      {
        id: TendyId.spelled("t-moss"),
        name: "Moss",
        role: RoleId.spelled("reviewer"),
        stands: "faint",
      },
    ] as const;
    const shedOf = (movable: boolean): MachineEntry => ({
      ...SHED,
      unreached: { on: "the loft", gardens, movable },
    });
    const withHome = (machines: readonly MachineEntry[]) => ({
      ...fixture(),
      machines,
    });
    const knownOf = (machines: readonly MachineEntry[]) =>
      homeKnownOf(withHome(machines));
    const outOf = (movable: boolean) => {
      const known = knownOf([shedOf(movable), LOFT_DOWN]);
      if (known.kind !== "unreached") throw new Error(known.kind);
      const shown = homeOutOf(
        known,
        withHome([shedOf(movable), LOFT_DOWN]),
        READ_NONE,
        FIXTURE_NOW,
      );
      return {
        ...seen(shown),
        gardens: shown.gardens.map((one) => `${one.name} ${one.stands}`),
        move: shown.move !== null,
      };
    };
    expect([
      knownOf([shedOf(true), LOFT_DOWN]).kind,
      knownOf([SHED, LOFT_DOWN]).kind,
    ]).toEqual(["unreached", "home"]);
    expect([outOf(true), outOf(false).move]).toEqual([
      {
        rows: [["the loft", "notConnected", true]],
        none: false,
        offered: false,
        gardens: ["Fern here", "Moss faint"],
        move: true,
      },
      false,
    ]);
  });

  test("a link the entries do not list is rowed too", () => {
    const down = linkOf(
      "the loft",
      "loft-host",
      DOWN,
      { kind: "steady" },
      CLEAR,
    );
    expect(
      seen(
        homeOutOf(
          unnamed(waitingOn("the loft")),
          on([SHED]),
          { kind: "read", links: [down] },
          FIXTURE_NOW,
        ),
      ),
    ).toEqual({
      rows: [["the loft", "notConnected", true]],
      none: false,
      offered: false,
    });
  });
});

describe("whether Home can answer", () => {
  const ON = {
    name: "claude-code",
    kind: "claude-code",
    machine: "local",
    executable: "/opt/claude",
    on: true,
  };
  const RUNG = {
    program: "claude-code",
    credential: { kind: "own" },
    model: null,
    effort: null,
  };
  const LADDER = {
    name: "agents",
    rungs: [RUNG],
    onWarning: "stay",
    returnOnReset: true,
    onRefusal: null,
    serves: ["rest"],
  };

  const MAP = {
    name: "drawn",
    serves: ["rest"],
    start: "a",
    cards: [{ id: "a", route: RUNG, at: { x: 0, y: 0 } }],
    lines: [],
  };

  test("whenever Home keeps a program that is on, with or without a fallback map", () => {
    expect([
      homeRuns([ON]),
      homeRuns([ON, { ...ON, name: "pi", on: false }]),
      homeRuns([]),
      homeRuns([{ ...ON, on: false }]),
      homeRuns(null),
    ]).toEqual([true, true, false, false, false]);
  });

  test("a program added where no fallback pool is kept brings the Standard pool for everything on that program's own sign-in", () => {
    expect(laddersFor([], "pi")).toEqual([
      {
        kind: "fallbacks",
        name: "Standard",
        applies: { kind: "everything" },
        accounts: [{ program: "pi", credential: { kind: "own" } }],
        models: [],
      },
    ]);
    expect(laddersFor(null, "pi")).toEqual(laddersFor([], "pi"));
    expect([
      laddersFor([LADDER], "pi"),
      laddersFor([MAP], "pi"),
      laddersFor(laddersFor([], "pi"), "pi"),
    ]).toEqual([null, null, null]);
  });

  test("where nothing kept has a card, Standard is added beside the ones kept, in place of empty ones of its name, a kept ladder written as its two maps", () => {
    const empty = { ...LADDER, rungs: [] };
    const emptyMaps = ["accounts", "models"].map((kind) => ({
      kind,
      name: "agents",
      applies: { kind: "everything" },
      start: null,
      cards: [],
      lines: [],
    }));
    const main = laddersFor([], "pi") as readonly Json[];
    expect(laddersFor([empty], "pi")).toEqual([...emptyMaps, ...main]);
    expect(laddersFor([{ ...empty, name: "main" }, empty], "pi")).toEqual([
      ...emptyMaps,
      ...main,
    ]);
    expect(
      laddersFor(
        [{ ...empty, name: "Standard" }, { ...empty, name: "main" }, empty],
        "pi",
      ),
    ).toEqual([...emptyMaps, ...main]);
  });
});

describe("the programs a garden can add", () => {
  const MACHINES = [
    { value: "local", label: "the machine you sit at" },
    { value: "devbox", label: "devbox" },
  ];
  const LOCAL: ProgramsRead = {
    kind: "read",
    found: [
      {
        kind: "found",
        adapter: "claude-code",
        called: "Claude Code",
        path: "/opt/claude",
      },
      { kind: "found", adapter: "pi", called: "Pi", path: "/opt/pi" },
      { kind: "missing", adapter: "codex", called: "Codex" },
    ],
  };
  const KEPT = [
    {
      name: "claude-code",
      kind: "claude-code",
      machine: "local",
      executable: "/opt/claude",
      on: false,
    },
  ];

  test("each program Tend has an adapter for is a line per machine: one found is added whole in one press, one kept already says so and whether it is on, and one not found says where it was not found", () => {
    const shown = programOffersOf(
      [MACHINES[0]!],
      new Map([["local", LOCAL]]),
      KEPT,
    );
    expect(shown).toEqual({
      offers: [
        {
          kind: "added",
          key: "local:claude-code",
          adapter: "claude-code",
          called: "Claude Code",
          where: "the machine you sit at",
          path: "/opt/claude",
          on: false,
        },
        {
          kind: "add",
          key: "local:pi",
          adapter: "pi",
          called: "Pi",
          where: "the machine you sit at",
          path: "/opt/pi",
          entry: {
            name: "pi",
            kind: "pi",
            machine: "local",
            executable: "/opt/pi",
            on: true,
          },
        },
        {
          kind: "missing",
          key: "local:codex",
          adapter: "codex",
          called: "Codex",
          where: "the machine you sit at",
        },
      ],
      notes: [],
    });
  });

  test("a program kept at another path is offered at the path found, under a name of its own", () => {
    const elsewhere = [{ ...KEPT[0]!, executable: "/home/me/claude" }];
    expect(
      programOffersOf([MACHINES[0]!], new Map([["local", LOCAL]]), elsewhere)
        .offers[0],
    ).toEqual({
      kind: "add",
      key: "local:claude-code",
      adapter: "claude-code",
      called: "Claude Code",
      where: "the machine you sit at",
      path: "/opt/claude",
      entry: {
        name: "claude-code-local",
        kind: "claude-code",
        machine: "local",
        executable: "/opt/claude",
        on: true,
      },
    });
  });

  test("a name is given that no kept program has, however many of its kind are kept on that machine", () => {
    const named = (name: string, executable: string): Json => ({
      name,
      kind: "pi",
      machine: "local",
      executable,
      on: true,
    });
    const kept = [
      named("pi", "/a/pi"),
      named("pi-local", "/b/pi"),
      named("pi-local-2", "/c/pi"),
    ];
    const offered = programOffersOf(
      [MACHINES[0]!],
      new Map([["local", LOCAL]]),
      kept,
    ).offers[1];
    expect(offered?.kind === "add" ? offered.entry : null).toEqual(
      named("pi-local-3", "/opt/pi"),
    );
  });

  test("a machine still being read, and one that could not be read, each say so in place of their lines", () => {
    const reads = new Map<string, ProgramsRead>([
      ["devbox", { kind: "refused", why: "devbox is not connected" }],
    ]);
    expect(programOffersOf(MACHINES, reads, [])).toEqual({
      offers: [],
      notes: [
        "Looking for programs on the machine you sit at.",
        "The programs on devbox could not be read: devbox is not connected",
      ],
    });
  });
});
