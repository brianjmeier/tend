import { describe, expect, test } from "bun:test";
import {
  keptFallbacksOf,
  LadderName,
  ModelId,
  pairOfLadder,
  ProgramName,
  type At,
} from "../../../../packages/protocol/src/index";
import {
  CredentialName,
  sameRoute,
  WindowName,
  type Credential,
  type ModelRefusal,
  type Route,
} from "../../../../packages/programs/src/index";
import { seededRandom } from "../../../../packages/world/src/fake";
import type { Random } from "../../../../packages/world/src/index";
import {
  accountOf,
  sameAccount,
  type Account,
  type Ledger,
  type Mark,
} from "./ledger";
import {
  ANYTHING,
  decide,
  pairOf,
  pairIn,
  walkOf,
  type Decision,
  type Fence,
  type Ladder,
  type Pair,
  type RoutingEvent,
  type Standing,
} from "./routing";
import { credential as credentialCodec } from "./ladders";
import { decideOnLadder, ladderWalkOf } from "./test-support/ladder-oracle";

const NOW_MS = Date.parse("2026-01-05T09:00:00.000Z");
const CASES = 5_000;
const SEED = 20261127n;
const SEEDS: bigint[] = [SEED, SEED + 2n, SEED + 3n, SEED + 4n];

const CLAUDE = ProgramName.spelled("claude-code");
const PI = ProgramName.spelled("pi");
const CREDENTIALS: readonly (readonly [ProgramName, Credential])[] = [
  [CLAUDE, { kind: "home", name: CredentialName.spelled("one") }],
  [CLAUDE, { kind: "home", name: CredentialName.spelled("two") }],
  [CLAUDE, { kind: "own" }],
  [PI, { kind: "tag", name: CredentialName.spelled("three") }],
  [PI, { kind: "own" }],
];
const MODELS: readonly (ModelId | null)[] = [
  null,
  ModelId.spelled("big"),
  ModelId.spelled("acme/large"),
];
const CAREFUL = ModelId.spelled("careful");

type Draw = {
  readonly below: (n: number) => number;
  readonly pick: <T>(from: readonly T[]) => T;
  readonly coin: () => boolean;
};

const drawing = (random: Random): Draw => {
  const bytes = new Uint8Array(4);
  const view = new DataView(bytes.buffer);
  const below = (n: number): number => {
    random.fill(bytes);
    return view.getUint32(0, true) % n;
  };
  return {
    below,
    pick: (from) => from[below(from.length)]!,
    coin: () => below(2) === 0,
  };
};

const routeOf = (draw: Draw): Route => {
  const [program, credential] = draw.pick(CREDENTIALS);
  return { program, credential, model: draw.pick(MODELS), effort: null };
};

const refusalOf = (
  draw: Draw,
  rungs: readonly Route[],
): Ladder["onRefusal"] => {
  if (draw.below(3) === 0) return null;
  const program = draw.pick([CLAUDE, PI]);
  const bare = rungs.every((rung) => rung.program === program) && draw.coin();
  const credential = bare
    ? null
    : draw.pick(CREDENTIALS.filter(([owner]) => owner === program))[1];
  return {
    program,
    credential,
    model: draw.pick([CAREFUL, null]),
    effort: null,
    back: draw.pick(["nextMessage", "stay"] as const),
  };
};

const ladderDrawn = (draw: Draw): Ladder => {
  const rungs = Array.from({ length: 1 + draw.below(5) }, () => routeOf(draw));
  return {
    name: LadderName.spelled("main"),
    rungs,
    onWarning: draw.pick(["stay", "handOff"] as const),
    returnOnReset: draw.coin(),
    onRefusal: refusalOf(draw, rungs),
    serves: [],
  };
};

const exact = (ladder: Ladder): boolean =>
  pairOfLadder(ladder, sameRoute).inexact === null;

const ladderOf = (draw: Draw): Ladder => {
  const drawn = ladderDrawn(draw);
  return exact(drawn) ? drawn : ladderOf(draw);
};

const routed = (decision: Decision): unknown =>
  decision.kind === "move"
    ? { kind: "move", to: decision.to, why: decision.why }
    : decision;

const STAMPS = new Map<number, At>();
const stamp = (offsetMinutes: number): At => {
  let kept = STAMPS.get(offsetMinutes);
  if (kept === undefined) {
    kept = new Date(NOW_MS + offsetMinutes * 60_000).toISOString() as At;
    STAMPS.set(offsetMinutes, kept);
  }
  return kept;
};

const sameDecision = (
  was: ReturnType<typeof decideOnLadder>,
  now: Decision,
): boolean => {
  if (was.kind !== now.kind) return false;
  if (was.kind === "stay" && now.kind === "stay") return true;
  if (was.kind === "hold" && now.kind === "hold") {
    return (
      was.until === now.until ||
      (was.until !== null &&
        now.until !== null &&
        was.until.at === now.until.at &&
        was.until.end === now.until.end)
    );
  }
  if (was.kind === "move" && now.kind === "move") {
    return (
      sameRoute(was.to, now.to) &&
      was.why.kind === now.why.kind &&
      JSON.stringify(was.why) === JSON.stringify(now.why)
    );
  }
  return JSON.stringify(was) === JSON.stringify(routed(now));
};

const ledgerOf = (draw: Draw): Ledger => {
  const marks: Mark[] = CREDENTIALS.flatMap(([program, credential]) => {
    const roll = draw.below(4);
    if (roll === 0) return [];
    const until = roll === 1 ? null : stamp(draw.pick([-30, 20, 90, 600]));
    return [
      {
        account: { program, credential },
        window: WindowName.spelled("five_hour"),
        until,
        end: "known",
        reason: null,
      },
    ];
  });
  return { at: stamp(0), marks };
};

const REFUSALS: readonly ModelRefusal[] = [
  {
    kind: "spent",
    window: WindowName.spelled("five_hour"),
    resets: null,
    reason: null,
  },
  { kind: "spend-limit" },
  { kind: "rate-limited", resets: null },
  { kind: "overloaded" },
  { kind: "server-error" },
  { kind: "signed-out" },
  { kind: "content-refused" },
];

const eventOf = (draw: Draw): RoutingEvent => {
  const roll = draw.below(REFUSALS.length + 4);
  if (roll < REFUSALS.length)
    return { kind: "refused", refusal: REFUSALS[roll]! };
  return draw.pick<RoutingEvent>([
    { kind: "warned" },
    { kind: "wake" },
    { kind: "idle" },
    { kind: "pinned" },
  ]);
};

const standingOf = (draw: Draw, ladder: Ladder): Standing => {
  const rung = draw.pick(ladder.rungs);
  const refusal = ladder.onRefusal;
  const choices: readonly Route[] = [
    rung,
    { ...rung, model: draw.pick(MODELS) },
    routeOf(draw),
    ...(refusal === null
      ? []
      : [
          {
            program: refusal.program,
            credential: refusal.credential ?? rung.credential,
            model: refusal.model,
            effort: refusal.effort,
          },
        ]),
  ];
  const warnedOff = draw.coin() ? null : accountOf(routeOf(draw));
  return {
    route: draw.pick(choices),
    wanted: null,
    startedHere: draw.coin(),
    warnedOff,
  };
};

const fenceOf = (draw: Draw): Fence =>
  draw.pick<Fence>([
    ANYTHING,
    ANYTHING,
    { ...ANYTHING, denyProviders: ["acme"] },
    { ...ANYTHING, kinds: [{ program: PI, kinds: ["tag"] }] },
  ]);

const hasOf = (draw: Draw): ((account: Account) => boolean) => {
  const missing = CREDENTIALS.filter(
    ([, credential]) => credential.kind !== "own" && draw.below(4) === 0,
  ).map(([program, credential]) => ({ program, credential }));
  return (account) => !missing.some((one) => sameAccount(one, account));
};

const keptRead = keptFallbacksOf(credentialCodec, sameRoute, String);
const fromKept = (item: unknown): Pair => {
  const read = keptRead(item);
  if (read.kind === "refused") throw new Error(read.why);
  return pairIn(read.value.maps);
};

const READINGS: readonly (readonly [string, (ladder: Ladder) => Pair])[] = [
  [
    "a ladder of its own accounts and no refusal route, walked as an Accounts map and a Models map",
    pairOf,
  ],
  ["the same ladder as kept, read as the two maps", fromKept],
];

describe.each(READINGS)(
  "%s, every standing held, as 0.1.7 read every wake",
  (_, read) => {
    test.each(SEEDS)(
      `seeded with %p, decides as 0.1.7's walk did with corrections for wakes at reset and pins on spent accounts, on ${CASES} cases; set aside, as changed on purpose: a Tendy on no rung's account that is warned, which 0.1.7 moved to the first free rung on a hand-off ladder and the map keeps where it is, or refused for its request, where 0.1.7 invented a route; and one standing on a route its fence or machine no longer allows`,
      (seed) => {
        const draw = drawing(seededRandom(seed));
        const differ: unknown[] = [];
        for (let at = 0; at < CASES && differ.length === 0; at += 1) {
          const ladder = ladderOf(draw);
          const fence = fenceOf(draw);
          const has = hasOf(draw);
          const standing = standingOf(draw, ladder);
          const event = eventOf(draw);
          const ledger = ledgerOf(draw);
          const old = ladderWalkOf(ladder, fence, has);
          const offLadder = !old.rungs.some((rung) =>
            sameAccount(accountOf(rung), accountOf(standing.route)),
          );
          const walk = walkOf(read(ladder), fence, has, () => null);
          const unusable =
            walk.accounts.cards.some(
              (card) =>
                !card.usable && sameAccount(card, accountOf(standing.route)),
            ) ||
            old.rungs.every(
              (rung) =>
                !sameAccount(accountOf(rung), accountOf(standing.route)),
            ) !== offLadder;
          const aside =
            unusable ||
            (offLadder &&
              (event.kind === "warned" ||
                (event.kind === "refused" &&
                  event.refusal.kind === "content-refused")));
          const was = decideOnLadder(standing, event, old, ledger);
          const decided = decide(standing, event, walk, ledger);
          if (!aside && !sameDecision(was, decided))
            differ.push({
              at,
              ladder,
              fence,
              standing,
              event,
              ledger,
              was,
              now: routed(decided),
            });
        }
        expect(differ).toEqual([]);
      },
    );
  },
);

const stillWarnedOff = (off: Account | null, to: Route): Account | null =>
  off !== null && sameAccount(off, accountOf(to)) ? null : off;

const STEPS = 12;
const WALKS = 750;
const WALK_SEEDS: bigint[] = [SEED + 1n, SEED + 5n, SEED + 6n, SEED + 7n];

describe("a ladder walked step by step as a fallback map, every standing held, as 0.1.7 read every wake", () => {
  test.each(WALK_SEEDS)(
    `seeded with %p, decides as 0.1.7's walk did with corrections for wakes at reset and pins on spent accounts, on each of ${STEPS} events, over ${WALKS} walks from the first rung`,
    (seed) => {
      const draw = drawing(seededRandom(seed));
      const differ: unknown[] = [];
      for (let at = 0; at < WALKS && differ.length === 0; at += 1) {
        const ladder = ladderOf(draw);
        const fence = fenceOf(draw);
        const has = hasOf(draw);
        const old = ladderWalkOf(ladder, fence, has);
        const walk = walkOf(pairOf(ladder), fence, has, () => null);
        const start = old.rungs[0];
        let standing: Standing | null =
          start === undefined
            ? null
            : {
                route: start,
                wanted: null,
                startedHere: true,
                warnedOff: null,
              };
        for (
          let step = 0;
          step < STEPS && standing !== null && differ.length === 0;
          step += 1
        ) {
          const event = eventOf(draw);
          const ledger = ledgerOf(draw);
          const was = decideOnLadder(standing, event, old, ledger);
          const decided = decide(standing, event, walk, ledger);
          if (!sameDecision(was, decided))
            differ.push({
              at,
              step,
              ladder,
              fence,
              standing,
              event,
              ledger,
              was,
              now: routed(decided),
            });
          if (was.kind === "move" && decided.kind === "move") {
            const from: Standing = standing;
            const warnedOff =
              was.why.kind === "warned"
                ? accountOf(from.route)
                : stillWarnedOff(from.warnedOff, was.to);
            standing = {
              route: was.to,
              wanted: decided.wanted,
              startedHere: false,
              warnedOff,
            };
          }
        }
      }
      expect(differ).toEqual([]);
    },
  );
});
