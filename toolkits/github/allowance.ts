import { stampOf, type World } from "tend";

const FIRST_REST_MS = 5 * 60_000;
const LONGEST_BLIND_REST_MS = 30 * 60_000;
const WINDOW_MS = 60 * 60_000;

/** How many calls of a whole window Tend's own looks leave for what a person or a Tendy asks for: fewer as its reset comes near. */
export const KEPT_FOR_ASKED = 1_000;

// GitHub names one window's reset a second apart from one answer to the next.
const ONE_RESET_MS = 60_000;

/** GitHub's word for an allowance, or every call where GitHub asked Tend to slow down as a whole. */
export type Allowance = string;

export const GRAPHQL_ALLOWANCE: Allowance = "graphql";
export const REST_ALLOWANCE: Allowance = "core";
const EVERY_CALL: Allowance = "every call";

/** What GitHub said is left, and when that is whole again. It keeps more than one of these for a login. */
export type Window = { readonly remaining: number; readonly resetAt: number };

export type Rest = { readonly until: string; readonly why: string };

type Resting = {
  readonly until: number;
  readonly why: string;
  /** The reset GitHub named for it, or null for a rest of Tend's own guess. */
  readonly resetAt: number | null;
};

type Held = {
  readonly rest: Resting | null;
  readonly windows: readonly Window[];
  readonly blind: number;
};

const FRESH: Held = { rest: null, windows: [], blind: 0 };

/** Who asks: a person or a Tendy, or Tend by its own clock. */
export type Asking = "asked" | "look";

export type Allowances = {
  rest(of: Allowance, asking: Asking, now: number): Rest | null;
  answered(of: Allowance, window: Window | null, now: number): void;
  spent(of: Allowance, window: Window | null, now: number): Rest;
  slowed(until: number | null, now: number): Rest;
};

const NAMES: { readonly [allowance: Allowance]: string } = {
  [GRAPHQL_ALLOWANCE]: "GraphQL",
  [REST_ALLOWANCE]: "REST",
};

const named = (of: Allowance): string =>
  `GitHub's ${NAMES[of] ?? of} allowance`;

const ranOut = (of: Allowance): string =>
  of === EVERY_CALL ? "GitHub asked Tend to slow down" : `${named(of)} ran out`;

const unnamed = (of: Allowance): string =>
  of === EVERY_CALL
    ? `${ranOut(of)}, and did not say for how long`
    : `${ranOut(of)}, and GitHub did not say when it is back`;

const sameWindow = (one: number, other: number): boolean =>
  Math.abs(one - other) < ONE_RESET_MS;

// A window that follows another ends a whole one after it, so one that ends sooner stands beside it.
const follows = (next: number, last: number): boolean =>
  next - last >= WINDOW_MS - ONE_RESET_MS;

/** Every window GitHub named, with those whose reset came lately: they are whole again, though no call has said so. */
const withWindow = (
  windows: readonly Window[],
  window: Window | null,
  now: number,
): readonly Window[] => [
  ...windows.filter(
    ({ resetAt }) =>
      resetAt > now - WINDOW_MS &&
      (window === null ||
        !(
          sameWindow(resetAt, window.resetAt) ||
          follows(window.resetAt, resetAt)
        )),
  ),
  ...(window === null || window.resetAt <= now ? [] : [window]),
];

const least = (windows: readonly Window[], now: number): Window | null =>
  windows
    .filter((one) => one.resetAt > now)
    .reduce<Window | null>(
      (low, one) => (low === null || one.remaining < low.remaining ? one : low),
      null,
    );

const shown = ({ until, why }: Resting): Rest => ({
  until: stampOf(until),
  why,
});

const saving = (of: Allowance, held: Held, now: number): Resting | null => {
  const low = least(held.windows, now);
  if (low === null) return null;
  const kept = ((low.resetAt - now) / WINDOW_MS) * KEPT_FOR_ASKED;
  // It may end sooner, but every call asked for moves that. The reset is the one time that holds.
  return low.remaining >= kept
    ? null
    : {
        until: low.resetAt,
        why: `Only ${low.remaining} calls of ${named(of)} are left, kept for what is asked of Tend`,
        resetAt: low.resetAt,
      };
};

const allowances = (): Allowances => {
  const all = new Map<Allowance, Held>();
  const at = (of: Allowance): Held => all.get(of) ?? FRESH;

  const standing = (of: Allowance, now: number): Resting | null => {
    const { rest } = at(of);
    return rest !== null && rest.until > now ? rest : null;
  };

  const goesOnElsewhere = (of: Allowance, rest: Resting, now: number) => {
    const { resetAt } = rest;
    return (
      resetAt !== null &&
      at(of).windows.some(
        (one) =>
          (one.resetAt <= now || one.remaining > 0) &&
          !sameWindow(one.resetAt, resetAt) &&
          !follows(resetAt, one.resetAt),
      )
    );
  };

  const refused = (
    of: Allowance,
    windows: readonly Window[],
    reset: number | null,
    now: number,
  ): Rest => {
    const rests = standing(of, now);
    // A named rest stands until its own reset, however late a second window or an unnamed refusal would have it end.
    if (
      rests !== null &&
      (reset === null || (rests.resetAt !== null && rests.until <= reset))
    ) {
      all.set(of, { ...at(of), windows });
      return shown(rests);
    }
    const blind = reset === null ? at(of).blind + 1 : at(of).blind;
    const rest: Resting =
      reset === null
        ? {
            until:
              now +
              Math.min(FIRST_REST_MS * 2 ** (blind - 1), LONGEST_BLIND_REST_MS),
            why: unnamed(of),
            resetAt: null,
          }
        : {
            until: Math.min(reset, now + WINDOW_MS),
            why: ranOut(of),
            resetAt: reset,
          };
    all.set(of, { rest, windows, blind });
    return shown(rest);
  };

  return {
    rest: (of, asking, now) => {
      const every = standing(EVERY_CALL, now);
      if (every !== null) return shown(every);
      const rest = standing(of, now);
      if (
        rest !== null &&
        (asking === "look" || !goesOnElsewhere(of, rest, now))
      )
        return shown(rest);
      const saves = asking === "look" ? saving(of, at(of), now) : null;
      return saves === null ? null : shown(saves);
    },
    answered: (of, window, now) => {
      for (const one of [EVERY_CALL, of])
        if (standing(one, now) === null) all.set(one, { ...at(one), blind: 0 });
      const windows = withWindow(at(of).windows, window, now);
      all.set(of, { ...at(of), windows });
      if (window !== null && window.remaining === 0 && window.resetAt > now)
        refused(of, windows, window.resetAt, now);
    },
    spent: (of, window, now) => {
      const windows = withWindow(at(of).windows, window, now);
      const nearlySpent = [window, least(windows, now)].find(
        (one) =>
          one !== null && one.resetAt > now && one.remaining < KEPT_FOR_ASKED,
      );
      return refused(of, windows, nearlySpent?.resetAt ?? null, now);
    },
    slowed: (until, now) => refused(EVERY_CALL, [], until, now),
  };
};

/** One login on one machine: its allowances are GitHub's for it, whichever toolkit, garden or Tendy calls. */
export type Login = {
  readonly allowances: Allowances;
  /** Told what each write named, a path or GitHub's ids, once it was sent: what was read before it is old. */
  readonly onWrite: ((named: readonly string[]) => void)[];
};

type Logins = { readonly known: Map<string, Login>; last: Login | null };

const logins = new WeakMap<World, Logins>();

/** The one the machine is signed in as, and the one before it, whose last calls may still be out. */
const LOGINS_KEPT = 2;

export const loginOf = (world: World, token: string): Login => {
  const all = logins.get(world) ?? { known: new Map(), last: null };
  logins.set(world, all);
  const login = all.known.get(token) ?? {
    allowances: allowances(),
    onWrite: [],
  };
  all.known.delete(token);
  all.known.set(token, login);
  for (const old of [...all.known.keys()].slice(0, -LOGINS_KEPT))
    all.known.delete(old);
  all.last = login;
  return login;
};

export const lastLogin = (world: World): Login | null =>
  logins.get(world)?.last ?? null;

/** The rest whoever asks keeps now, in either allowance they read with, or null while GitHub answers. */
export const restingNow = (world: World, asking: Asking): Rest | null => {
  const login = lastLogin(world);
  if (login === null) return null;
  const now = world.clock.now();
  return (
    login.allowances.rest(GRAPHQL_ALLOWANCE, asking, now) ??
    login.allowances.rest(REST_ALLOWANCE, asking, now)
  );
};
