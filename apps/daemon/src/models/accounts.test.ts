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
import { accounts } from "./accounts";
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

const bench = async (entries: readonly ProgramEntry[], adapters = ADAPTERS) => {
  const fake = fakeWorld(FAKE_START);
  fake.env.set("HOME", "/Users/person");
  const opened = await openWriter(fake.world, "/state", "the accounts test");
  if (opened.kind !== "opened") throw new Error(opened.kind);
  const choices = models({
    world: fake.world,
    writer: opened.writer,
    defaults: () => [],
    gardensAround: (garden) => [garden],
    gardenOf: () => TendyId.spelled("t-home"),
    usable: () => ({ kind: "here" }),
    toolsRefusal: () => null,
    fenceOf: () => ANYTHING,
    bans: () => [],
    credentials: () => [],
    listings: () => [],
    offered: () => [],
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
        takes: "tag",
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

  test("a key tag is added on Pi with no folder, and its daily reset is set, read back and cleared", async () => {
    const { fake, accounts: kept } = await bench(ENTRIES);
    await kept.add(PI, "team");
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
    const { accounts: kept } = await bench(ENTRIES);
    await kept.add(PI, "team");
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
    await kept.add(PI, "team");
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

  test("an account spent with no reset named or declared lists as spent with no end known, its guess kept off the list", async () => {
    const { models: choices, accounts: kept } = await bench(ENTRIES);
    await kept.add(PI, "team");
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
      claude.takes.kind === "home"
        ? {
            kind: "home" as const,
            home: {
              ...claude.takes.home,
              signIn: {
                login: ["login", "--device-auth"],
                device: true,
                logsOff: [],
              },
            },
          }
        : claude.takes;
    const { fake, accounts: kept } = await bench(ENTRIES, {
      ...ADAPTERS,
      "claude-code": { ...claude, takes },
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

  test("a program that takes key tags, one that takes no accounts, one this machine does not list, and one not installed where its entry says offer no sign-in, in words", async () => {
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
    store,
    b.models,
    () => ENTRIES,
    () => String(++n).padStart(32, "0"),
  );
  const input = {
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
    endpoint: input.endpoint,
    key: input.key,
  });
  expect(
    await keys.read({ ...ENTRIES[0]!, executable: "/other" }, tag.name),
  ).toBeNull();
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
