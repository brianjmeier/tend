import { providersOn } from "../test-support/model-providers";
import { describe, expect, test } from "bun:test";
import {
  ProgramName,
  TendyId,
  type ProgramAccounts,
} from "../../../../packages/protocol/src/index";
import { ADAPTERS } from "../../../../packages/programs/src/adapters";
import type { ProgramEntry } from "../../../../packages/programs/src/entries";
import {
  CredentialName,
  WindowName,
} from "../../../../packages/programs/src/index";
import {
  FAKE_START,
  fakeWorld,
  type PipedProgram,
} from "../../../../packages/world/src/fake";
import { localMachine } from "../../../../packages/world/src/index";
import { createDaemonRuntime } from "../scope/daemon-runtime";
import { openWriter } from "../state/index";
import { accounts, type AccountsOptions } from "./accounts";
import { ANYTHING, models } from "./index";

const CLAUDE = ProgramName.spelled("claude-code");
const PI = ProgramName.spelled("pi");
const OPENCODE = ProgramName.spelled("opencode");
const HOMES = "/tend/homes";

const ENTRIES: readonly ProgramEntry[] = [
  {
    kind: "claude-code",
    name: CLAUDE,
    machine: localMachine(),
    executable: "/bin/claude",
    on: true,
  },
  {
    kind: "pi",
    name: PI,
    machine: localMachine(),
    executable: "/bin/pi",
    on: true,
  },
  {
    kind: "opencode",
    name: OPENCODE,
    machine: localMachine(),
    executable: "/bin/opencode",
    on: false,
  },
];

const savedByName = (
  choices: Pick<ReturnType<typeof models>, "addAccount">,
  name: string,
) =>
  choices.addAccount(PI, { kind: "tag", name: CredentialName.spelled(name) });

const bench = async (
  entries: readonly ProgramEntry[],
  adapters = ADAPTERS,
  signedIn: ReturnType<AccountsOptions["signIns"]> = [],
) => {
  const fake = fakeWorld(FAKE_START);
  fake.env.set("HOME", "/Users/person");
  const opened = await openWriter(fake.world, "/state", "the accounts test");
  if (opened.kind !== "opened") throw new Error(opened.kind);
  const choices = models({
    providers: providersOn([]),
    world: fake.world,
    writer: opened.writer,
    gardenOf: () => TendyId.spelled("t-home"),
    usable: () => ({ kind: "here" }),
    toolsRefusal: () => null,
    fenceOf: () => ANYTHING,
    bans: () => [],
    credentials: () => [],
    listings: () => [],

    words: {
      here: () => "birchwood",
      role: (role) => `the role ${role}`,
      program: (_garden, program) => program,
    },
  });
  let keys = 0;
  const kept = accounts({
    world: fake.world,
    homes: HOMES,
    programs: () => entries,
    adapters,
    models: choices,
    scope: createDaemonRuntime().scope("programs"),
    report: () => {},
    key: () => `k-${(keys += 1)}`,
    signIns: () => signedIn,
  });
  return { fake, models: choices, accounts: kept, writer: opened.writer };
};

const rowsOf = (listed: readonly ProgramAccounts[], program: ProgramName) =>
  listed.find((one) => one.program === program)?.accounts ?? [];

const write = (
  fake: ReturnType<typeof fakeWorld>,
  path: string,
  text: string,
) => fake.files.writeAtomic(path, new TextEncoder().encode(text));

describe("a machine's accounts", () => {
  test("are listed per program the machine lists, each saying which kind it takes, with the machine's own sign-in first and on every program", async () => {
    const { accounts: kept } = await bench(ENTRIES);
    expect(await kept.list()).toEqual([
      {
        program: CLAUDE,
        shown: "Claude Code",
        adapter: "claude-code",
        takes: "home",
        underWay: [],
        signsIn: "here",
        accounts: [{ kind: "own", spent: null }],
      },
      {
        program: PI,
        shown: "Pi",
        adapter: "pi",
        takes: "none",
        underWay: [],
        signsIn: "none",
        accounts: [{ kind: "own", spent: null }],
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
    ]);
  });

  test("an added home is made under the program's own folder and linked to what its primary home shares; its state is read from its sign-in file", async () => {
    const { fake, accounts: kept } = await bench(ENTRIES);
    await write(fake, "/Users/person/.claude/settings.json", "{}");
    expect(await kept.add(CLAUDE, "work")).toEqual({
      kind: "done",
      done: { added: "work", program: "claude-code" } as never,
    });
    expect(
      await fake.files.kind("/tend/homes/claude-code/work/settings.json"),
    ).toEqual({ kind: "symlink", to: "/Users/person/.claude/settings.json" });
    const before = rowsOf(await kept.list(), CLAUDE);
    await write(fake, "/tend/homes/claude-code/work/.credentials.json", "{}");
    const after = rowsOf(await kept.list(), CLAUDE);
    expect([before, after]).toEqual([
      [
        { kind: "own", spent: null },
        {
          kind: "home",
          name: "work",
          home: "/tend/homes/claude-code/work",
          state: "signedOut",
          spent: null,
        },
      ],
      [
        { kind: "own", spent: null },
        {
          kind: "home",
          name: "work",
          home: "/tend/homes/claude-code/work",
          state: "signedIn",
          spent: null,
        },
      ],
    ]);
  });

  test("a Claude Code home whose sign-in is kept elsewhere, as its own settings name an account, is unknown, never guessed signed in", async () => {
    const { fake, accounts: kept } = await bench(ENTRIES);
    await kept.add(CLAUDE, "work");
    await write(
      fake,
      "/tend/homes/claude-code/work/.claude.json",
      JSON.stringify({ oauthAccount: { emailAddress: "someone@example.com" } }),
    );
    expect(rowsOf(await kept.list(), CLAUDE)[1]).toEqual({
      kind: "home",
      name: "work",
      home: "/tend/homes/claude-code/work",
      state: "unknown",
      spent: null,
    });
  });

  test("a key saved by name for Pi has no folder, and its daily reset is set, read back and cleared", async () => {
    const { fake, accounts: kept, models: choices } = await bench(ENTRIES);
    await savedByName(choices, "team");
    expect(await fake.files.kind("/tend/homes/pi/team")).toEqual({
      kind: "missing",
    });
    expect(
      await kept.schedule(PI, "team", { at: "09:00", zone: "Europe/Berlin" }),
    ).toEqual({
      kind: "done",
      done: { scheduled: "team", program: "pi" } as never,
    });
    const set = rowsOf(await kept.list(), PI)[1];
    await kept.schedule(PI, "team", null);
    const cleared = rowsOf(await kept.list(), PI)[1];
    expect([set, cleared]).toEqual([
      {
        kind: "tag",
        name: "team",
        reset: { at: "09:00", zone: "Europe/Berlin" },
        spent: null,
      },
      { kind: "tag", name: "team", reset: null, spent: null },
    ]);
  });

  test("a daily reset with a time that is not HH:MM or a zone that is not one is refused in words", async () => {
    const { accounts: kept, models: choices } = await bench(ENTRIES);
    await savedByName(choices, "team");
    const refusals = [
      await kept.schedule(PI, "team", { at: "9am", zone: "UTC" }),
      await kept.schedule(PI, "team", { at: "09:00", zone: "Mars/Olympus" }),
    ];
    expect(
      refusals.map((one) => one.kind === "refused" && one.refusal.why),
    ).toEqual([
      'The reset time "9am" must be HH:MM, 00:00 to 23:59.',
      '"Mars/Olympus" is not a time zone.',
    ]);
  });

  test("a name that is not letters, digits, hyphens or underscores, the name own, or one the program already has, is refused in words and nothing is made", async () => {
    const { fake, accounts: kept } = await bench(ENTRIES);
    await kept.add(CLAUDE, "work");
    const names = ["a/b", "..", ".hidden", "two words", "own", "work"];
    const refused = await Promise.all(
      names.map(async (name) => {
        const answer = await kept.add(CLAUDE, name);
        return answer.kind === "refused" ? answer.refusal.why : answer.kind;
      }),
    );
    expect(refused).toEqual([
      'The account name "a/b" must be letters, digits, hyphens or underscores.',
      'The account name ".." must be letters, digits, hyphens or underscores.',
      'The account name ".hidden" must be letters, digits, hyphens or underscores.',
      'The account name "two words" must be letters, digits, hyphens or underscores.',
      '"own" is the machine\'s own sign-in; it is always there and cannot be added.',
      "claude-code already has an account named work.",
    ]);
    expect(await fake.files.list("/tend/homes/claude-code")).toEqual([
      "/tend/homes/claude-code/work",
    ]);
  });

  test("a program that takes no accounts, or one this machine does not list, is refused in words", async () => {
    const { accounts: kept } = await bench(ENTRIES);
    const refusals = [
      await kept.add(OPENCODE, "work"),
      await kept.add(ProgramName.spelled("nowhere"), "work"),
    ];
    expect(
      refusals.map((one) => one.kind === "refused" && one.refusal.why),
    ).toEqual([
      "opencode takes no accounts: it runs on its own sign-in.",
      "This machine lists no program named nowhere.",
    ]);
  });

  test("removing an account takes its home folder and its marks with it, and leaves the primary home alone", async () => {
    const { fake, models: choices, accounts: kept } = await bench(ENTRIES);
    await write(fake, "/Users/person/.claude/settings.json", "{}");
    await kept.add(CLAUDE, "work");
    await choices.mark(
      {
        program: CLAUDE,
        credential: { kind: "home", name: CredentialName.spelled("work") },
      },
      { kind: "signed-out" },
    );
    expect(await kept.remove(CLAUDE, "work")).toEqual({
      kind: "done",
      done: { removed: "work", program: "claude-code" } as never,
    });
    expect([
      await fake.files.kind("/tend/homes/claude-code/work"),
      await fake.files.kind("/Users/person/.claude/settings.json"),
      rowsOf(await kept.list(), CLAUDE),
    ]).toEqual([
      { kind: "missing" },
      { kind: "file" },
      [{ kind: "own", spent: null }],
    ]);
    expect((await kept.remove(CLAUDE, "work")).kind).toBe("refused");
  });

  test("a spent account says the limit it is under, when it frees and the reason, and a signed-out one says so; the machine's own sign-in too", async () => {
    const { models: choices, accounts: kept } = await bench(ENTRIES);
    await savedByName(choices, "team");
    await choices.mark(
      {
        program: PI,
        credential: { kind: "tag", name: CredentialName.spelled("team") },
      },
      {
        kind: "spent",
        window: WindowName.spelled("budget"),
        resets: "2026-01-05T11:00:00.000Z",
        reason: "budget exceeded",
      },
    );
    await choices.mark(
      { program: PI, credential: { kind: "own" } },
      { kind: "signed-out" },
    );
    expect(rowsOf(await kept.list(), PI)).toEqual([
      {
        kind: "own",
        spent: { window: "signed_out", until: null, reason: null },
      },
      {
        kind: "tag",
        name: "team",
        reset: null,
        spent: {
          window: "budget",
          until: "2026-01-05T11:00:00.000Z",
          reason: "budget exceeded",
        },
      },
    ]);
  });

  test("retrying the displayed quota frees just that account without a turn, and a new refusal holds again", async () => {
    const near = await bench(ENTRIES);
    const far = await bench(ENTRIES);
    const home = { kind: "home", name: CredentialName.spelled("day") } as const;
    const account = { program: CLAUDE, credential: home };
    const own = { program: CLAUDE, credential: { kind: "own" } } as const;
    const report = {
      kind: "spent",
      window: WindowName.spelled("seven_day"),
      resets: "2026-01-07T16:00:00.000Z",
      reason: "You've hit your weekly limit",
    } as const;
    for (const machine of [near, far]) {
      await machine.accounts.add(CLAUDE, home.name);
      await machine.models.mark(account, report);
    }
    await far.models.mark(own, report);
    const listed = async () =>
      rowsOf(await far.accounts.list(), CLAUDE)[1]!.spent;
    const held = far.accounts
      .retryable()
      .find(
        (one) => one.account.kind === "home" && one.account.name === home.name,
      )!.spent;
    expect((await far.accounts.retry(CLAUDE, home, held)).kind).toBe("done");
    expect(await listed()).toBeNull();
    expect(far.models.marksOf(account)).toEqual([]);
    expect(near.models.freeAt(account)?.at).toBe(report.resets);
    expect(far.models.freeAt(own)?.at).toBe(report.resets);
    const later = "2026-01-08T16:00:00.000Z";
    await far.models.mark(account, { ...report, resets: later });
    expect((await far.accounts.retry(CLAUDE, home, held)).kind).toBe("refused");
    expect(far.models.freeAt(account)?.at).toBe(later);
  });

  test.each([null, "2026-01-07T16:00:00.000Z"])(
    "a second client cannot release an identical new refusal with reset %s",
    async (resets) => {
      const { models: choices, accounts: kept } = await bench(ENTRIES);
      const account = { program: CLAUDE, credential: { kind: "own" } } as const;
      const report = {
        kind: "spent",
        window: WindowName.spelled("seven_day"),
        reason: null,
        resets,
      } as const;
      await choices.mark(account, report);
      const listed = async () => rowsOf(await kept.list(), CLAUDE)[0]!.spent!;
      const first = kept.retryable()[0]!.spent;
      const second = kept.retryable()[0]!.spent;
      expect((await kept.retry(CLAUDE, account.credential, first)).kind).toBe(
        "done",
      );
      await choices.mark(account, report);
      expect((await kept.retry(CLAUDE, account.credential, second)).kind).toBe(
        "refused",
      );
      expect(await listed()).toMatchObject({
        window: report.window,
        until: resets,
      });
    },
  );

  test("a spend limit reported alongside a quota window ends only when the person tries the account again", async () => {
    const { accounts: kept, models: choices } = await bench(ENTRIES);
    const account = { program: CLAUDE, credential: { kind: "own" } } as const;
    const window = WindowName.spelled("five_hour");
    const resets = "2026-01-07T16:00:00.000Z";
    const reason = "You've hit your individual spend limit";
    await choices.mark(account, { kind: "spent", window, resets, reason });
    await choices
      .turnLimits()
      .allowed(account, { kind: "limit-allowed", window, resets });
    await choices.turnLimits().answered(account);
    expect(choices.freeAt(account)?.at).toBe(resets);
    const held = choices.spent(account)!;
    expect((await kept.retry(CLAUDE, account.credential, held)).kind).toBe(
      "done",
    );
    expect(choices.spent(account)).toBeNull();
  });

  test("usage reports cannot dismiss a budget, spend or sign-in hold, and trying again cannot dismiss a sign-in one", async () => {
    const { accounts: kept, models: choices } = await bench(ENTRIES);
    const account = { program: CLAUDE, credential: { kind: "own" } } as const;
    const window = WindowName.spelled("budget");
    const resets = "2026-01-07T16:00:00.000Z";
    await choices.mark(account, {
      kind: "spent",
      window,
      resets,
      reason: null,
    });
    await choices
      .turnLimits()
      .allowed(account, { kind: "limit-allowed", window, resets });
    await choices.mark(account, { kind: "spend-limit" });
    await choices.mark(account, { kind: "signed-out" });
    expect(
      (
        await kept.retry(CLAUDE, account.credential, {
          window: "signed_out",
          until: null,
          reason: null,
          occurrence: 1,
        })
      ).kind,
    ).toBe("refused");
    await choices.turnLimits().answered(account);
    expect(
      choices
        .marksOf(account)
        .map((mark) => String(mark.window))
        .sort(),
    ).toEqual(["budget", "signed_out", "spend_limit"]);
  });

  test.each([
    ["budget", null],
    ["seven_day", "Budget has been exceeded"],
    ["usage", "You've hit your individual spend limit"],
    ["seven_day_opus", null],
  ] as const)(
    "a successful answer does not disprove a guessed %s hold (%s)",
    async (name, reason) => {
      const { accounts: kept, models: choices } = await bench(ENTRIES);
      const account = { program: CLAUDE, credential: { kind: "own" } } as const;
      const window = WindowName.spelled(name);
      await choices.mark(account, {
        kind: "spent",
        window,
        reason,
        resets: null,
      });
      await choices.turnLimits().answered(account);
      expect(rowsOf(await kept.list(), CLAUDE)[0]?.spent).toEqual({
        window,
        reason,
        until: null,
      });
    },
  );

  test("an older refusal written alongside a later reset cannot shorten the quota", async () => {
    const { models: choices } = await bench(ENTRIES);
    const account = { program: CLAUDE, credential: { kind: "own" } } as const;
    const window = WindowName.spelled("seven_day");
    const resets = "2026-01-07T16:00:00.000Z";
    await Promise.all(
      [resets, "2026-01-06T16:00:00.000Z"].map((at) =>
        choices.mark(account, {
          kind: "spent",
          window,
          resets: at,
          reason: null,
        }),
      ),
    );
    expect(choices.freeAt(account)?.at).toBe(resets);
  });

  test("an undated throttle cannot shorten a confirmed rate limit", async () => {
    const { models: choices } = await bench(ENTRIES);
    const account = { program: CLAUDE, credential: { kind: "own" } } as const;
    const resets = "2026-01-07T16:00:00.000Z";
    await choices.mark(account, { kind: "rate-limited", resets });
    await choices.mark(account, { kind: "rate-limited", resets: null });
    expect(choices.freeAt(account)?.at).toBe(resets);
  });

  test("an undated allowance cannot release a confirmed quota", async () => {
    const { models: choices } = await bench(ENTRIES);
    const account = { program: CLAUDE, credential: { kind: "own" } } as const;
    const window = WindowName.spelled("seven_day");
    const resets = "2026-01-07T16:00:00.000Z";
    await choices.mark(account, {
      kind: "spent",
      window,
      resets,
      reason: null,
    });
    await choices.turnLimits().allowed(account, {
      kind: "limit-allowed",
      window,
      resets: null,
    });
    expect(choices.freeAt(account)?.at).toBe(resets);
  });

  test("an older weekly report cannot shorten a current hold, and only its machine's matching account can clear it", async () => {
    const near = await bench(ENTRIES);
    const far = await bench(ENTRIES);
    const name = CredentialName.spelled("day");
    const account = {
      program: CLAUDE,
      credential: { kind: "home", name },
    } as const;
    const resets = "2026-01-07T16:00:00.000Z";
    const report = {
      kind: "spent",
      window: WindowName.spelled("seven_day"),
      resets,
      reason: "You've hit your weekly limit",
    } as const;
    for (const machine of [near, far]) {
      await machine.accounts.add(CLAUDE, name);
      await machine.models.mark(account, report);
    }
    const listed = async (machine: typeof near) =>
      rowsOf(await machine.accounts.list(), CLAUDE).map(
        (row) => row.spent?.until ?? null,
      );
    await near.models.turnLimits().answered(account);
    await far.models
      .turnLimits()
      .answered({ program: CLAUDE, credential: { kind: "own" } });
    await far.models.signedIn(account);
    for (const older of [
      "2026-01-04T16:00:00.000Z",
      "2026-01-05T16:00:00.000Z",
    ]) {
      await far.models.mark(account, { ...report, resets: older });
      expect(far.models.freeAt(account)?.at).toBe(resets);
    }
    expect([await listed(near), await listed(far)]).toEqual([
      [null, null],
      [null, resets],
    ]);
    far.fake.clock.advance(Date.parse(resets) - far.fake.clock.now());
    expect(await listed(far)).toEqual([null, null]);
  });

  test("a successful answer clears a weekly window but not one scoped to a model", async () => {
    const { accounts: kept, models: choices } = await bench(ENTRIES);
    const account = { program: CLAUDE, credential: { kind: "own" } } as const;
    for (const window of ["weekly", "seven_day_opus"])
      await choices.mark(account, {
        kind: "spent",
        window: WindowName.spelled(window),
        resets: "2026-01-07T16:00:00.000Z",
        reason: null,
      });
    await choices.turnLimits().answered(account);
    expect(rowsOf(await kept.list(), CLAUDE)[0]?.spent?.window).toBe(
      "seven_day_opus",
    );
  });

  test("an account spent with no reset named or declared lists as spent with no reset time given, its guess kept off the list", async () => {
    const { models: choices, accounts: kept } = await bench(ENTRIES);
    await savedByName(choices, "team");
    await choices.mark(
      {
        program: PI,
        credential: { kind: "tag", name: CredentialName.spelled("team") },
      },
      {
        kind: "spent",
        window: WindowName.spelled("seven_day"),
        resets: null,
        reason: null,
      },
    );
    expect(rowsOf(await kept.list(), PI)[1]).toEqual({
      kind: "tag",
      name: "team",
      reset: null,
      spent: { window: "seven_day", until: null, reason: null },
    });
  });
});

const MERGED = 'exec "$0" "$@" 2>&1';
const PAGE = "https://sign-in.example.test/oauth/authorize?code=true&state=abc";
const DEVICE_PAGE = "https://sign-in.example.test/device";

const printed = (program: PipedProgram, text: string): Promise<void> =>
  program.says.write(new TextEncoder().encode(text));

const firstSent = async (program: PipedProgram): Promise<string> => {
  const read = await program.sent.getReader().read();
  return read.done ? "" : new TextDecoder().decode(read.value);
};

const turned = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

const installed = async (
  fake: ReturnType<typeof fakeWorld>,
  path: string,
): Promise<void> => {
  await fake.files.writeProgram(path, new TextEncoder().encode("#!/bin/sh\n"));
};

describe("an account's sign-in", () => {
  test("a finished sign-in runs in the account's own home and clears its signed-out mark, so the row reads signed in and waits on nothing", async () => {
    const { fake, models: choices, accounts: kept } = await bench(ENTRIES);
    await installed(fake, "/bin/claude");
    await kept.add(CLAUDE, "work");
    await choices.mark(
      {
        program: CLAUDE,
        credential: { kind: "home", name: CredentialName.spelled("work") },
      },
      { kind: "signed-out" },
    );
    fake.processes.scriptArgs(
      "/bin/sh",
      ["-c", MERGED, "/bin/claude", "auth", "login"],
      { kind: "runs" },
    );
    const begun = kept.signIn(CLAUDE, { kind: "home", name: "work" });
    const program = await fake.processes.piped();
    await printed(
      program,
      `Browser did not open? Use the url below to sign in:\n${PAGE}\n\nPaste code here if prompted > `,
    );
    const started = await begun;
    const finishing = kept.finishSignIn("k-1", "good-code");
    const sent = await firstSent(program);
    await write(fake, "/tend/homes/claude-code/work/.credentials.json", "{}");
    fake.processes.end(program.group, { kind: "code", code: 0 });
    const finished = await finishing;
    const env = fake.processes.ran().at(-1)?.env ?? [];
    expect([started, sent, finished]).toEqual([
      {
        kind: "answered",
        value: {
          key: "k-1",
          page: { kind: "anywhere", url: PAGE },
          code: { kind: "asked" },
        },
      },
      "good-code\n",
      { kind: "answered", value: { step: 2, status: { kind: "signedIn" } } },
    ]);
    expect(env.filter(([name]) => name === "CLAUDE_CONFIG_DIR")).toEqual([
      ["CLAUDE_CONFIG_DIR", "/tend/homes/claude-code/work"],
    ]);
    expect(rowsOf(await kept.list(), CLAUDE)[1]).toEqual({
      kind: "home",
      name: "work",
      home: "/tend/homes/claude-code/work",
      state: "signedIn",
      spent: null,
    });
  });

  test("a device-code sign-in shows its code for the page and finishes on its own: a code handed to it is refused, and its status reads signed in once it ends well", async () => {
    const claude = ADAPTERS["claude-code"];
    const takes =
      claude.auth.takes.kind === "home"
        ? {
            kind: "home" as const,
            home: {
              ...claude.auth.takes.home,
              signIn: {
                login: ["login", "--device-auth"],
                device: true,
                logsOff: [],
              },
            },
          }
        : claude.auth.takes;
    const { fake, accounts: kept } = await bench(ENTRIES, {
      ...ADAPTERS,
      "claude-code": { ...claude, auth: { ...claude.auth, takes } },
    });
    await installed(fake, "/bin/claude");
    await kept.add(CLAUDE, "work");
    fake.processes.scriptArgs(
      "/bin/sh",
      ["-c", MERGED, "/bin/claude", "login", "--device-auth"],
      { kind: "runs" },
    );
    const begun = kept.signIn(CLAUDE, { kind: "home", name: "work" });
    const program = await fake.processes.piped();
    await printed(
      program,
      `Follow these steps to sign in:\n\n1. Open this link in your browser\n   ${DEVICE_PAGE}\n\n2. Enter this one-time code (expires in 15 minutes)\n   ABCD-12345\n`,
    );
    const started = await begun;
    const handed = await kept.finishSignIn("k-1", "ABCD-12345");
    const waiting = kept.signInStatus("k-1");
    fake.processes.end(program.group, { kind: "code", code: 0 });
    await turned();
    expect(started).toEqual({
      kind: "answered",
      value: {
        key: "k-1",
        page: { kind: "anywhere", url: DEVICE_PAGE },
        code: { kind: "shown", code: "ABCD-12345" },
      },
    });
    expect([handed, waiting, kept.signInStatus("k-1")]).toEqual([
      {
        kind: "refused",
        why: "Claude Code finishes this sign-in on its own once the code is entered on its page.",
      },
      { kind: "answered", value: { step: 0, status: { kind: "waiting" } } },
      { kind: "answered", value: { step: 1, status: { kind: "signedIn" } } },
    ]);
  });

  test("a program that takes keys, one that takes no accounts, one this machine does not list, and one not installed where its entry says offer no sign-in, in words", async () => {
    const { accounts: kept } = await bench(ENTRIES);
    const listed = (await kept.list()).map((one) => [one.program, one.signsIn]);
    const refusals = await Promise.all(
      [PI, OPENCODE, ProgramName.spelled("nowhere"), CLAUDE].map((program) =>
        kept.signIn(program, { kind: "own" }),
      ),
    );
    expect(listed).toEqual([
      [CLAUDE, "here"],
      [PI, "none"],
      [OPENCODE, "none"],
    ]);
    expect(refusals).toEqual([
      {
        kind: "refused",
        why: "Pi has no sign-in that Tend can start from here.",
      },
      {
        kind: "refused",
        why: "OpenCode has no sign-in that Tend can start from here.",
      },
      { kind: "refused", why: "This machine lists no program named nowhere." },
      {
        kind: "refused",
        why: "Claude Code is not installed where this machine's list of programs says.",
      },
    ]);
  });
});

import { fakeSecretStore } from "../settings/fake";
import { providerKeys } from "./provider-keys";

test("a direct API key stays in machine secrets, and a lock cannot silently follow a replacement endpoint", async () => {
  const b = await bench(ENTRIES);
  let n = 0;
  const store = fakeSecretStore();
  const keys = providerKeys(
    b.fake.world,
    ADAPTERS,
    store,
    b.models,
    () => ENTRIES,
    () => String(++n).padStart(32, "0"),
  );
  const input = {
    provider: null,
    program: CLAUDE,
    name: "Regional",
    endpoint: "https://eu.example.com",
    key: "private-value",
  };
  expect(
    (await keys.add({ ...input, endpoint: "http://eu.example.com" })).kind,
  ).toBe("refused");
  expect(
    (await keys.add({ ...input, endpoint: "https://key@example.com" })).kind,
  ).toBe("refused");
  expect((await keys.add({ ...input, program: PI })).kind).toBe("refused");
  const added = await keys.add(input);
  expect(added.kind).toBe("done");
  const tag = b.models.accounts()[0]!.account.credential;
  if (tag.kind !== "tag") throw new Error("expected provider");
  expect(
    JSON.stringify([added, b.models.accounts(), await b.accounts.list()]),
  ).not.toContain(input.key);
  expect(await keys.read(ENTRIES[0]!, tag.name)).toEqual({
    provider: null,
    endpoint: input.endpoint,
    key: input.key,
  });
  expect(
    await keys.read({ ...ENTRIES[0]!, executable: "/other" }, tag.name),
  ).toBe("unusable");
  expect(await keys.read(ENTRIES[1]!, tag.name)).toBeNull();
  expect((await keys.add(input)).kind).toBe("refused");
  expect((await keys.remove(CLAUDE, tag.name)).kind).toBe("done");
  expect(
    (await keys.add({ ...input, endpoint: "https://us.example.com" })).kind,
  ).toBe("done");
  expect(await keys.read(ENTRIES[0]!, tag.name)).toBeNull();
  expect(b.models.accounts()[0]!.account.credential).not.toEqual(tag);
  await b.writer.close();
});

test("each provider Pi is signed in to is listed with what it has used up, and can be tried again on its own", async () => {
  const kept = await bench(ENTRIES, ADAPTERS, [
    { id: "openai-codex", how: "signIn", models: 9 },
    { id: "litellm", how: "key", models: 40 },
  ]);
  const account = {
    program: PI,
    credential: {
      kind: "tag" as const,
      name: CredentialName.spelled("signin.openai-codex"),
    },
  };
  await kept.models.mark(account, {
    kind: "spent",
    window: WindowName.spelled("quota"),
    resets: null,
    reason: "usage limit reached",
  });
  const [codex, litellm] = kept.accounts.providers(PI).providers;
  expect([codex?.id, codex?.spent?.window, litellm?.spent]).toEqual([
    "openai-codex",
    "quota",
    null,
  ]);
  expect(
    (await kept.accounts.retry(PI, account.credential, codex!.spent!)).kind,
  ).toBe("done");
  expect(kept.accounts.providers(PI).providers[0]?.spent).toBeNull();
});

const PROXY = "https://proxy.example.com/v1";

const piReaching = async (baseUrl: string) => {
  const b = await bench(ENTRIES);
  await write(
    b.fake,
    "/Users/person/.pi/agent/models.json",
    JSON.stringify({ providers: { litellm: { baseUrl, apiKey: "!find" } } }),
  );
  let n = 0;
  const keys = providerKeys(
    b.fake.world,
    ADAPTERS,
    fakeSecretStore(),
    b.models,
    () => ENTRIES,
    () => `k${++n}`,
  );
  const add = (name: string, provider: string | null) =>
    keys.add({
      program: PI,
      provider,
      name,
      endpoint: "https://elsewhere.example.com",
      key: "sk-team",
    });
  return { ...b, keys, add };
};

test("a key for Pi goes to the address Pi itself uses for that provider, and names no address for a provider Pi knows by itself", async () => {
  const b = await piReaching(PROXY);
  expect((await b.add("Team", "litellm")).kind).toBe("done");
  expect((await b.add("Codex 2", "openai")).kind).toBe("done");
  const read = (id: string) =>
    b.keys.read(ENTRIES[1]!, CredentialName.spelled(id));
  expect([await read("api.k1"), await read("api.k2")]).toEqual([
    { provider: "litellm", endpoint: PROXY, key: "sk-team" },
    { provider: "openai", endpoint: "", key: "sk-team" },
  ]);
  expect(b.accounts.providers(PI).named).toEqual([
    { tag: "api.k1", provider: "litellm", spent: null },
    { tag: "api.k2", provider: "openai", spent: null },
  ]);
  expect((await b.add("Nobody", null)).kind).toBe("refused");
  await b.writer.close();
});

test.each([
  ["http://proxy.example.com/v1", "refused"],
  ["https://user:pass@proxy.example.com/v1", "refused"],
  ["http://127.0.0.1:4000/v1", "done"],
])("a key is held for %s: %p", async (address, kind) => {
  const b = await piReaching(address);
  expect((await b.add("Team", "litellm")).kind).toBe(kind as "done");
  await b.writer.close();
});

test("a key given the name of one saved earlier is held under that name, with its daily reset, and touches no other key", async () => {
  const b = await piReaching(PROXY);
  await savedByName(b.models, "base");
  await savedByName(b.models, "backup");
  await b.accounts.schedule(PI, "base", { at: "00:00", zone: "UTC" });
  await b.add("base", "litellm");
  expect(rowsOf(await b.accounts.list(), PI).slice(1)).toMatchObject([
    { name: "base", reset: { at: "00:00", zone: "UTC" } },
    { name: "backup", reset: null },
  ]);
  expect([
    await b.keys.read(ENTRIES[1]!, CredentialName.spelled("base")),
    await b.keys.read(ENTRIES[1]!, CredentialName.spelled("backup")),
  ]).toEqual([{ provider: "litellm", endpoint: PROXY, key: "sk-team" }, null]);
  await b.writer.close();
});

test("a key stops being used once Pi reaches the provider at another address, and is not held where one of its models has an address of its own", async () => {
  const b = await piReaching(PROXY);
  const configured = (litellm: unknown) =>
    write(
      b.fake,
      "/Users/person/.pi/agent/models.json",
      JSON.stringify({ providers: { litellm } }),
    );
  const read = async (id: string) =>
    typeof (await b.keys.read(ENTRIES[1]!, CredentialName.spelled(id))) ===
    "object";
  await b.add("Team", "litellm");
  await b.add("Codex 2", "openai");
  expect([await read("api.k1"), await read("api.k2")]).toEqual([true, true]);
  await configured({ baseUrl: "https://elsewhere.example.com/v1" });
  expect([await read("api.k1"), await read("api.k2")]).toEqual([false, true]);
  await configured({
    baseUrl: PROXY,
    models: [{ id: "m", baseUrl: "http://gw.example.com/v1" }],
  });
  expect((await b.add("Another", "litellm")).kind).toBe("refused");
  await b.writer.close();
});

test("a limited key, and a signed-out provider Tend cannot sign in to, can each be tried again", async () => {
  const b = await bench(ENTRIES, ADAPTERS, [
    { id: "openai-codex", how: "signIn", models: 9 },
  ]);
  await savedByName(b.models, "team");
  const at = (name: string) => ({
    program: PI,
    credential: { kind: "tag" as const, name: CredentialName.spelled(name) },
  });
  await b.models.mark(at("team"), {
    kind: "spent",
    window: WindowName.spelled("spend_limit"),
    resets: null,
    reason: "spend limit reached",
  });
  await b.models.mark(at("signin.openai-codex"), { kind: "signed-out" });
  const held = () => {
    const { named, providers } = b.accounts.providers(PI);
    return [named[0]?.spent ?? null, providers[0]?.spent ?? null] as const;
  };
  const [key, provider] = held();
  expect([key?.window, provider?.window]).toEqual([
    "spend_limit",
    "signed_out",
  ]);
  for (const [name, spent] of [
    ["team", key],
    ["signin.openai-codex", provider],
  ] as const)
    expect((await b.accounts.retry(PI, at(name).credential, spent!)).kind).toBe(
      "done",
    );
  expect(held()).toEqual([null, null]);
  await b.writer.close();
});

test("a refused Claude Code key can be tried again, though the program itself signs in from here", async () => {
  const b = await bench(ENTRIES, ADAPTERS);
  const name = CredentialName.spelled("api.k1");
  const key = { program: CLAUDE, credential: { kind: "tag" as const, name } };
  await b.models.addAccount(CLAUDE, key.credential, {
    label: "Team",
    provider: null,
    endpoint: "https://api.anthropic.com",
    executable: "claude",
  });
  await b.models.mark(key, { kind: "signed-out" });
  const held = () => b.accounts.providers(CLAUDE).named[0]?.spent ?? null;
  expect(held()?.window).toBe("signed_out");
  expect((await b.accounts.retry(CLAUDE, key.credential, held()!)).kind).toBe(
    "done",
  );
  expect(held()).toBeNull();
  await b.writer.close();
});
