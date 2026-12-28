import { describe, expect, test } from "bun:test";
import {
  CardId,
  ModelId,
  ProgramName,
  RoleId,
  securityMoveOf,
  TendyId,
} from "../../../../packages/protocol/src/index";
import {
  chosenEntry,
  entriesIn,
} from "../../../../packages/programs/src/entries";
import {
  CredentialName,
  WindowName,
  type Credential,
  type ModelRefusal,
  type Route,
} from "../../../../packages/programs/src/index";
import {
  parseMachineId,
  type MachineId,
} from "../../../../packages/world/src/index";
import {
  accountOf,
  FIRST_GUESS_MS,
  markOf,
  sameAccount,
  type Account,
  type Ledger,
  type Mark,
} from "./ledger";
import {
  ANYTHING,
  crossingOfAccounts,
  decide as decideOn,
  fenceRefuses,
  LadderName,
  malformed,
  onMachine,
  orderOf,
  pairOf,
  REST,
  servingOf as servingOfPairs,
  walkOf as walkUnderBans,
  type AccountCard,
  type Decision,
  type Fence,
  type Ladder,
  type Pair,
  type Standing,
  type Walk,
} from "./routing";

const NOW = "2026-01-05T09:00:00.000Z";
const CLAUDE = ProgramName.spelled("claude-code");
const PI = ProgramName.spelled("pi");
const home = (name: string): Credential => ({
  kind: "home",
  name: CredentialName.spelled(name),
});
const tag = (name: string): Credential => ({
  kind: "tag",
  name: CredentialName.spelled(name),
});
const route = (
  program: ProgramName,
  credential: Credential,
  model: string | null,
): Route => ({
  program,
  credential,
  model: model === null ? null : ModelId.spelled(model),
  effort: null,
});

const first = route(CLAUDE, home("one"), null);
const second = route(CLAUDE, home("two"), null);
const third = route(PI, tag("three"), "acme/large");
const offLadder = route(CLAUDE, home("elsewhere"), null);

const walkOf = (
  ladder: Ladder,
  fence: Fence,
  has: (account: Account) => boolean,
): Walk => walkOfPair(pairOf(ladder), fence, has);

const walkOfPair = (
  pair: Pair,
  fence: Fence,
  has: (account: Account) => boolean,
): Walk => walkUnderBans(pair, fence, has, () => null);
const crossingOf = (ladder: Ladder, fence: Fence): string | null =>
  crossingOfAccounts(pairOf(ladder).accounts, fence, String);
const itemsOf = (ladders: readonly Ladder[]) =>
  ladders.flatMap((one) => {
    const pair = pairOf(one);
    return [pair.accounts, pair.models];
  });
const servingOf = (
  ladders: readonly Ladder[],
  role: RoleId,
  fence: Fence,
): Ladder | null =>
  ladders.find(
    (one) =>
      one.name ===
      servingOfPairs(itemsOf(ladders), role, [], fence).accounts?.name,
  ) ?? null;
const routed = (decision: Decision): unknown =>
  decision.kind === "move"
    ? { kind: "move", to: decision.to, why: decision.why }
    : decision;
const decide = (...args: Parameters<typeof decideOn>): unknown =>
  routed(decideOn(...args));

const ladderOf = (rungs: readonly Route[], returnOnReset: boolean): Ladder => ({
  name: LadderName.spelled("main"),
  rungs,
  onWarning: "stay",
  returnOnReset,
  onRefusal: null,
  serves: [],
});
const everywhere = (_account: Account): boolean => true;
const walk = (rungs: readonly Route[], returnOnReset: boolean): Walk =>
  walkOf(ladderOf(rungs, returnOnReset), ANYTHING, everywhere);

const spentUntil = (on: Route, until: string | null): Mark => ({
  account: accountOf(on),
  window: WindowName.spelled("five_hour"),
  until,
  end: "known",
  reason: null,
});
const ledger = (...marks: Mark[]): Ledger => ({ at: NOW, marks });
const spent: ModelRefusal = {
  kind: "spent",
  window: WindowName.spelled("five_hour"),
  resets: null,
  reason: null,
};
const refused = { kind: "refused", refusal: spent } as const;
const moved = { wanted: null, startedHere: false, warnedOff: null };

describe("decide on a reason", () => {
  test("moves to the first free rung other than the current", () => {
    const decision = decide(
      { route: first, wanted: null, startedHere: true, warnedOff: null },
      refused,
      walk([first, second, third], true),
      ledger(spentUntil(first, "2026-01-05T10:00:00.000Z")),
    );
    expect(decision).toEqual({
      kind: "move",
      to: second,
      why: { kind: "left", refusal: spent },
    });
  });

  test("with no other rung free, holds until the first of them frees", () => {
    const decision = decide(
      { route: first, wanted: null, startedHere: true, warnedOff: null },
      refused,
      walk([first, second], true),
      ledger(
        spentUntil(first, "2026-01-05T12:00:00.000Z"),
        spentUntil(second, "2026-01-05T10:00:00.000Z"),
      ),
    );
    expect(decision).toEqual({
      kind: "hold",
      until: { at: "2026-01-05T10:00:00.000Z", end: "known" },
    });
  });

  test("holds with no time on a mark with no end", () => {
    const noEnd: Mark = {
      ...spentUntil(first, null),
      window: WindowName.spelled("spend_limit"),
    };
    expect(
      decide(
        { route: first, wanted: null, startedHere: true, warnedOff: null },
        refused,
        walk([first], true),
        ledger(noEnd),
      ),
    ).toEqual({ kind: "hold", until: null });
  });

  test("passes over an account held by a limit that named no reset, and tries it again an hour on", () => {
    const held = markOf(accountOf(second), spent, NOW, [], FIRST_GUESS_MS);
    if (held === null) throw new Error("a limit leaves a mark");
    const marks = [spentUntil(first, "2026-01-05T15:00:00.000Z"), held];
    const standing = {
      route: first,
      wanted: null,
      startedHere: true,
      warnedOff: null,
    };
    expect([
      decide(
        standing,
        refused,
        walk([first, second, third], true),
        ledger(...marks),
      ),
      decide(standing, refused, walk([first, second, third], true), {
        at: "2026-01-05T10:01:00.000Z",
        marks,
      }),
    ]).toEqual([
      { kind: "move", to: third, why: { kind: "left", refusal: spent } },
      { kind: "move", to: second, why: { kind: "left", refusal: spent } },
    ]);
  });

  test("a refusal on the third account moves to the first once the guessed end of its limit has passed, and before that holds until that guess", () => {
    const guessed = markOf(accountOf(first), spent, NOW, [], FIRST_GUESS_MS);
    if (guessed === null) throw new Error("a limit leaves a mark");
    const marks = [
      guessed,
      spentUntil(second, "2026-01-05T15:00:00.000Z"),
      spentUntil(third, "2026-01-05T15:00:00.000Z"),
    ];
    const standing = {
      route: third,
      wanted: null,
      startedHere: false,
      warnedOff: null,
    };
    expect([
      decide(standing, refused, walk([first, second, third], true), {
        at: "2026-01-05T09:30:00.000Z",
        marks,
      }),
      decide(standing, refused, walk([first, second, third], true), {
        at: "2026-01-05T10:01:00.000Z",
        marks,
      }),
    ]).toEqual([
      {
        kind: "hold",
        until: { at: "2026-01-05T10:00:00.000Z", end: "guessed" },
      },
      { kind: "move", to: first, why: { kind: "left", refusal: spent } },
    ]);
  });

  test("a held wake moves onto a passed guess as onto a known end that came, and stays once its own guess has passed", () => {
    const standing = {
      route: first,
      wanted: null,
      startedHere: true,
      warnedOff: null,
    };
    const secondGuessed = markOf(
      accountOf(second),
      spent,
      NOW,
      [],
      FIRST_GUESS_MS,
    );
    const firstGuessed = markOf(
      accountOf(first),
      spent,
      NOW,
      [],
      FIRST_GUESS_MS,
    );
    if (secondGuessed === null || firstGuessed === null)
      throw new Error("a limit leaves a mark");
    expect([
      decide(standing, { kind: "wake" }, walk([first, second], true), {
        at: "2026-01-05T10:01:00.000Z",
        marks: [spentUntil(first, "2026-01-05T15:00:00.000Z"), secondGuessed],
      }),
      decide(standing, { kind: "wake" }, walk([first, second], true), {
        at: "2026-01-05T10:01:00.000Z",
        marks: [firstGuessed, spentUntil(second, "2026-01-05T15:00:00.000Z")],
      }),
    ]).toEqual([
      { kind: "move", to: second, why: { kind: "freed" } },
      { kind: "stay" },
    ]);
  });

  test("held where the only end is a guess, it wakes at the guess", () => {
    const guessed = markOf(accountOf(first), spent, NOW, [], FIRST_GUESS_MS);
    if (guessed === null) throw new Error("a limit leaves a mark");
    const standing = {
      route: first,
      wanted: null,
      startedHere: true,
      warnedOff: null,
    };
    expect([
      decide(standing, refused, walk([first], true), {
        at: "2026-01-05T09:00:01.000Z",
        marks: [guessed],
      }),
      decide(
        { ...standing, route: second },
        refused,
        walk([first, second], true),
        {
          at: "2026-01-05T09:30:00.000Z",
          marks: [guessed, { ...guessed, account: accountOf(second) }],
        },
      ),
    ]).toEqual([
      {
        kind: "hold",
        until: { at: "2026-01-05T10:00:00.000Z", end: "guessed" },
      },
      {
        kind: "hold",
        until: { at: "2026-01-05T10:00:00.000Z", end: "guessed" },
      },
    ]);
  });

  test("that left its own route free stays, for its retry to ask again", () => {
    const overloaded = {
      kind: "refused",
      refusal: { kind: "overloaded" },
    } as const;
    expect(
      decide(
        { route: first, wanted: null, startedHere: true, warnedOff: null },
        overloaded,
        walk([first], true),
        ledger(),
      ),
    ).toEqual({ kind: "stay" });
  });

  test("a refused request goes to the ladder's refusal route, keeping the current credential on the same program", () => {
    const ladder: Ladder = {
      ...ladderOf([first, second], true),
      onRefusal: {
        program: CLAUDE,
        credential: null,
        model: ModelId.spelled("careful"),
        effort: null,
        back: "nextMessage",
      },
    };
    const contentRefused: ModelRefusal = { kind: "content-refused" };
    const decision = decide(
      { route: second, wanted: null, startedHere: true, warnedOff: null },
      { kind: "refused", refusal: contentRefused },
      walkOf(ladder, ANYTHING, everywhere),
      ledger(),
    );
    expect(decision).toEqual({
      kind: "move",
      to: { ...second, model: ModelId.spelled("careful") },
      why: { kind: "left", refusal: contentRefused },
    });
  });
});

describe("decide on a wake or an idle", () => {
  const firstFreed = ledger(spentUntil(first, "2026-01-05T08:00:00.000Z"));

  test("a wake after the reset leaves a Tendy on the fallback when its ladder stays there, and climbs when it goes back", () => {
    expect(
      decide(
        { route: second, ...moved },
        { kind: "wake" },
        walk([first, second], false),
        firstFreed,
      ),
    ).toEqual({ kind: "stay" });
    expect(
      decide(
        { route: second, ...moved },
        { kind: "wake" },
        walk([first, second], true),
        firstFreed,
      ),
    ).toEqual({ kind: "move", to: first, why: { kind: "freed" } });
  });

  test("a wake moves to the best free rung ranked above the current", () => {
    expect(
      decide(
        { route: third, ...moved },
        { kind: "wake" },
        walk([first, second, third], true),
        firstFreed,
      ),
    ).toEqual({ kind: "move", to: first, why: { kind: "freed" } });
  });

  test("an idle Tendy that fell back climbs when its ladder returns on reset", () => {
    expect(
      decide(
        { route: second, ...moved },
        { kind: "idle" },
        walk([first, second], true),
        firstFreed,
      ),
    ).toEqual({ kind: "move", to: first, why: { kind: "freed" } });
  });

  test("an idle never climbs a ladder that does not return on reset, unless it stands off the ladder", () => {
    expect(
      decide(
        { route: second, ...moved },
        { kind: "idle" },
        walk([first, second], false),
        firstFreed,
      ),
    ).toEqual({ kind: "stay" });
    expect(
      decide(
        { route: offLadder, ...moved },
        { kind: "idle" },
        walk([first, second], false),
        firstFreed,
      ),
    ).toEqual({ kind: "move", to: first, why: { kind: "freed" } });
  });

  test("a Tendy standing where it was started moves only off a spent account", () => {
    const started = {
      route: second,
      wanted: null,
      startedHere: true,
      warnedOff: null,
    };
    expect(
      decide(
        started,
        { kind: "idle" },
        walk([first, second], true),
        firstFreed,
      ),
    ).toEqual({ kind: "stay" });
    expect(
      decide(
        started,
        { kind: "wake" },
        walk([first, second], true),
        firstFreed,
      ),
    ).toEqual({ kind: "stay" });
    const secondSpent = ledger(spentUntil(second, "2026-01-05T10:00:00.000Z"));
    expect(
      decide(
        { ...started },
        { kind: "wake" },
        walk([first, second], true),
        secondSpent,
      ),
    ).toEqual({ kind: "move", to: first, why: { kind: "freed" } });
  });

  test("a wake with every rung still spent holds until the first frees", () => {
    const decision = decide(
      { route: first, ...moved },
      { kind: "wake" },
      walk([first], true),
      ledger(spentUntil(first, "2026-01-05T10:00:00.000Z")),
    );
    expect(decision).toEqual({
      kind: "hold",
      until: { at: "2026-01-05T10:00:00.000Z", end: "known" },
    });
  });
});

describe("decide on a warning", () => {
  const handingOff = (rungs: readonly Route[]): Walk =>
    walkOf(
      { ...ladderOf(rungs, true), onWarning: "handOff" },
      ANYTHING,
      everywhere,
    );

  test("a ladder that writes a handoff moves to the first free rung on another account; one that stays, stays", () => {
    const standing = {
      route: first,
      wanted: null,
      startedHere: true,
      warnedOff: null,
    };
    expect(
      decide(
        standing,
        { kind: "warned" },
        handingOff([first, second]),
        ledger(),
      ),
    ).toEqual({ kind: "move", to: second, why: { kind: "warned" } });
    expect(
      decide(
        standing,
        { kind: "warned" },
        walk([first, second], true),
        ledger(),
      ),
    ).toEqual({ kind: "stay" });
  });

  test("with no other free rung, a warning leaves the Tendy where it is", () => {
    const standing = {
      route: first,
      wanted: null,
      startedHere: true,
      warnedOff: null,
    };
    expect(
      decide(
        standing,
        { kind: "warned" },
        handingOff([first, second]),
        ledger(spentUntil(second, "2026-01-05T10:00:00.000Z")),
      ),
    ).toEqual({ kind: "stay" });
  });

  test("standing on the second account, a warning moves it to the first once a guessed end there has passed", () => {
    const guessed = markOf(accountOf(first), spent, NOW, [], FIRST_GUESS_MS);
    if (guessed === null) throw new Error("a limit leaves a mark");
    const standing = {
      route: second,
      wanted: null,
      startedHere: false,
      warnedOff: null,
    };
    expect(
      decide(standing, { kind: "warned" }, handingOff([first, second]), {
        at: "2026-01-05T10:01:00.000Z",
        marks: [guessed],
      }),
    ).toEqual({ kind: "move", to: first, why: { kind: "warned" } });
  });

  test("the account a warning moved it off is not climbed back to", () => {
    const standing = {
      route: second,
      wanted: null,
      startedHere: false,
      warnedOff: accountOf(first),
    };
    expect(
      decide(
        standing,
        { kind: "idle" },
        walk([first, second, third], true),
        ledger(),
      ),
    ).toEqual({ kind: "stay" });
    expect(
      decide(
        { ...standing, route: third },
        { kind: "idle" },
        walk([first, second, third], true),
        ledger(),
      ),
    ).toEqual({ kind: "move", to: second, why: { kind: "freed" } });
  });
});

describe("decide after a refusal moved it", () => {
  const careful = { ...first, model: ModelId.spelled("careful") };
  const refusing = (back: "nextMessage" | "stay"): Walk =>
    walkOf(
      {
        ...ladderOf([first, second], true),
        onRefusal: {
          program: CLAUDE,
          credential: null,
          model: ModelId.spelled("careful"),
          effort: null,
          back,
        },
      },
      ANYTHING,
      everywhere,
    );

  test("going back on the next message no longer does: a security blocker locks the model for the session (the owner's ruling)", () => {
    expect(
      decide(
        { route: careful, ...moved },
        { kind: "idle" },
        refusing("nextMessage"),
        ledger(),
      ),
    ).toEqual({ kind: "stay" });
  });

  test("staying on the refusal fallback stays at the turn's end and on a wake", () => {
    expect(
      decide(
        { route: careful, ...moved },
        { kind: "idle" },
        refusing("stay"),
        ledger(),
      ),
    ).toEqual({ kind: "stay" });
    expect(
      decide(
        { route: careful, ...moved },
        { kind: "wake" },
        refusing("stay"),
        ledger(),
      ),
    ).toEqual({ kind: "stay" });
  });
});

describe("fences", () => {
  const fence: Fence = {
    programs: [CLAUDE, PI],
    kinds: [{ program: PI, kinds: ["tag"] }],
    denyProviders: ["acme"],
  };

  test("refuse a program, a kind of credential and a denied provider, each saying why", () => {
    expect(fenceRefuses({ ...ANYTHING, programs: [PI] }, first, String)).toBe(
      "the program claude-code is outside its fence",
    );
    expect(fenceRefuses(fence, route(PI, { kind: "own" }, null), String)).toBe(
      "pi on its own sign-in is outside its fence",
    );
    expect(fenceRefuses(fence, third, String)).toBe(
      "the provider acme is outside its fence",
    );
    expect(
      fenceRefuses(fence, route(PI, tag("three"), "other/large"), String),
    ).toBeNull();
  });

  test("no rung outside the fence is walked", () => {
    expect(
      orderOf(walkOf(ladderOf([first, third], true), fence, everywhere), null),
    ).toEqual([first]);
  });

  test("a ladder crossing a role's fence is named with its rung and why", () => {
    expect(crossingOf(ladderOf([first, third], true), fence)).toBe(
      "the card pi · key tag three: the provider acme is outside its fence",
    );
    expect(crossingOf(ladderOf([first], true), fence)).toBeNull();
  });

  test("a refusal route outside the fence is a crossing too", () => {
    const ladder: Ladder = {
      ...ladderOf([first], true),
      onRefusal: {
        program: PI,
        credential: tag("x"),
        model: ModelId.spelled("acme/small"),
        effort: null,
        back: "nextMessage",
      },
    };
    expect(crossingOf(ladder, fence)).toBe(
      "the card pi · key tag x: the provider acme is outside its fence",
    );
  });
});

describe("ladders", () => {
  test("a rung whose credential this machine does not have is passed over", () => {
    const has = (account: Account): boolean =>
      !sameAccount(account, accountOf(first));
    expect(
      orderOf(walkOf(ladderOf([first, second], true), ANYTHING, has), null),
    ).toEqual([second]);
  });

  test("a bare refusal route on another program than its rungs' is malformed", () => {
    const bare: Ladder = {
      ...ladderOf([first], true),
      onRefusal: {
        program: PI,
        credential: null,
        model: null,
        effort: null,
        back: "nextMessage",
      },
    };
    expect(malformed(bare)).toBe(
      "the old fallback list main's refusal route names no credential on pi, another program than its steps'",
    );
    expect(
      malformed({
        ...bare,
        onRefusal: {
          program: CLAUDE,
          credential: null,
          model: null,
          effort: null,
          back: "nextMessage",
        },
      }),
    ).toBeNull();
  });

  test("a ladder serving rest serves every role no other ladder names whose fence it does not cross; a ladder naming the role still wins", () => {
    const builder = RoleId.spelled("builder");
    const reviewer = RoleId.spelled("reviewer");
    const rest: Ladder = {
      ...ladderOf([first], true),
      name: LadderName.spelled("rest-ladder"),
      serves: [REST],
    };
    const named: Ladder = {
      ...ladderOf([second], true),
      name: LadderName.spelled("named"),
      serves: [builder],
    };
    expect(servingOf([rest, named], builder, ANYTHING)?.name).toBe(
      LadderName.spelled("named"),
    );
    expect(servingOf([rest, named], reviewer, ANYTHING)?.name).toBe(
      LadderName.spelled("rest-ladder"),
    );
    expect(
      servingOf([rest, named], reviewer, { ...ANYTHING, programs: [PI] }),
    ).toBeNull();
  });
});

describe("an Accounts map and a Models map", () => {
  const id = (name: string): CardId => CardId.spelled(name);
  const model = (name: string) =>
    ({ kind: "model", model: ModelId.spelled(name) }) as const;
  const account = (
    name: string,
    program: ProgramName,
    credential: Credential,
    serves: readonly string[],
    restore: boolean,
  ) => ({
    id: id(name),
    program,
    credential,
    serves: serves.map(model),
    restore,
    at: { x: 0, y: 0 },
  });
  const big = ModelId.spelled("big");
  const PAIR: Pair = {
    accounts: {
      kind: "accounts",
      name: LadderName.spelled("drawn"),
      applies: { kind: "everything" },
      start: id("alpha"),
      cards: [
        account("alpha", CLAUDE, home("alpha"), ["big", "quick"], true),
        account("beta", CLAUDE, home("beta"), ["big", "quick"], true),
        account("base", PI, { kind: "own" }, ["sol", "kimi"], true),
        account("backup", PI, tag("backup"), ["sol", "kimi"], false),
      ],
      lines: [
        { from: id("alpha"), on: "five-hour", to: id("beta") },
        { from: id("alpha"), on: "weekly", to: id("beta") },
        { from: id("beta"), on: "weekly", to: id("base") },
        { from: id("base"), on: "budget", to: id("backup") },
      ],
    },
    models: {
      kind: "models",
      name: LadderName.spelled("drawn"),
      applies: { kind: "everything" },
      start: id("big"),
      cards: ["big", "quick", "sol", "kimi"].map((name) => ({
        id: id(name),
        target: model(name),
        effort: null,
        at: { x: 0, y: 0 },
      })),
      lines: [
        { from: id("big"), on: "security-blocker", to: id("sol") },
        { from: id("quick"), on: "security-blocker", to: id("sol") },
        { from: id("sol"), on: "security-blocker", to: id("kimi") },
      ],
    },
  };
  const walked = walkOfPair(PAIR, ANYTHING, everywhere);
  const on = (
    credential: Credential,
    program: ProgramName,
    name: string,
  ): Route => route(program, credential, name);
  const alpha = on(home("alpha"), CLAUDE, "big");
  const beta = on(home("beta"), CLAUDE, "big");
  const base = on({ kind: "own" }, PI, "sol");
  const backup = on(tag("backup"), PI, "sol");
  const DRAWN = LadderName.spelled("drawn");
  const wants = (name: string, locked: boolean) => ({
    map: DRAWN,
    target: model(name),
    effort: null,
    locked,
  });
  const wantedBig = wants("big", false);
  const at = (here: Route, wanted: Standing["wanted"]): Standing => ({
    route: here,
    wanted,
    startedHere: false,
    warnedOff: null,
  });
  const window = (name: string): ModelRefusal => ({
    kind: "spent",
    window: WindowName.spelled(name),
    resets: null,
    reason: null,
  });
  const later = "2026-01-05T12:00:00.000Z";

  test("a 5h limit goes down its own line to the next account, which runs the model wanted", () => {
    const fiveHour = window("five_hour");
    expect(
      decideOn(
        at(alpha, wantedBig),
        { kind: "refused", refusal: fiveHour },
        walked,
        ledger(spentUntil(alpha, later)),
      ),
    ).toEqual({
      kind: "move",
      to: beta,
      wanted: wantedBig,
      why: { kind: "left", refusal: fiveHour },
    });
  });

  test("an account that cannot serve the model wanted runs the first one below it that it serves, the model wanted kept", () => {
    const weekly = window("seven_day");
    expect(
      decideOn(
        at(beta, wantedBig),
        { kind: "refused", refusal: weekly },
        walked,
        ledger(spentUntil(alpha, later), spentUntil(beta, later)),
      ),
    ).toEqual({
      kind: "move",
      to: base,
      wanted: wantedBig,
      why: { kind: "left", refusal: weekly },
    });
  });

  test("back on a restored account the step down for fit undoes itself: it runs the model wanted again", () => {
    expect(
      decideOn(
        at(base, wantedBig),
        { kind: "idle" },
        walked,
        ledger(spentUntil(beta, later)),
      ),
    ).toEqual({
      kind: "move",
      to: alpha,
      wanted: wantedBig,
      why: { kind: "freed" },
    });
  });

  test("of two restored accounts free at once, the one nearer the start is taken", () => {
    expect(
      routed(
        decideOn(at(backup, wantedBig), { kind: "idle" }, walked, ledger()),
      ),
    ).toEqual({ kind: "move", to: alpha, why: { kind: "freed" } });
    expect(
      routed(
        decideOn(
          at(backup, wantedBig),
          { kind: "idle" },
          walked,
          ledger(spentUntil(alpha, later), spentUntil(beta, later)),
        ),
      ),
    ).toEqual({ kind: "move", to: base, why: { kind: "freed" } });
  });

  test("a security blocker moves the model wanted down its line and locks it; the account steps to the first from the start that serves it", () => {
    const blocked: ModelRefusal = { kind: "content-refused" };
    expect(
      decideOn(
        at(alpha, wantedBig),
        { kind: "refused", refusal: blocked },
        walked,
        ledger(),
      ),
    ).toEqual({
      kind: "move",
      to: base,
      wanted: wants("sol", true),
      why: { kind: "left", refusal: blocked },
    });
  });

  test("a locked model is never stepped above: no restore brings it back to an account that cannot run it", () => {
    expect(
      decideOn(
        at(base, wants("sol", true)),
        { kind: "idle" },
        walked,
        ledger(),
      ),
    ).toEqual({ kind: "stay" });
  });

  test("a Tendy with no model wanted kept wants the map's start, never the model it runs for fit", () => {
    const fiveHour = window("five_hour");
    expect(
      decideOn(
        at(on(home("alpha"), CLAUDE, "quick"), null),
        { kind: "refused", refusal: fiveHour },
        walked,
        ledger(spentUntil(alpha, later)),
      ),
    ).toEqual({
      kind: "move",
      to: beta,
      wanted: wantedBig,
      why: { kind: "left", refusal: fiveHour },
    });
  });

  test("a model wanted on another Models map, or on no card of this one, reads as the map's start, so a lock that went stale strands no one", () => {
    const fiveHour = window("five_hour");
    const elsewhere = {
      ...wants("sol", true),
      map: LadderName.spelled("other"),
    };
    const gone = wants("gone", true);
    expect(
      [elsewhere, gone].map((wanted) =>
        decideOn(
          at(alpha, wanted),
          { kind: "refused", refusal: fiveHour },
          walked,
          ledger(spentUntil(alpha, later)),
        ),
      ),
    ).toEqual([
      {
        kind: "move",
        to: beta,
        wanted: wantedBig,
        why: { kind: "left", refusal: fiveHour },
      },
      {
        kind: "move",
        to: beta,
        wanted: wantedBig,
        why: { kind: "left", refusal: fiveHour },
      },
    ]);
  });

  test("orders the accounts from the start, each with the model it runs for the model wanted", () => {
    expect(orderOf(walked, wantedBig)).toEqual([alpha, beta, base, backup]);
    expect(orderOf(walked, null).map((one) => one.model)).toEqual([
      big,
      big,
      ModelId.spelled("sol"),
      ModelId.spelled("sol"),
    ]);
  });
});

describe("the lines a refusal or a wake follows from a card", () => {
  const id = (name: string): CardId => CardId.spelled(name);
  const card = (name: string) => ({
    id: id(name),
    program: CLAUDE,
    credential: home(name),
    serves: [{ kind: "default" }] as const,
    restore: true,
    at: { x: 0, y: 0 },
  });
  const lined = (lines: Pair["accounts"]["lines"]): Walk =>
    walkOfPair(
      {
        accounts: {
          kind: "accounts",
          name: LadderName.spelled("drawn"),
          applies: { kind: "everything" },
          start: id("s"),
          cards: [card("s"), card("b"), card("c")],
          lines,
        },
        models: {
          kind: "models",
          name: LadderName.spelled("drawn"),
          applies: { kind: "everything" },
          start: null,
          cards: [],
          lines: [],
        },
      },
      ANYTHING,
      everywhere,
    );
  const onCard = (name: string): Route => route(CLAUDE, home(name), null);
  const standing: Standing = {
    route: onCard("s"),
    wanted: null,
    startedHere: true,
    warnedOff: null,
  };
  const until = (name: string, window: string, end: string | null): Mark => ({
    account: accountOf(onCard(name)),
    window: WindowName.spelled(window),
    until: end,
    end: "known",
    reason: null,
  });
  const noon = "2026-01-05T12:00:00.000Z";
  const toNoon = { kind: "hold", until: { at: noon, end: "known" } };
  const ten = "2026-01-05T10:00:00.000Z";

  test("a wake on a spent card follows the lines the refusal that spent it would: a 5h line to a card free again, a budget line for a spend limit", () => {
    const fiveHourOnly = lined([
      { from: id("s"), on: "five-hour", to: id("b") },
    ]);
    const marks = [until("s", "five_hour", noon), until("b", "five_hour", ten)];
    expect(decide(standing, refused, fiveHourOnly, { at: NOW, marks })).toEqual(
      { kind: "hold", until: { at: ten, end: "known" } },
    );
    expect(
      decide({ ...standing }, { kind: "wake" }, fiveHourOnly, {
        at: "2026-01-05T10:00:01.000Z",
        marks,
      }),
    ).toEqual({ kind: "move", to: onCard("b"), why: { kind: "freed" } });
    const budgetOnly = lined([{ from: id("s"), on: "budget", to: id("b") }]);
    expect(
      decide({ ...standing }, { kind: "wake" }, budgetOnly, {
        at: NOW,
        marks: [until("s", "spend_limit", null)],
      }),
    ).toEqual({ kind: "move", to: onCard("b"), why: { kind: "freed" } });
  });

  test("an idle on a spent card takes the return to a card set to restore; a wake takes the walk from its own card", () => {
    const lines = lined([
      { from: id("s"), on: "any-refusal", to: id("b") },
      { from: id("b"), on: "any-refusal", to: id("c") },
      { from: id("b"), on: "any-refusal", to: id("s") },
    ]);
    const on = {
      at: "2026-01-05T10:05:01.000Z",
      marks: [
        until("b", "five_hour", noon),
        until("s", "five_hour", "2026-01-05T10:05:00.000Z"),
      ],
    };
    const onB: Standing = {
      route: onCard("b"),
      wanted: null,
      startedHere: false,
      warnedOff: null,
    };
    expect([
      decide(onB, { kind: "idle" }, lines, on),
      decide(onB, { kind: "wake" }, lines, on),
    ]).toEqual([
      { kind: "move", to: onCard("s"), why: { kind: "freed" } },
      { kind: "move", to: onCard("c"), why: { kind: "freed" } },
    ]);
  });

  test("a line on the exact condition wins over Usage limit reached or Any refusal listed before it", () => {
    const usageFirst = lined([
      { from: id("s"), on: "usage", to: id("c") },
      { from: id("s"), on: "five-hour", to: id("b") },
    ]);
    const anyFirst = lined([
      { from: id("s"), on: "any-refusal", to: id("c") },
      { from: id("s"), on: "rate-limited", to: id("b") },
    ]);
    const tooMany: ModelRefusal = { kind: "rate-limited", resets: null };
    expect([
      decide(
        standing,
        refused,
        usageFirst,
        ledger(until("s", "five_hour", noon)),
      ),
      decide(
        standing,
        { kind: "refused", refusal: tooMany },
        anyFirst,
        ledger(),
      ),
    ]).toEqual([
      { kind: "move", to: onCard("b"), why: { kind: "left", refusal: spent } },
      {
        kind: "move",
        to: onCard("b"),
        why: { kind: "left", refusal: tooMany },
      },
    ]);
  });

  test("a start may take a card no arrow reaches, after the reached ones, but a refusal while running follows arrows only, never onto it", () => {
    const joinedToB = lined([
      { from: id("s"), on: "any-refusal", to: id("b") },
    ]);
    const alone = lined([]);
    expect(orderOf(joinedToB, null)).toEqual([
      onCard("s"),
      onCard("b"),
      onCard("c"),
    ]);
    expect([
      decide(
        standing,
        refused,
        joinedToB,
        ledger(until("s", "five_hour", noon)),
      ),
      decide(standing, refused, alone, ledger(until("s", "five_hour", noon))),
    ]).toEqual([
      { kind: "move", to: onCard("b"), why: { kind: "left", refusal: spent } },
      toNoon,
    ]);
  });

  test("a Tendy on a card no arrow reaches, while every reached card is listed for another machine, stays on every event unless its own card is refused, and then holds until it frees", () => {
    const model = (name: string) =>
      ({ kind: "model", model: ModelId.spelled(name) }) as const;
    const serving = (name: string, serves: readonly string[]) => ({
      ...card(name),
      serves: serves.map(model),
    });
    const elsewhere = walkOfPair(
      {
        accounts: {
          kind: "accounts",
          name: LadderName.spelled("drawn"),
          applies: { kind: "everything" },
          start: id("s"),
          cards: [
            serving("s", ["big", "small"]),
            serving("b", ["big", "small"]),
            serving("c", ["small"]),
          ],
          lines: [{ from: id("s"), on: "any-refusal", to: id("b") }],
        },
        models: {
          kind: "models",
          name: LadderName.spelled("drawn"),
          applies: { kind: "everything" },
          start: id("big"),
          cards: ["big", "small"].map((name) => ({
            id: id(name),
            target: model(name),
            effort: null,
            at: { x: 0, y: 0 },
          })),
          lines: [],
        },
      },
      ANYTHING,
      (account) => sameAccount(account, accountOf(onCard("c"))),
    );
    const onC = route(CLAUDE, home("c"), "small");
    const wanting = (name: string, locked: boolean) => ({
      map: LadderName.spelled("drawn"),
      target: model(name),
      effort: null,
      locked,
    });
    const at = (
      wanted: Standing["wanted"],
      startedHere: boolean,
    ): Standing => ({ route: onC, wanted, startedHere, warnedOff: null });
    const spentC = ledger(until("c", "five_hour", noon));
    const tooMany: ModelRefusal = { kind: "rate-limited", resets: null };
    const stay = { kind: "stay" };
    const cases: readonly (readonly [string, unknown, unknown])[] = [
      [
        "refused, its card spent",
        decide(at(null, true), refused, elsewhere, spentC),
        toNoon,
      ],
      [
        "refused, its card left free",
        decide(
          at(null, true),
          { kind: "refused", refusal: tooMany },
          elsewhere,
          ledger(),
        ),
        stay,
      ],
      [
        "a wake, its card spent",
        decide({ ...at(null, true) }, { kind: "wake" }, elsewhere, spentC),
        toNoon,
      ],
      [
        "a restore on idle",
        decide(at(null, false), { kind: "idle" }, elsewhere, ledger()),
        stay,
      ],
      [
        "a restore on a wake",
        decide(at(null, false), { kind: "wake" }, elsewhere, ledger()),
        stay,
      ],
      [
        "a warning",
        decide(at(null, true), { kind: "warned" }, elsewhere, ledger()),
        stay,
      ],
      [
        "a pin or an unpin",
        decide(at(null, true), { kind: "pinned" }, elsewhere, ledger()),
        stay,
      ],
      [
        "a pin, its card spent",
        decide(at(null, true), { kind: "pinned" }, elsewhere, spentC),
        toNoon,
      ],
      [
        "a model change it serves",
        decide(
          at(wanting("small", true), false),
          { kind: "pinned" },
          elsewhere,
          ledger(),
        ),
        stay,
      ],
      [
        "a wanted model it cannot run, pinned",
        decide(
          at(wanting("big", true), false),
          { kind: "pinned" },
          elsewhere,
          ledger(),
        ),
        { kind: "hold", until: null },
      ],
      [
        "a wanted model it cannot run, idle",
        decide(
          at(wanting("big", true), false),
          { kind: "idle" },
          elsewhere,
          ledger(),
        ),
        stay,
      ],
      [
        "a wanted model it cannot run, refused",
        decide(at(wanting("big", true), false), refused, elsewhere, spentC),
        toNoon,
      ],
    ];
    expect(cases.map(([event, got]) => [event, got])).toEqual(
      cases.map(([event, , want]) => [event, want]),
    );
  });

  test("Usage limit reached catches a usage limit no line on its own window catches, and Any refusal catches what no other line does", () => {
    const fallbacks = lined([
      { from: id("s"), on: "any-refusal", to: id("b") },
      { from: id("s"), on: "usage", to: id("c") },
    ]);
    const tooMany: ModelRefusal = { kind: "rate-limited", resets: null };
    expect([
      decide(
        standing,
        refused,
        fallbacks,
        ledger(until("s", "five_hour", noon)),
      ),
      decide(
        standing,
        { kind: "refused", refusal: tooMany },
        fallbacks,
        ledger(),
      ),
    ]).toEqual([
      { kind: "move", to: onCard("c"), why: { kind: "left", refusal: spent } },
      {
        kind: "move",
        to: onCard("b"),
        why: { kind: "left", refusal: tooMany },
      },
    ]);
  });
});

describe("a ladder with two rungs on one account", () => {
  test("is one card serving both models: a usage limit on it moves to the next account, not to the other model (rungs of one account no longer change model within it)", () => {
    const elm = route(CLAUDE, home("one"), "elm");
    const oak = route(CLAUDE, home("one"), "oak");
    expect(
      decide(
        { route: oak, wanted: null, startedHere: true, warnedOff: null },
        refused,
        walk([oak, third, elm], true),
        ledger(spentUntil(oak, "2026-01-05T10:00:00.000Z")),
      ),
    ).toEqual({
      kind: "move",
      to: third,
      why: { kind: "left", refusal: spent },
    });
  });
});

describe("which maps a Tendy gets", () => {
  const builder = RoleId.spelled("builder");
  const garden = TendyId.spelled("garden");
  const home = TendyId.spelled("home");
  const named = (
    name: string,
    applies: Pair["accounts"]["applies"],
  ): Pair["accounts"] => ({
    ...pairOf(ladderOf([first], true)).accounts,
    name: LadderName.spelled(name),
    applies,
  });
  const maps = [
    named("everything", { kind: "everything" }),
    named("home", { kind: "gardens", gardens: [home] }),
    named("garden", { kind: "gardens", gardens: [garden] }),
    named("builders", { kind: "roles", roles: [builder] }),
  ];
  const gets = (
    role: RoleId,
    around: readonly TendyId[],
    fence: Fence,
  ): string | null =>
    servingOfPairs(maps, role, around, fence).accounts?.name ?? null;

  test("a map for its role wins wherever it is kept, then the nearest garden's around it, then the one for everything", () => {
    expect([
      gets(builder, [garden, home], ANYTHING),
      gets(RoleId.spelled("fixer"), [garden, home], ANYTHING),
      gets(
        RoleId.spelled("fixer"),
        [TendyId.spelled("sibling"), home],
        ANYTHING,
      ),
      gets(RoleId.spelled("fixer"), [TendyId.spelled("elsewhere")], ANYTHING),
    ]).toEqual(["builders", "garden", "home", "everything"]);
  });

  test("a garden's map whose cards the role's fence crosses is passed over, as a map for everything is", () => {
    const onPi = {
      ...pairOf(ladderOf([third], true)).accounts,
      name: LadderName.spelled("pi-only"),
      applies: { kind: "everything" } as const,
    };
    expect(
      servingOfPairs(
        [named("garden", { kind: "gardens", gardens: [garden] }), onPi],
        RoleId.spelled("fixer"),
        [garden],
        { ...ANYTHING, programs: [PI] },
      ).accounts?.name,
    ).toBe(LadderName.spelled("pi-only"));
  });

  test("a map for everything whose cards the role's fence crosses is passed over", () => {
    expect(
      gets(RoleId.spelled("fixer"), [TendyId.spelled("elsewhere")], {
        ...ANYTHING,
        programs: [PI],
      }),
    ).toBeNull();
  });
});

describe("one map across two machines", () => {
  const mac = ProgramName.spelled("claude-code");
  const box = ProgramName.spelled("claude-code-box");
  const piBox = ProgramName.spelled("pi-box");
  const id = (name: string) => CardId.spelled(name);
  const on = (
    name: string,
    program: ProgramName,
    credential: Credential,
  ): AccountCard => ({
    id: id(name),
    program,
    credential,
    serves: [{ kind: "default" }],
    restore: true,
    at: { x: 0, y: 0 },
  });
  const cards = [
    on("m", mac, home("first")),
    on("b1", box, home("first")),
    on("b2", box, home("second")),
    on("b3", piBox, tag("first")),
  ];
  const routeOf = (name: string): Route => {
    const found = cards.find((one) => one.id === id(name))!;
    return {
      program: found.program,
      credential: found.credential,
      model: null,
      effort: null,
    };
  };
  const chain = [
    { from: id("b1"), on: "any-refusal", to: id("b2") },
    { from: id("b2"), on: "any-refusal", to: id("b3") },
  ] as const;
  const across = { from: id("m"), on: "any-refusal", to: id("b1") } as const;
  const mapWith = (lines: Pair["accounts"]["lines"]): Pair => ({
    accounts: {
      kind: "accounts",
      name: LadderName.spelled("both"),
      applies: { kind: "everything" },
      start: id("m"),
      cards,
      lines,
    },
    models: {
      kind: "models",
      name: LadderName.spelled("both"),
      applies: { kind: "everything" },
      start: null,
      cards: [],
      lines: [],
    },
  });
  const onBoxRuns = (card: AccountCard): boolean => card.program !== mac;
  const onMacRuns = (card: AccountCard): boolean => card.program === mac;
  const machineWalk = (
    pair: Pair,
    runsHere: (card: AccountCard) => boolean,
  ): Walk => onMachine(walkOfPair(pair, ANYTHING, everywhere), runsHere);
  const noon = "2026-01-05T12:00:00.000Z";
  const toNoon = { kind: "hold", until: { at: noon, end: "known" } };
  const spentAt = (name: string): Mark => ({
    account: accountOf(routeOf(name)),
    window: WindowName.spelled("five_hour"),
    until: noon,
    end: "known",
    reason: null,
  });
  const maps = [
    ["with no line from the mac's card", mapWith(chain)],
    [
      "with a line from the mac's card to the box's chain",
      mapWith([...chain, across]),
    ],
  ] as const;

  for (const [named, pair] of maps) {
    test(`on the box, ${named}: the first route is the box's first card, a refusal walks the box's chain, and a freed earlier account takes the Tendy back unless it still runs where it started`, () => {
      const walked = machineWalk(pair, onBoxRuns);
      expect(orderOf(walked, null)[0]).toEqual(routeOf("b1"));
      expect(
        decide(
          { route: routeOf("b1"), ...moved, startedHere: true },
          refused,
          walked,
          ledger(spentAt("b1")),
        ),
      ).toEqual({
        kind: "move",
        to: routeOf("b2"),
        why: { kind: "left", refusal: spent },
      });
      expect(
        decide(
          { route: routeOf("b2"), ...moved },
          refused,
          walked,
          ledger(spentAt("b1"), spentAt("b2")),
        ),
      ).toEqual({
        kind: "move",
        to: routeOf("b3"),
        why: { kind: "left", refusal: spent },
      });
      expect(
        decide(
          { route: routeOf("b2"), ...moved },
          { kind: "idle" },
          walked,
          ledger(),
        ),
      ).toEqual({ kind: "move", to: routeOf("b1"), why: { kind: "freed" } });
      expect(
        decide(
          { route: routeOf("b3"), ...moved },
          { kind: "wake" },
          walked,
          ledger(),
        ),
      ).toEqual({ kind: "move", to: routeOf("b1"), why: { kind: "freed" } });
      expect(
        decide(
          { route: routeOf("b2"), ...moved, startedHere: true },
          { kind: "idle" },
          walked,
          ledger(),
        ),
      ).toEqual({ kind: "stay" });
    });

    test(`on the mac, ${named}: nothing of the box's is chosen, and a refusal with no other card here holds`, () => {
      const walked = machineWalk(pair, onMacRuns);
      expect(orderOf(walked, null)).toEqual([routeOf("m")]);
      expect(
        decide(
          { route: routeOf("m"), ...moved, startedHere: true },
          refused,
          walked,
          ledger(spentAt("m")),
        ),
      ).toEqual(toNoon);
      expect(
        decide(
          { route: routeOf("m"), ...moved },
          { kind: "idle" },
          walked,
          ledger(),
        ),
      ).toEqual({ kind: "stay" });
    });
  }

  test("on the box, a path through the mac's card is nothing: a refusal does not reach past it, and an earlier account is not taken back through it", () => {
    const through = machineWalk(
      mapWith([
        { from: id("b1"), on: "any-refusal", to: id("b2") },
        { from: id("b2"), on: "any-refusal", to: id("m") },
        { from: id("m"), on: "any-refusal", to: id("b3") },
      ]),
      onBoxRuns,
    );
    expect(
      decide(
        { route: routeOf("b2"), ...moved, startedHere: true },
        refused,
        through,
        ledger(spentAt("b2")),
      ),
    ).toEqual(toNoon);
    const back = machineWalk(
      mapWith([
        { from: id("b1"), on: "any-refusal", to: id("m") },
        { from: id("m"), on: "any-refusal", to: id("b2") },
      ]),
      onBoxRuns,
    );
    expect(
      decide(
        { route: routeOf("b2"), ...moved },
        { kind: "idle" },
        back,
        ledger(),
      ),
    ).toEqual({ kind: "stay" });
  });

  test("on the box, when the map's start runs on the mac and its program is turned off there, the walk still starts on the box's first card, goes back along the box's chain, and the line from the mac's card is not followed", () => {
    const machineOf = (name: string): MachineId =>
      parseMachineId(name) as MachineId;
    const entries = entriesIn([
      {
        name: mac,
        kind: "claude-code",
        machine: "mac",
        executable: "/opt/claude",
        on: false,
      },
      {
        name: box,
        kind: "claude-code",
        machine: "box",
        executable: "/opt/claude",
        on: true,
      },
      {
        name: piBox,
        kind: "pi",
        machine: "box",
        executable: "/opt/pi",
        on: true,
      },
    ]);
    const runsOnBox = (card: AccountCard): boolean =>
      chosenEntry(
        entries,
        {
          machine: machineOf("box"),
          words: (one) => one,
          called: (kind) => kind,
        },
        card.program,
      ).kind !== "elsewhere";
    const walked = machineWalk(
      mapWith([
        { from: id("b2"), on: "any-refusal", to: id("b3") },
        { from: id("m"), on: "any-refusal", to: id("b2") },
        { from: id("b1"), on: "any-refusal", to: id("m") },
      ]),
      runsOnBox,
    );
    expect(walked.accounts.start).toEqual(id("b1"));
    expect(orderOf(walked, null)[0]).toEqual(routeOf("b1"));
    expect(
      decide(
        { route: routeOf("b1"), ...moved, startedHere: true },
        refused,
        walked,
        ledger(spentAt("b1")),
      ),
    ).toEqual(toNoon);
    const chained = machineWalk(mapWith([...chain, across]), runsOnBox);
    expect(
      decide(
        { route: routeOf("b2"), ...moved },
        { kind: "idle" },
        chained,
        ledger(),
      ),
    ).toEqual({ kind: "move", to: routeOf("b1"), why: { kind: "freed" } });
  });
});

describe("the model an account runs", () => {
  const id = (name: string) => CardId.spelled(name);
  const model = (name: string) =>
    ({ kind: "model", model: ModelId.spelled(name) }) as const;
  const modelCard = (name: string) => ({
    id: id(name.replace("/", "-")),
    target: model(name),
    effort: null,
    at: { x: 0, y: 0 },
  });
  const ccAccount: AccountCard = {
    id: id("cc"),
    program: CLAUDE,
    credential: home("first"),
    serves: [model("big")],
    restore: true,
    at: { x: 0, y: 0 },
  };
  const piAccount: AccountCard = {
    id: id("pi"),
    program: PI,
    credential: tag("first"),
    serves: [model("lab/deep"), model("lab/safe")],
    restore: true,
    at: { x: 0, y: 0 },
  };
  const pair: Pair = {
    accounts: {
      kind: "accounts",
      name: LadderName.spelled("both"),
      applies: { kind: "everything" },
      start: id("cc"),
      cards: [ccAccount, piAccount],
      lines: [{ from: id("cc"), on: "any-refusal", to: id("pi") }],
    },
    models: {
      kind: "models",
      name: LadderName.spelled("both"),
      applies: { kind: "everything" },
      start: id("big"),
      cards: [modelCard("big"), modelCard("lab/deep"), modelCard("lab/safe")],
      lines: [{ from: id("big"), on: "security-blocker", to: id("lab-safe") }],
    },
  };
  const walked = walkOfPair(pair, ANYTHING, everywhere);
  const onCc = route(CLAUDE, home("first"), "big");
  const onDeep = route(PI, tag("first"), "lab/deep");
  const onSafe = route(PI, tag("first"), "lab/safe");

  test("with the Models map starting on a Claude Code model, a Pi account runs Pi's first model in the map's order, not the security model; the Claude Code account runs the start", () => {
    expect(orderOf(walked, null)).toEqual([onCc, onDeep]);
  });

  test("a Pi account runs the security model only after a security block", () => {
    const contentRefused: ModelRefusal = { kind: "content-refused" };
    expect(
      decide(
        { route: onCc, ...moved, startedHere: true },
        { kind: "refused", refusal: contentRefused },
        walked,
        ledger(),
      ),
    ).toEqual({
      kind: "move",
      to: onSafe,
      why: { kind: "left", refusal: contentRefused },
    });
    const locked = {
      map: LadderName.spelled("both"),
      target: model("lab/safe"),
      effort: null,
      locked: true,
    };
    expect(orderOf(walked, locked)).toEqual([onSafe]);
  });

  test("with two security lines, a security block keeps a free account and moves it to the model the Fallbacks page says, and only a spent one hands the Tendy to another account", () => {
    const contentRefused: ModelRefusal = { kind: "content-refused" };
    const first: AccountCard = {
      id: id("first"),
      program: CLAUDE,
      credential: home("first"),
      serves: [model("big"), model("safe2")],
      restore: true,
      at: { x: 0, y: 0 },
    };
    const second: AccountCard = {
      id: id("second"),
      program: PI,
      credential: tag("second"),
      serves: [model("safe1")],
      restore: true,
      at: { x: 0, y: 0 },
    };
    const twoLines: Pair = {
      accounts: {
        kind: "accounts",
        name: LadderName.spelled("both"),
        applies: { kind: "everything" },
        start: id("first"),
        cards: [first, second],
        lines: [{ from: id("first"), on: "any-refusal", to: id("second") }],
      },
      models: {
        kind: "models",
        name: LadderName.spelled("both"),
        applies: { kind: "everything" },
        start: id("big"),
        cards: [modelCard("big"), modelCard("safe1"), modelCard("safe2")],
        lines: [
          { from: id("big"), on: "security-blocker", to: id("safe1") },
          { from: id("big"), on: "security-blocker", to: id("safe2") },
        ],
      },
    };
    const onBig = route(CLAUDE, home("first"), "big");
    const blocked = { kind: "refused", refusal: contentRefused } as const;
    const walkedTwo = walkOfPair(twoLines, ANYTHING, everywhere);
    expect(
      securityMoveOf(twoLines.models, first.serves, id("big"), () => true)?.id,
    ).toEqual(id("safe2"));
    expect(
      decide(
        { route: onBig, ...moved, startedHere: true },
        blocked,
        walkedTwo,
        ledger(),
      ),
    ).toEqual({
      kind: "move",
      to: route(CLAUDE, home("first"), "safe2"),
      why: { kind: "left", refusal: contentRefused },
    });
    expect(
      decide(
        { route: onBig, ...moved, startedHere: true },
        blocked,
        walkedTwo,
        ledger(spentUntil(onBig, "2026-01-05T10:00:00.000Z")),
      ),
    ).toEqual({
      kind: "move",
      to: route(PI, tag("second"), "safe1"),
      why: { kind: "left", refusal: contentRefused },
    });
  });
});
