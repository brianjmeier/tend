import { chooseOption } from "../../test-support/select";
import { openMenu, ringOf } from "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import {
  isRefused,
  refusal,
  type Refused,
} from "../../../../packages/client/src/index";
import {
  ProgramName,
  type AccountRow,
  type AccountSpent,
  type Answer,
  type DailyReset,
  type ProgramAccounts,
  type QuotaSnapshot,
  type SignInAccount,
  type SignInStanding,
  type SignInStarted,
  type SignInStatus,
} from "../../../../packages/protocol/src/index";
import { TEST_VIEWER } from "../../test-support/picker";
import { markBeside, markOf, PLAIN } from "../../test-support/program-marks";
import {
  manualClock,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import { TimersContext } from "../kit/timers";
import { WordsContext, type Words } from "../transcript/markdown";
import { NO_TENDY_REFS } from "../transcript/tendy-refs";
import {
  AccountsSection,
  spentWords,
  type AccountCalls,
} from "../descriptions/parts/settings/accounts";

const handed: string[] = [];

const WORDS: Words = {
  open: (href) => void handed.push(href),
  copy: async () => {},
  file: async () => ({ kind: "opened" }),
  notice: () => {},
  tendies: NO_TENDY_REFS,
  machine: null,
};

afterEach(() => {
  cleanup();
  handed.length = 0;
});

const NOW = Date.parse("2026-01-05T09:00:00.000Z");

const CLAUDE = ProgramName.spelled("claude-code");
const PI = ProgramName.spelled("work-pi");
const OPENCODE = ProgramName.spelled("opencode");

const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;

const refused = (why: string): Answer => ({
  kind: "refused",
  refusal: { kind: { kind: "invalid" }, why },
});

const done = (said: string): Answer => ({
  kind: "done",
  done: { [said]: true } as never,
});

const STARTING: readonly ProgramAccounts[] = [
  {
    program: CLAUDE,
    shown: "Claude Code",
    adapter: "claude-code",
    takes: "home",
    signsIn: "here",
    underWay: [],
    accounts: [
      { kind: "own", spent: null },
      {
        kind: "home",
        name: "night",
        home: "/tend/homes/claude-code/night",
        state: "signedOut",
        spent: { window: "signed_out", until: null, reason: null },
      },
    ],
  },
  {
    program: PI,
    shown: "Pi",
    adapter: "pi",
    takes: "tag",
    signsIn: "none",
    underWay: [],
    accounts: [
      { kind: "own", spent: null },
      {
        kind: "tag",
        name: "team",
        reset: { at: "09:00", zone: "Europe/Berlin" },
        spent: null,
      },
      {
        kind: "tag",
        name: "spare",
        reset: null,
        spent: {
          window: "budget",
          until: "2026-01-05T11:00:00.000Z",
          reason: "budget exceeded",
        },
      },
    ],
  },
  {
    program: OPENCODE,
    shown: "OpenCode",
    adapter: "opencode",
    takes: "none",
    underWay: [],
    signsIn: "none",
    accounts: [{ kind: "own", spent: null }],
  },
];

type Change = (
  program: ProgramName,
  rows: (was: readonly AccountRow[]) => readonly AccountRow[],
) => void;

type Signing = {
  readonly started: (
    program: ProgramName,
    account: SignInAccount,
  ) => SignInStarted | Refused;
  readonly finish: (code: string, change: Change) => SignInStatus | Refused;
  readonly status: (change: Change) => SignInStatus | Refused;
};

const NO_SIGN_IN: Signing = {
  started: () => refusal("invalid", "No sign-in is offered here."),
  finish: () => refusal("invalid", "No sign-in is offered here."),
  status: () => refusal("invalid", "No sign-in is offered here."),
};

const kept = (start: readonly ProgramAccounts[], signing: Signing) => {
  let held: readonly ProgramAccounts[] = start;
  let steps = 0;
  const stood = (answer: SignInStatus | Refused): SignInStanding | Refused =>
    isRefused(answer) ? answer : { step: (steps += 1), status: answer };
  const sent: string[] = [];
  const change: Change = (program, rows) => {
    held = held.map((one) =>
      one.program === program ? { ...one, accounts: rows(one.accounts) } : one,
    );
  };
  const calls: AccountCalls = {
    list: async () => held,
    retryable: async () => [],
    providers: async () => ({ keys: null, providers: [], named: [] }),
    addKey: async () => refused("This test adds no key."),
    add: async (program, name) => {
      sent.push(`add ${program} ${name}`);
      if (!NAME.test(name))
        return refused(
          `The provider name ${JSON.stringify(name)} must be letters, digits, hyphens or underscores.`,
        );
      const takes = held.find((one) => one.program === program)!.takes;
      const row: AccountRow =
        takes === "tag"
          ? { kind: "tag", name, reset: null, spent: null }
          : {
              kind: "home",
              name,
              home: `/tend/homes/${program}/${name}`,
              state: "signedOut",
              spent: null,
            };
      change(program, (was) => [...was, row]);
      return done("added");
    },
    remove: async (program, name) => {
      sent.push(`remove ${program} ${name}`);
      change(program, (was) =>
        was.filter((one) => one.kind === "own" || one.name !== name),
      );
      return done("removed");
    },
    retry: async (program, account) => {
      change(program, (rows) =>
        rows.map((row) =>
          row.kind === account.kind &&
          (row.kind === "own" ||
            (account.kind === "home" && row.name === account.name))
            ? { ...row, spent: null }
            : row,
        ),
      );
      return done("retrying");
    },
    schedule: async (program, name, reset: DailyReset | null) => {
      sent.push(
        `schedule ${program} ${name} ${reset === null ? "none" : `${reset.at} ${reset.zone}`}`,
      );
      if (reset !== null && !/^\d\d:\d\d$/.test(reset.at))
        return refused(
          `The reset time ${JSON.stringify(reset.at)} must be HH:MM, 00:00 to 23:59.`,
        );
      change(program, (was) =>
        was.map((one) =>
          one.kind === "tag" && one.name === name ? { ...one, reset } : one,
        ),
      );
      return done("scheduled");
    },
    signIn: async (program, account) => {
      sent.push(
        `sign in ${program} ${account.kind === "own" ? "own" : account.name}`,
      );
      return signing.started(program, account);
    },
    finishSignIn: async (key, code) => {
      sent.push(`finish ${key} ${code}`);
      return stood(signing.finish(code, change));
    },
    signInStatus: async () => stood(signing.status(change)),
    cancelSignIn: async (key) => {
      sent.push(`cancel ${key}`);
      return {
        step: 9,
        status: { kind: "failed", why: "The sign-in was cancelled.", said: [] },
      };
    },
  };
  return { calls, sent, change };
};

const shown = (calls: AccountCalls) => shownOn(calls, manualClock(0));

const shownClosed = async (calls: AccountCalls, clock: ManualClock) => {
  const view = await act(async () =>
    render(
      <WordsContext.Provider value={WORDS}>
        <TimersContext.Provider value={clock}>
          <AccountsSection
            calls={calls}
            machine="devbox"
            on={null}
            where={{ kind: "away", name: "devbox" }}
            now={NOW}
            viewer={TEST_VIEWER}
          />
        </TimersContext.Provider>
      </WordsContext.Provider>,
    ),
  );
  await waitFor(() =>
    expect(document.querySelector("[data-account-program]")).not.toBeNull(),
  );
  return view;
};

const opener = (name: string): HTMLElement | null =>
  program(name).querySelector(
    "[data-program-row] [aria-expanded]:not([aria-haspopup])",
  );

const openEvery = async (): Promise<void> => {
  for (const one of [
    ...document.querySelectorAll(
      "[data-program-row] [aria-expanded='false']:not([aria-haspopup])",
    ),
  ])
    await act(async () => void fireEvent.click(one));
};

const shownOn = async (calls: AccountCalls, clock: ManualClock) => {
  const view = await shownClosed(calls, clock);
  await openEvery();
  return view;
};

const program = (name: string): HTMLElement =>
  document.querySelector(`[data-account-program="${name}"]`) as HTMLElement;

const wordsIn = (row: Element): readonly string[] =>
  [
    ...row.querySelectorAll("[data-row-label], [data-said], [data-status]"),
  ].flatMap((part) =>
    part.hasAttribute("data-row-label")
      ? [...part.childNodes].map((node) => node.textContent ?? "")
      : [part.textContent ?? ""],
  );

const rowsOf = (name: string): readonly string[] =>
  [...program(name).querySelectorAll("[data-account-row]")].map((one) =>
    wordsIn(one).join(" | "),
  );

const programRowOf = (name: string): string =>
  [
    ...(
      program(name).querySelector("[data-program-row]") as HTMLElement
    ).querySelectorAll("[data-row-label], [data-row-sub], [data-status]"),
  ]
    .map((part) => part.textContent ?? "")
    .join(" | ");

const press = (element: HTMLElement): Promise<void> =>
  act(async () => void fireEvent.click(element));

const key = (element: HTMLElement, name: string): Promise<void> =>
  act(async () => void fireEvent.keyDown(element, { key: name }));

const menuOf = async (row: HTMLElement, name: string): Promise<HTMLElement> => {
  await act(async () =>
    openMenu(within(row).getByRole("button", { name: `More for ${name}` })),
  );
  return within(document.body).getByRole("menu", { name: `More for ${name}` });
};

const chosen = async (
  row: HTMLElement,
  name: string,
  item: string,
): Promise<void> => {
  const menu = await menuOf(row, name);
  await press(within(menu).getByRole("menuitem", { name: item }));
};

describe("a machine's accounts", () => {
  test("a spent account with no end, a guessed one among them, says no end is known and names no time", () => {
    expect([
      spentWords(
        { window: "spend_limit", until: null, reason: null },
        { now: 0, viewer: TEST_VIEWER },
      ),
      spentWords(
        { window: "five_hour", until: null, reason: null },
        { now: NOW, viewer: TEST_VIEWER },
      ),
    ]).toEqual([
      "spend-limit limit · no reset time given",
      "five-hour window · no reset time given",
    ]);
  });

  test("each program is one row: its name over its accounts' names, how they stand as one status, and its accounts only once the row is pressed", async () => {
    await shownClosed(kept(STARTING, NO_SIGN_IN).calls, manualClock(0));
    expect(["claude-code", "work-pi", "opencode"].map(programRowOf)).toEqual([
      "Claude Code | night | signed out",
      "Pi | team · spare | 1 at its limit",
      "OpenCode | Runs on the machine's own sign-in",
    ]);
    expect([
      document.querySelectorAll("[data-account-row]").length,
      opener("claude-code")?.getAttribute("aria-expanded"),
      opener("opencode"),
    ]).toEqual([0, "false", null]);
    await press(opener("claude-code")!);
    expect([
      rowsOf("claude-code"),
      opener("claude-code")?.getAttribute("aria-expanded"),
    ]).toEqual([["night | Provider | signed out"], "true"]);
    await press(opener("claude-code")!);
    expect(rowsOf("claude-code")).toEqual([]);
  });

  test("a program whose accounts are all fine says signed in, one with keys alone claims nothing, and two that need you are counted", async () => {
    const fine: readonly ProgramAccounts[] = [
      {
        ...STARTING[0]!,
        accounts: [
          { kind: "own", spent: null },
          {
            kind: "home",
            name: "day",
            home: "/tend/homes/claude-code/day",
            state: "signedIn",
            spent: null,
          },
        ],
      },
      {
        ...STARTING[1]!,
        keys: [
          {
            program: STARTING[1]!.program,
            tag: "team",
            label: "team",
            endpoint: "https://proxy.example.com/v1",
          },
        ],
        accounts: [
          { kind: "own", spent: null },
          { kind: "tag", name: "team", reset: null, spent: null },
        ],
      },
      {
        ...STARTING[0]!,
        program: ProgramName.spelled("two"),
        shown: "Two",
        accounts: [
          {
            kind: "own",
            spent: { window: "signed_out", until: null, reason: null },
          },
          {
            kind: "home",
            name: "dusk",
            home: "/tend/homes/two/dusk",
            state: "signedOut",
            spent: null,
          },
        ],
      },
    ];
    await shownClosed(kept(fine, NO_SIGN_IN).calls, manualClock(0));
    const status = (name: string) => [
      program(name).querySelector("[data-program-row] [data-status]")
        ?.textContent,
      program(name)
        .querySelector("[data-program-row] [data-status]")
        ?.getAttribute("data-tone"),
    ];
    expect([status("claude-code"), status("work-pi"), status("two")]).toEqual([
      ["signed in", "fine"],
      [undefined, undefined],
      ["2 signed out", "waits"],
    ]);
  });

  test("only an account signed out waits on you: one at its limit is a caution, and is not counted with those that wait", async () => {
    const limited = (name: string) =>
      ({
        kind: "tag",
        name,
        reset: null,
        spent: {
          window: "budget",
          until: "2026-01-05T11:00:00.000Z",
          reason: "budget exceeded",
        },
      }) as const;
    const out = {
      kind: "home",
      name: "dusk",
      home: "/tend/homes/two/dusk",
      state: "signedOut",
      spent: null,
    } as const;
    const given = (
      program: string,
      accounts: ProgramAccounts["accounts"],
    ): ProgramAccounts => ({
      ...STARTING[1]!,
      program: ProgramName.spelled(program),
      accounts: [{ kind: "own", spent: null }, ...accounts],
    });
    await shownClosed(
      kept(
        [
          given("one", [limited("team"), limited("spare")]),
          given("both", [out, limited("team")]),
          given("alone", [limited("team")]),
        ],
        NO_SIGN_IN,
      ).calls,
      manualClock(0),
    );
    const status = (name: string) => {
      const shown = program(name).querySelector(
        "[data-program-row] [data-status]",
      )!;
      return [shown.textContent, shown.getAttribute("data-tone")];
    };
    expect([status("one"), status("both"), status("alone")]).toEqual([
      ["2 at their limit", "warn"],
      ["1 signed out", "waits"],
      ["budget exceeded", "warn"],
    ]);
  });

  test("a program with several accounts counts the one signed out without naming it, and its row names the machine when the page holds several", async () => {
    const two: readonly ProgramAccounts[] = [
      {
        ...STARTING[0]!,
        accounts: [
          { kind: "own", spent: null },
          {
            kind: "home",
            name: "day",
            home: "/tend/homes/claude-code/day",
            state: "signedIn",
            spent: null,
          },
          {
            kind: "home",
            name: "night",
            home: "/tend/homes/claude-code/night",
            state: "signedOut",
            spent: null,
          },
        ],
      },
    ];
    await act(async () =>
      render(
        <WordsContext.Provider value={WORDS}>
          <TimersContext.Provider value={manualClock(0)}>
            <AccountsSection
              calls={kept(two, NO_SIGN_IN).calls}
              machine="devbox"
              on="devbox"
              where={{ kind: "away", name: "devbox" }}
              now={NOW}
              viewer={TEST_VIEWER}
            />
          </TimersContext.Provider>
        </WordsContext.Provider>,
      ),
    );
    await waitFor(() =>
      expect(programRowOf("claude-code")).toBe(
        "Claude Code | day · night · on devbox | 1 signed out",
      ),
    );
  });

  test("opened, a home is its name and its state, a key says so with its daily reset, a spent one what it is under, and the machine's own sign-in shows only once it needs you", async () => {
    await shown(kept(STARTING, NO_SIGN_IN).calls);
    expect([
      rowsOf("claude-code"),
      rowsOf("work-pi"),
      rowsOf("opencode"),
    ]).toEqual([
      ["night | Provider | signed out"],
      [
        "team | Key · resets daily 09:00 Europe/Berlin",
        "spare | Key · budget · frees at 11:00 AM | budget exceeded",
      ],
      [],
    ]);
  });

  test("a program that takes a home offers Add provider in its ⋯, one that takes a key Add key, and one that takes none has no ⋯", async () => {
    const view = await shown(kept(STARTING, NO_SIGN_IN).calls);
    const items = async (name: string, shown: string) =>
      [
        ...(
          await menuOf(
            program(name).querySelector("[data-program-row]") as HTMLElement,
            shown,
          )
        ).querySelectorAll("[role=menuitem]"),
      ].map((one) => one.textContent);
    expect([
      await items("claude-code", "Claude Code"),
      await items("work-pi", "Pi"),
      within(program("opencode")).queryByRole("button", { name: /^More for/ }),
    ]).toEqual([["Add provider"], ["Add key"], null]);
    expect(view.queryByRole("button", { name: /^Add/ })).toBeNull();
  });

  test("Add's name field draws the app's one focus ring and nothing takes it off", async () => {
    await shown(kept(STARTING, NO_SIGN_IN).calls);
    await chosen(
      program("work-pi").querySelector("[data-program-row]") as HTMLElement,
      "Pi",
      "Add key",
    );
    expect(
      ringOf(
        within(program("work-pi")).getByRole("textbox", {
          name: "New Pi key name",
        }),
      ),
    ).toEqual([[], false]);
  });

  test("Add opens a name field under a closed program, opening it: Enter adds and closes the field, Escape closes it and sends nothing", async () => {
    const fake = kept(STARTING, NO_SIGN_IN);
    await shownClosed(fake.calls, manualClock(0));
    const head = program("work-pi").querySelector(
      "[data-program-row]",
    ) as HTMLElement;
    await chosen(head, "Pi", "Add key");
    const field = within(program("work-pi")).getByRole("textbox", {
      name: "New Pi key name",
    });
    expect(opener("work-pi")?.getAttribute("aria-expanded")).toBe("true");
    await key(field, "Escape");
    expect(within(program("work-pi")).queryByRole("textbox")).toBeNull();
    await chosen(head, "Pi", "Add key");
    const again = within(program("work-pi")).getByRole("textbox", {
      name: "New Pi key name",
    });
    fireEvent.change(again, { target: { value: "night-shift" } });
    await key(again, "Enter");
    await waitFor(() =>
      expect(rowsOf("work-pi").at(-1)).toBe("night-shift | Key"),
    );
    expect([
      fake.sent,
      within(program("work-pi")).queryByRole("textbox"),
    ]).toEqual([["add work-pi night-shift"], null]);
  });

  test("a refused name is said in the daemon's words under the field, which stays open with what was typed", async () => {
    await shown(kept(STARTING, NO_SIGN_IN).calls);
    await chosen(
      program("claude-code").querySelector("[data-program-row]") as HTMLElement,
      "Claude Code",
      "Add provider",
    );
    const field = within(program("claude-code")).getByRole("textbox", {
      name: "New Claude Code provider name",
    }) as HTMLInputElement;
    fireEvent.change(field, { target: { value: "../away" } });
    await key(field, "Enter");
    await waitFor(() =>
      expect(
        within(program("claude-code")).getByRole("alert").textContent,
      ).toBe(
        'The provider name "../away" must be letters, digits, hyphens or underscores.',
      ),
    );
    expect(field.value).toBe("../away");
  });

  test("a home's folder is said in its ⋯ and nowhere on the page, and no trash press sits outside a menu", async () => {
    const view = await shown(kept(STARTING, NO_SIGN_IN).calls);
    const night = rowOf("claude-code", "night");
    const before = [
      view.queryByText(/\/tend\/homes/),
      view.queryAllByRole("button", { name: /^Remove/ }).length,
    ];
    const menu = await menuOf(night, "night");
    expect([
      before,
      within(menu).getByText("/tend/homes/claude-code/night").textContent,
    ]).toEqual([[null, 0], "/tend/homes/claude-code/night"]);
  });

  test("a home marked signed out and a home signed out with no mark each say signed out once, as a status that needs you", async () => {
    const start = STARTING.map((one) =>
      one.program === CLAUDE
        ? {
            ...one,
            accounts: [
              ...one.accounts,
              {
                kind: "home" as const,
                name: "dawn",
                home: "/tend/homes/claude-code/dawn",
                state: "signedOut" as const,
                spent: null,
              },
            ],
          }
        : one,
    );
    await shown(kept(start, NO_SIGN_IN).calls);
    const said = (row: HTMLElement) =>
      [...row.querySelectorAll("[data-said], [data-status]")]
        .map((part) => [part.textContent ?? "", part.getAttribute("data-tone")])
        .filter(([words]) => /signed out/i.test(words ?? ""));
    expect([
      said(rowOf("claude-code", "night")),
      said(rowOf("claude-code", "dawn")),
    ]).toEqual([[["signed out", "waits"]], [["signed out", "waits"]]]);
  });

  test("a signed-out account in a folder of its own offers Sign in on its row, with the key glyph, and no command to copy or sentence to run it by hand", async () => {
    const view = await shown(kept(STARTING, NO_SIGN_IN).calls);
    const night = within(rowOf("claude-code", "night"));
    expect(
      night
        .getByRole("button", { name: "Sign in" })
        .querySelector("[data-glyph='key']"),
    ).not.toBeNull();
    expect([
      night.queryByRole("button", { name: "Copy" }),
      night.queryByText(/\/bin\/claude/),
      within(view.container).queryAllByText(/^To sign /).length,
    ]).toEqual([null, null, 0]);
  });

  test("Remove in an account's ⋯ removes it and the list is read again", async () => {
    const fake = kept(STARTING, NO_SIGN_IN);
    await shown(fake.calls);
    await chosen(rowOf("claude-code", "night"), "night", "Remove");
    await waitFor(() => expect(rowsOf("claude-code")).toEqual([]));
    expect(fake.sent).toEqual(["remove claude-code night"]);
  });

  test("a key's daily reset opens from its ⋯ with its time and zone, Save sets it, No daily reset clears it, the time is picked as a time of day and the zone from the platform's zones, never typed", async () => {
    const fake = kept(STARTING, NO_SIGN_IN);
    await shown(fake.calls);
    await chosen(rowOf("work-pi", "spare"), "spare", "Set daily reset");
    const panel = within(
      program("work-pi").querySelector(
        "[data-account-schedule]",
      ) as HTMLElement,
    );
    expect(panel.getByText("Budget resets daily at")).toBeDefined();
    const at = panel.getByLabelText(
      "spare resets daily at",
    ) as HTMLInputElement;
    const zone = panel.getByRole("button", { name: "UTC" });
    expect([
      at.value,
      zone.textContent,
      zone.querySelector("svg") !== null,
      panel.queryByRole("textbox"),
      panel.queryByRole("button", { name: "No daily reset" }),
    ]).toEqual(["00:00", "UTC", true, null, null]);
    expect(at.getAttribute("type")).toBe("time");
    fireEvent.change(at, { target: { value: "06:30" } });
    await press(zone);
    const zones = within(document.body).getByRole("dialog", {
      name: "The zone spare resets in",
    });
    fireEvent.change(within(zones).getByRole("combobox"), {
      target: { value: "asia/tok" },
    });
    await press(within(zones).getAllByRole("option")[0]!);
    expect([
      document.querySelector('[role="dialog"]'),
      Intl.supportedValuesOf("timeZone").includes("Asia/Tokyo"),
      panel.getByRole("button", { name: "Asia/Tokyo" }).textContent,
    ]).toEqual([null, true, "Asia/Tokyo"]);
    await press(panel.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(rowsOf("work-pi")[1]).toBe(
        "spare | Key · resets daily 06:30 Asia/Tokyo · budget · frees at 11:00 AM | budget exceeded",
      ),
    );
    await chosen(
      rowOf("work-pi", "team"),
      "team",
      "Resets daily 09:00 Europe/Berlin",
    );
    await press(
      within(
        program("work-pi").querySelector(
          "[data-account-schedule]",
        ) as HTMLElement,
      ).getByRole("button", { name: "No daily reset" }),
    );
    await waitFor(() => expect(rowsOf("work-pi")[0]).toBe("team | Key"));
    expect(fake.sent).toEqual([
      "schedule work-pi spare 06:30 Asia/Tokyo",
      "schedule work-pi team none",
    ]);
  });

  test("Try again now removes both copies of a saved weekly limit without a turn", async () => {
    const reason = "You've hit your weekly limit";
    const rows: readonly ProgramAccounts[] = [
      {
        ...STARTING[0]!,
        accounts: STARTING[0]!.accounts.map((row) =>
          row.kind === "home"
            ? {
                ...row,
                state: "signedIn",
                spent: {
                  window: "seven_day",
                  until: "2026-01-07T16:00:00.000Z",
                  reason,
                },
              }
            : row,
        ),
      },
    ];
    const clock = manualClock(NOW);
    const { calls, change } = kept(rows, NO_SIGN_IN);
    const view = await shownOn(
      {
        ...calls,
        retryable: async () => [
          {
            program: CLAUDE,
            account: { kind: "home", name: "night" },
            spent: { ...rows[0]!.accounts[1]!.spent!, occurrence: 7 },
          },
        ],
      },
      clock,
    );
    expect(view.getAllByText(reason)).toHaveLength(2);
    await press(
      within(rowOf(CLAUDE, "night")).getByRole("button", {
        name: "Try again now",
      }),
    );
    expect(view.queryByText(reason)).toBeNull();
    expect(rowsOf(CLAUDE)).toEqual(["night | Provider | signed in"]);
    change(CLAUDE, () => rows[0]!.accounts);
    await act(async () => void clock.advance(60_000));
    expect(view.getAllByText(reason)).toHaveLength(2);
  });

  test("an older linked machine still lists limits but offers no unversioned retry", async () => {
    const reason = "You've hit your weekly limit";
    const { calls } = kept(
      [
        {
          ...STARTING[0]!,
          accounts: STARTING[0]!.accounts.map((row) =>
            row.kind === "home"
              ? { ...row, spent: { window: "seven_day", until: null, reason } }
              : row,
          ),
        },
      ],
      NO_SIGN_IN,
    );
    const view = await shownOn(
      {
        ...calls,
        retryable: async () => refusal("unknown", "Update Tend there"),
      },
      manualClock(NOW),
    );
    expect(view.getAllByText(reason)).toHaveLength(2);
    const menu = await menuOf(rowOf(CLAUDE, "night"), "night");
    expect(
      within(rowOf(CLAUDE, "night")).queryByRole("button", {
        name: "Try again now",
      }),
    ).toBeNull();
    expect(within(menu).getByRole("menuitem", { name: "Remove" })).toBeTruthy();
  });

  test("an open listing rechecks a weekly limit before reset and replaces both copies when the machine answers", async () => {
    const clock = manualClock(NOW);
    const reason = "You've hit your weekly limit";
    const listed = (spent: AccountSpent | null): readonly ProgramAccounts[] => [
      {
        ...STARTING[0]!,
        accounts: STARTING[0]!.accounts.map((row) =>
          row.kind === "home" ? { ...row, state: "signedIn", spent } : row,
        ),
      },
    ];
    let current = listed({
      window: "seven_day",
      reason,
      until: "2026-01-07T16:00:00.000Z",
    });
    const view = await shownOn(
      { ...kept(current, NO_SIGN_IN).calls, list: async () => current },
      clock,
    );
    expect(view.getAllByText(reason)).toHaveLength(2);
    current = listed(null);
    await act(async () => void clock.advance(60_000));
    expect([programRowOf(CLAUDE), rowsOf(CLAUDE)]).toEqual([
      "Claude Code | night | signed in",
      ["night | Provider | signed in"],
    ]);
  });

  test("a late listing cannot show an expired limit on either row", async () => {
    const clock = manualClock(Date.parse("2026-01-05T11:00:00.000Z"));
    await shownOn(kept(STARTING, NO_SIGN_IN).calls, clock);
    expect([programRowOf(PI), rowsOf(PI)[1]]).toEqual([
      "Pi | team · spare",
      "spare | Key",
    ]);
  });

  test("at reset neither a slow reread nor a broken link keeps an expired claim", async () => {
    const before = Date.parse("2026-01-05T11:00:00.000Z") - 1;
    const clock = manualClock(before);
    const pending = Promise.withResolvers<Refused>();
    const listed = kept(STARTING, NO_SIGN_IN).calls;
    const view = await shownOn(
      {
        ...listed,
        list: async () =>
          clock.now() > before ? pending.promise : listed.list(),
      },
      clock,
    );
    expect(view.getByText("budget exceeded")).toBeDefined();
    await act(async () => void clock.advance(1));
    expect(view.queryByText("budget exceeded")).toBeNull();
    await act(async () =>
      pending.resolve(refusal("machine", "the link is down")),
    );
    expect(view.getByRole("alert").textContent).toBe("The link is down.");
  });

  test("a list the machine does not answer says why, as a sentence", async () => {
    const calls: AccountCalls = {
      ...kept(STARTING, NO_SIGN_IN).calls,
      list: async () =>
        refusal("machine", "the link to devbox is down, so it got no answer"),
    };
    const view = await act(async () =>
      render(
        <TimersContext.Provider value={manualClock(NOW)}>
          <AccountsSection
            calls={calls}
            machine="devbox"
            on={null}
            where={{ kind: "away", name: "devbox" }}
            now={NOW}
            viewer={TEST_VIEWER}
          />
        </TimersContext.Provider>,
      ),
    );
    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toBe(
        "The link to devbox is down, so it got no answer.",
      ),
    );
  });
});

describe("a machine's accounts draw each program's mark", () => {
  test("each program's part is headed by its name with the mark of its kind, and a kind Tend has no mark for the plain glyph", async () => {
    const listed: readonly ProgramAccounts[] = [
      ...STARTING,
      {
        program: ProgramName.spelled("mine"),
        shown: "mine",
        adapter: "my-own-agent",
        takes: "none",
        underWay: [],
        signsIn: "none",
        accounts: [{ kind: "own", spent: null }],
      },
    ];
    await shown({
      ...kept(STARTING, NO_SIGN_IN).calls,
      list: async () => listed,
    });
    const heads = ["claude-code", "work-pi", "opencode", "mine"].map(
      (name) => program(name).firstElementChild!,
    );
    expect(heads.map(markBeside)).toEqual([
      markOf("claude-code"),
      markOf("pi"),
      markOf("opencode"),
      PLAIN,
    ]);
    expect(within(program("work-pi")).getByText("Pi")).toBeDefined();
  });
});

const PAGE = "https://sign-in.example.test/oauth/authorize?code=true&state=abc";
const DEVICE_PAGE = "https://sign-in.example.test/device";
const DEVICE = ProgramName.spelled("work-device");
const SIGNED_OUT: AccountSpent = {
  window: "signed_out",
  until: null,
  reason: null,
};

const SIGNING_IN: readonly ProgramAccounts[] = [
  {
    program: CLAUDE,
    shown: "Claude Code",
    adapter: "claude-code",
    takes: "home",
    signsIn: "here",
    underWay: [],
    accounts: [
      { kind: "own", spent: SIGNED_OUT },
      {
        kind: "home",
        name: "night",
        home: "/tend/homes/claude-code/night",
        state: "signedOut",
        spent: null,
      },
      {
        kind: "home",
        name: "day",
        home: "/tend/homes/claude-code/day",
        state: "signedIn",
        spent: null,
      },
      {
        kind: "home",
        name: "dusk",
        home: "/tend/homes/claude-code/dusk",
        state: "unknown",
        spent: null,
      },
    ],
  },
  {
    program: PI,
    shown: "Pi",
    adapter: "pi",
    takes: "tag",
    underWay: [],
    signsIn: "none",
    accounts: [
      { kind: "own", spent: SIGNED_OUT },
      { kind: "tag", name: "team", reset: null, spent: SIGNED_OUT },
    ],
  },
  {
    program: DEVICE,
    shown: "Device",
    adapter: "device-agent",
    takes: "home",
    underWay: [],
    signsIn: "here",
    accounts: [
      { kind: "own", spent: null },
      {
        kind: "home",
        name: "box",
        home: "/tend/homes/work-device/box",
        state: "signedOut",
        spent: null,
      },
    ],
  },
];

const rowOf = (program: string, name: string): HTMLElement =>
  document.querySelector(
    `[data-account-row="${program}/${name}"]`,
  ) as HTMLElement;

const signInPress = (program: string, name: string): HTMLElement | null => {
  const row = rowOf(program, name);
  return row === null
    ? null
    : within(row).queryByRole("button", { name: "Sign in" });
};

const pageCode =
  (started: SignInStarted["code"]): Signing["started"] =>
  () => ({
    key: "k-1",
    page: {
      kind: "anywhere",
      url: started.kind === "shown" ? DEVICE_PAGE : PAGE,
    },
    code: started,
  });

const signedInNow = (
  change: Change,
  program: ProgramName,
  name: string,
): SignInStatus => {
  change(program, (was) =>
    was.map((one) =>
      one.kind === "home" && one.name === name
        ? { ...one, state: "signedIn", spent: null }
        : one,
    ),
  );
  return { kind: "signedIn" };
};

const waited = async (clock: ManualClock): Promise<void> =>
  act(async () => clock.advance(2_000));

describe("an account signs in from its row", () => {
  test("a signed-out account, one that reads unknown and a signed-out own sign-in offer Sign in; one signed in, a key and a program with no sign-in offer none", async () => {
    await shown(kept(SIGNING_IN, NO_SIGN_IN).calls);
    const offered = [
      ["claude-code", "own"],
      ["claude-code", "night"],
      ["claude-code", "day"],
      ["claude-code", "dusk"],
      ["work-pi", "own"],
      ["work-pi", "team"],
      ["work-device", "own"],
      ["work-device", "box"],
    ].map(([program, name]) => signInPress(program!, name!) !== null);
    expect(offered).toEqual([
      true,
      true,
      false,
      true,
      false,
      false,
      false,
      true,
    ]);
    expect(
      signInPress("claude-code", "night")?.querySelector("svg"),
    ).not.toBeNull();
  });

  test("Open the sign-in page hands the page to the person's browser by the app's own way out, and the window itself follows no link", async () => {
    const fake = kept(SIGNING_IN, {
      started: pageCode({ kind: "asked" }),
      finish: (_code, change) => signedInNow(change, CLAUDE, "night"),
      status: () => ({ kind: "waiting" }),
    });
    await shown(fake.calls);
    await press(signInPress("claude-code", "night")!);
    const followed = fireEvent.click(
      within(rowOf("claude-code", "night")).getByRole("link", {
        name: "Open the sign-in page",
      }),
    );
    expect([handed, followed]).toEqual([[PAGE], false]);
  });

  test("Sign in gives the page to open and a field for the code it shows; Finish signing in sends it, and the row reads signed in without a reload", async () => {
    const fake = kept(SIGNING_IN, {
      started: pageCode({ kind: "asked" }),
      finish: (_code, change) => signedInNow(change, CLAUDE, "night"),
      status: () => ({ kind: "waiting" }),
    });
    await shown(fake.calls);
    await press(signInPress("claude-code", "night")!);
    const panel = within(rowOf("claude-code", "night"));
    const link = panel.getByRole("link", { name: "Open the sign-in page" });
    expect([
      link.getAttribute("href"),
      link.getAttribute("target"),
      link.querySelector("svg") !== null,
    ]).toEqual([PAGE, "_blank", true]);
    fireEvent.change(panel.getByLabelText("Code from the sign-in page"), {
      target: { value: "good-code" },
    });
    await press(panel.getByRole("button", { name: "Finish signing in" }));
    await waitFor(() =>
      expect(rowsOf("claude-code")[1]).toBe("night | Provider | signed in"),
    );
    expect([
      fake.sent,
      panel.queryByRole("link"),
      signInPress("claude-code", "night"),
    ]).toEqual([
      ["sign in claude-code night", "finish k-1 good-code"],
      null,
      null,
    ]);
  });

  test("a refused code is said in one sentence with the program's own lines under it, one to a line, and Start over, which begins a new sign-in", async () => {
    const fake = kept(SIGNING_IN, {
      started: pageCode({ kind: "asked" }),
      finish: () => ({
        kind: "failed",
        why: "That code was not accepted.",
        said: ["Trying ••• now", "OAuth error: Invalid code •••"],
      }),
      status: () => ({ kind: "waiting" }),
    });
    await shown(fake.calls);
    await press(signInPress("claude-code", "night")!);
    const panel = within(rowOf("claude-code", "night"));
    fireEvent.change(panel.getByLabelText("Code from the sign-in page"), {
      target: { value: "wrong-code" },
    });
    await press(panel.getByRole("button", { name: "Finish signing in" }));
    await waitFor(() =>
      expect(panel.getByRole("alert").textContent).toBe(
        "That code was not accepted.",
      ),
    );
    expect([
      panel.getByText("It printed:").tagName,
      panel.getByText("Trying ••• now").tagName,
      panel.getByText("OAuth error: Invalid code •••").tagName,
    ]).toEqual(["P", "P", "P"]);
    await press(panel.getByRole("button", { name: "Start over" }));
    expect([
      fake.sent,
      panel.queryByRole("alert"),
      panel.getByLabelText("Code from the sign-in page") !== null,
    ]).toEqual([
      [
        "sign in claude-code night",
        "finish k-1 wrong-code",
        "sign in claude-code night",
      ],
      null,
      true,
    ]);
  });

  test("a code still being checked says so, and Start over shows once the daemon offers it", async () => {
    let status: SignInStatus = { kind: "checking", startOver: false };
    const fake = kept(SIGNING_IN, {
      started: pageCode({ kind: "asked" }),
      finish: () => status,
      status: () => status,
    });
    const clock = manualClock(0);
    await shownOn(fake.calls, clock);
    await press(signInPress("claude-code", "night")!);
    const panel = within(rowOf("claude-code", "night"));
    fireEvent.change(panel.getByLabelText("Code from the sign-in page"), {
      target: { value: "slow-code" },
    });
    await press(panel.getByRole("button", { name: "Finish signing in" }));
    await waitFor(() =>
      expect(panel.getByRole("status").textContent).toBe("Checking the code…"),
    );
    const before = [
      panel.queryByLabelText("Code from the sign-in page"),
      panel.queryByRole("button", { name: "Start over" }),
    ];
    status = { kind: "checking", startOver: true };
    await waited(clock);
    await waitFor(() =>
      expect(panel.getByRole("button", { name: "Start over" })).toBeDefined(),
    );
    expect(before).toEqual([null, null]);
  });

  test("a device-code program shows the code to enter on its page and no field, and the row reads signed in once the program finishes", async () => {
    let finished = false;
    const fake = kept(SIGNING_IN, {
      started: pageCode({ kind: "shown", code: "ABCD-12345" }),
      finish: () => refusal("invalid", "Device finishes on its own."),
      status: (change) =>
        finished ? signedInNow(change, DEVICE, "box") : { kind: "waiting" },
    });
    const clock = manualClock(0);
    await shownOn(fake.calls, clock);
    await press(signInPress("work-device", "box")!);
    const panel = within(rowOf("work-device", "box"));
    const said = panel.getByText(/Enter the code/).textContent;
    expect([
      said,
      panel.queryByRole("textbox"),
      panel.queryByLabelText("Code from the sign-in page"),
      panel
        .getByRole("link", { name: "Open the sign-in page" })
        .getAttribute("href"),
    ]).toEqual([
      "Enter the code ABCD-12345 on that page; this row reads signed in once you have.",
      null,
      null,
      DEVICE_PAGE,
    ]);
    finished = true;
    await waited(clock);
    await waitFor(() =>
      expect(rowsOf("work-device")[0]).toBe("box | Provider | signed in"),
    );
    expect(panel.queryByRole("link")).toBeNull();
  });

  test("a program gone mid-way says so with Start over, and Cancel puts the sign-in away", async () => {
    let status: SignInStatus = { kind: "waiting" };
    const fake = kept(SIGNING_IN, {
      started: pageCode({ kind: "asked" }),
      finish: () => status,
      status: () => status,
    });
    const clock = manualClock(0);
    await shownOn(fake.calls, clock);
    await press(signInPress("claude-code", "own")!);
    const panel = within(rowOf("claude-code", "own"));
    status = {
      kind: "failed",
      why: "The sign-in stopped before it finished.",
      said: [],
    };
    await waited(clock);
    await waitFor(() =>
      expect(panel.getByRole("alert").textContent).toBe(
        "The sign-in stopped before it finished.",
      ),
    );
    expect(panel.getByRole("button", { name: "Start over" })).toBeDefined();
    await press(panel.getByRole("button", { name: "Cancel" }));
    expect([
      panel.queryByRole("alert"),
      panel.queryByRole("link"),
      fake.sent,
    ]).toEqual([null, null, ["sign in claude-code own"]]);
  });

  test("Cancel ends the sign-in under way at once and puts it away", async () => {
    const fake = kept(SIGNING_IN, {
      started: pageCode({ kind: "asked" }),
      finish: () => ({ kind: "waiting" }),
      status: () => ({ kind: "waiting" }),
    });
    await shown(fake.calls);
    await press(signInPress("claude-code", "night")!);
    const panel = within(rowOf("claude-code", "night"));
    await press(panel.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(fake.sent).toEqual(["sign in claude-code night", "cancel k-1"]),
    );
    expect([
      panel.queryByRole("link"),
      signInPress("claude-code", "night") !== null,
    ]).toEqual([null, true]);
  });

  test("a sign-in still under way when Settings opens again is shown on its row with Cancel, and no second Sign in", async () => {
    const underWay: ProgramAccounts["underWay"] = [
      {
        account: { kind: "home", name: "night" },
        started: {
          key: "k-7",
          page: { kind: "anywhere", url: PAGE },
          code: { kind: "asked" },
        },
        standing: { step: 0, status: { kind: "waiting" } },
      },
    ];
    const listed = SIGNING_IN.map((one) =>
      one.program === CLAUDE ? { ...one, underWay } : one,
    );
    const fake = kept(listed, {
      ...NO_SIGN_IN,
      status: () => ({ kind: "waiting" }),
    });
    await shown(fake.calls);
    const panel = within(rowOf("claude-code", "night"));
    expect([
      panel
        .getByRole("link", { name: "Open the sign-in page" })
        .getAttribute("href"),
      panel.getByLabelText("Code from the sign-in page") !== null,
      panel.getByRole("button", { name: "Cancel" }) !== null,
      signInPress("claude-code", "night"),
    ]).toEqual([PAGE, true, true, null]);
    await press(panel.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(fake.sent).toEqual(["cancel k-7"]));
  });

  test("an account on a machine one build behind offers no Sign in and says that machine must be updated first", async () => {
    const listed = SIGNING_IN.map((one) =>
      one.program === CLAUDE
        ? { ...one, signsIn: "afterUpdate" as const }
        : one,
    );
    await shown(kept(listed, NO_SIGN_IN).calls);
    expect([
      signInPress("claude-code", "night"),
      within(rowOf("claude-code", "night")).getByText(
        "devbox must be updated before you can sign in to this provider here.",
      ) !== null,
      within(rowOf("claude-code", "day")).queryByText(/must be updated/),
    ]).toEqual([null, true, null]);
  });

  test("a page the program offers only on its own machine is not linked from another: the row says the sign-in must be finished on that machine and shows what the program printed", async () => {
    const said = [
      "Listening on http://127.0.0.1:54545/callback",
      "Open http://localhost:54545/start in a browser on this machine.",
    ];
    const fake = kept(SIGNING_IN, {
      ...NO_SIGN_IN,
      started: () => ({
        key: "k-1",
        page: {
          kind: "onItsMachine",
          url: "http://127.0.0.1:54545/callback",
          said,
        },
        code: { kind: "asked" },
      }),
      status: () => ({ kind: "waiting" }),
    });
    await shown(fake.calls);
    await press(signInPress("claude-code", "night")!);
    const panel = within(rowOf("claude-code", "night"));
    expect([
      panel.queryByRole("link"),
      panel.getByText(
        "Claude Code offers its sign-in page only on devbox itself, so this sign-in must be finished on devbox. It printed:",
      ) !== null,
      said.map((line) => panel.getByText(line) !== null),
      panel.getByRole("button", { name: "Cancel" }) !== null,
    ]).toEqual([null, true, [true, true], true]);
  });

  test("on the machine the account lives on, a page only that machine can open is linked as any other", async () => {
    const fake = kept(SIGNING_IN, {
      ...NO_SIGN_IN,
      started: () => ({
        key: "k-1",
        page: {
          kind: "onItsMachine",
          url: "http://127.0.0.1:54545/callback",
          said: [],
        },
        code: { kind: "asked" },
      }),
      status: () => ({ kind: "waiting" }),
    });
    await act(async () =>
      render(
        <WordsContext.Provider value={WORDS}>
          <TimersContext.Provider value={manualClock(0)}>
            <AccountsSection
              calls={fake.calls}
              machine="devbox"
              on={null}
              where={{ kind: "here" }}
              now={NOW}
              viewer={TEST_VIEWER}
            />
          </TimersContext.Provider>
        </WordsContext.Provider>,
      ),
    );
    await waitFor(() =>
      expect(document.querySelector("[data-account-program]")).not.toBeNull(),
    );
    await openEvery();
    await press(signInPress("claude-code", "night")!);
    expect(
      within(rowOf("claude-code", "night"))
        .getByRole("link", { name: "Open the sign-in page" })
        .getAttribute("href"),
    ).toBe("http://127.0.0.1:54545/callback");
  });

  test("Sign in says it is starting from the press until the page is offered", async () => {
    const offered = Promise.withResolvers<SignInStarted>();
    const fake = kept(SIGNING_IN, NO_SIGN_IN);
    await shown({ ...fake.calls, signIn: () => offered.promise });
    await press(signInPress("claude-code", "night")!);
    const panel = within(rowOf("claude-code", "night"));
    const starting = [
      panel.getByRole("status").textContent,
      signInPress("claude-code", "night"),
    ];
    await act(async () =>
      offered.resolve({
        key: "k-1",
        page: { kind: "anywhere", url: PAGE },
        code: { kind: "asked" },
      }),
    );
    expect([
      starting,
      panel.getByRole("link", { name: "Open the sign-in page" }) !== null,
    ]).toEqual([["Starting the sign-in…", null], true]);
  });

  test("an answer that comes late never takes the row back: a poll answered before the code was taken leaves Checking the code", async () => {
    const polled = Promise.withResolvers<SignInStanding>();
    const fake = kept(SIGNING_IN, {
      ...NO_SIGN_IN,
      started: pageCode({ kind: "asked" }),
    });
    const clock = manualClock(0);
    await shownOn(
      {
        ...fake.calls,
        signInStatus: () => polled.promise,
        finishSignIn: async () => ({
          step: 1,
          status: { kind: "checking", startOver: false },
        }),
      },
      clock,
    );
    await press(signInPress("claude-code", "night")!);
    const panel = within(rowOf("claude-code", "night"));
    await waited(clock);
    fireEvent.change(panel.getByLabelText("Code from the sign-in page"), {
      target: { value: "good-code" },
    });
    await press(panel.getByRole("button", { name: "Finish signing in" }));
    await act(async () =>
      polled.resolve({ step: 0, status: { kind: "waiting" } }),
    );
    expect([
      panel.getByRole("status").textContent,
      panel.queryByLabelText("Code from the sign-in page"),
    ]).toEqual(["Checking the code…", null]);
  });

  test("a machine that does not answer is said in words and nothing opens", async () => {
    const fake = kept(SIGNING_IN, {
      ...NO_SIGN_IN,
      started: () =>
        refusal("machine", "the link to box is down, so it got no answer"),
    });
    await shown(fake.calls);
    await press(signInPress("claude-code", "night")!);
    const panel = within(rowOf("claude-code", "night"));
    await waitFor(() =>
      expect(panel.getByRole("alert").textContent).toBe(
        "the link to box is down, so it got no answer",
      ),
    );
    expect(panel.queryByRole("link")).toBeNull();
  });
});

test("a local API key is submitted once and only the label and endpoint return in Providers", async () => {
  const backing = kept(STARTING, NO_SIGN_IN);
  const inputs: string[] = [];
  const calls: AccountCalls = {
    ...backing.calls,
    providers: async () => ({
      keys: {
        kind: "asked",
        name: "Anthropic API",
        address: "https://api.anthropic.com",
      },
      providers: [],
      named: [],
    }),
    addKey: async (...given) => {
      inputs.push(given.map(String).join("|"));
      return done("added");
    },
  };
  const view = render(
    <WordsContext.Provider value={WORDS}>
      <TimersContext.Provider value={manualClock(0)}>
        <AccountsSection
          calls={calls}
          machine="local"
          on={null}
          where={{ kind: "here" }}
          now={NOW}
          viewer={TEST_VIEWER}
        />
      </TimersContext.Provider>
    </WordsContext.Provider>,
  );
  await waitFor(() => expect(program("claude-code")).not.toBeNull());
  await chosen(
    program("claude-code").querySelector("[data-program-row]") as HTMLElement,
    "Claude Code",
    "Add API key",
  );
  const change = (label: string, value: string) =>
    fireEvent.change(view.getByLabelText(label), { target: { value } });
  change("Name", "EU West");
  change("Address", "https://eu.example.com");
  change("API key value", "example-private");
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Keep" }));
  });
  expect(inputs).toEqual([
    "claude-code|EU West|example-private|https://eu.example.com|null",
  ]);
  expect(view.queryByLabelText("API key value")).toBeNull();
  expect(view.container.textContent).not.toContain("example-private");
});

test("each provider Pi is signed in to says how and how many models, one at its limit can be tried again, and a saved name is a key", async () => {
  const [, pi] = STARTING;
  const spent: QuotaSnapshot = {
    window: "quota",
    until: null,
    reason: "usage limit reached",
    occurrence: 3,
  };
  const retried: unknown[] = [];
  const view = await shown({
    ...kept(STARTING, NO_SIGN_IN).calls,
    list: async () => [
      {
        ...pi!,
        accounts: [{ kind: "tag", name: "base", reset: null, spent: null }],
      },
    ],
    providers: async () => ({
      keys: null,
      named: [],
      providers: [
        { id: "openai-codex", how: "signIn", models: 9, spent },
        { id: "litellm", how: "key", models: 1, spent: null },
      ],
    }),
    retry: async (...asked) => {
      retried.push(asked);
      return done("retrying");
    },
  });
  expect(
    [...document.querySelectorAll("[data-account-row] [data-row-sub]")].map(
      (sub) => sub.textContent,
    ),
  ).toEqual([
    "Signed in · 9 models · quota limit · no reset time given",
    "API key · 1 model",
    "Key",
  ]);
  await press(view.getByRole("button", { name: "Try again now" }));
  expect(retried).toEqual([
    [pi!.program, { kind: "tag", name: "signin.openai-codex" }, spent],
  ]);
});

test("a key for Pi names its provider and asks for no address, and is listed with the provider it is for", async () => {
  const [, pi] = STARTING;
  const inputs: unknown[][] = [];
  const keyed = { program: pi!.program, tag: "api.k1", label: "LiteLLM 2" };
  const calls: AccountCalls = {
    ...kept(STARTING, NO_SIGN_IN).calls,
    list: async () => [
      {
        ...pi!,
        takes: "none",
        ...(inputs.length === 0
          ? {}
          : { keys: [{ ...keyed, endpoint: "https://proxy.example.com/v1" }] }),
        accounts:
          inputs.length === 0
            ? []
            : [{ kind: "tag", name: "api.k1", reset: null, spent: null }],
      },
    ],
    providers: async () => ({
      keys: { kind: "known" },
      named:
        inputs.length === 0
          ? []
          : [{ tag: "api.k1", provider: "litellm", spent: null }],
      providers: [
        { id: "openai-codex", how: "signIn", models: 9, spent: null },
        { id: "litellm", how: "key", models: 40, spent: null },
      ],
    }),
    addKey: async (...given) => {
      inputs.push(given);
      return done("added");
    },
  };
  const shownAt = (where: "here" | "away") =>
    render(
      <WordsContext.Provider value={WORDS}>
        <TimersContext.Provider value={manualClock(0)}>
          <AccountsSection
            calls={calls}
            machine="local"
            on={null}
            where={
              where === "here"
                ? { kind: "here" }
                : { kind: "away", name: "box" }
            }
            now={NOW}
            viewer={TEST_VIEWER}
          />
        </TimersContext.Provider>
      </WordsContext.Provider>,
    );
  const head = () =>
    program("work-pi").querySelector("[data-program-row]") as HTMLElement;
  const away = shownAt("away");
  await waitFor(() => expect(program("work-pi")).not.toBeNull());
  const menu = await menuOf(head(), "Pi");
  expect(menu.textContent).toBe("Add an API key on box itself.");
  away.unmount();
  const view = shownAt("here");
  await waitFor(() => expect(program("work-pi")).not.toBeNull());
  await chosen(head(), "Pi", "Add API key");
  expect(view.queryByLabelText("Address")).toBeNull();
  await chooseOption(
    view.getByRole("combobox", { name: "Provider" }),
    "LiteLLM",
  );
  fireEvent.change(view.getByLabelText("API key value"), {
    target: { value: "example-private" },
  });
  await press(view.getByRole("button", { name: "Keep" }));
  expect(inputs).toEqual([
    ["work-pi", "LiteLLM 2", "example-private", "", "litellm"],
  ]);
  expect(
    document.querySelector('[data-account-row="work-pi/api.k1"]')?.textContent,
  ).toContain("LiteLLM 2Key · LiteLLM · proxy.example.com");
});
