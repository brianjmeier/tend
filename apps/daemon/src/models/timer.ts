import type { At, TendyId } from "../../../../packages/protocol/src/index";
import type { Clock } from "../../../../packages/world/src/index";
import { sameAccount, type Account } from "./ledger";

export const RELEASED_AT_ONCE = 2;

export type Wake = "wake" | "retry" | "return";

export type Woken = { readonly tendy: TendyId; readonly wake: Wake };

export type Timer = {
  at(tendy: TendyId, wake: Wake, when: At): void;
  clear(tendy: TendyId, wake: Wake): void;
  forget(tendy: TendyId): void;
  release<T>(to: Account, move: () => Promise<T>): Promise<T>;
  stop(): void;
};

type Due = {
  readonly tendy: TendyId;
  readonly wake: Wake;
  readonly ms: number;
};

type Lane = {
  readonly to: Account;
  moving: number;
  readonly waiting: (() => void)[];
};

export const timer = (
  clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">,
  fire: (woken: readonly Woken[]) => void,
): Timer => {
  let due: Due[] = [];
  let armed: unknown = null;
  let stopped = false;
  const lanes: Lane[] = [];

  const disarm = (): void => {
    if (armed !== null) clock.clearTimeout(armed);
    armed = null;
  };

  const arm = (): void => {
    disarm();
    if (stopped || due.length === 0) return;
    const first = Math.min(...due.map((one) => one.ms));
    armed = clock.setTimeout(ring, Math.max(0, first - clock.now()));
  };

  const ring = (): void => {
    armed = null;
    const now = clock.now();
    const woken = due.filter((one) => one.ms <= now);
    due = due.filter((one) => one.ms > now);
    arm();
    if (woken.length > 0)
      fire(woken.map(({ tendy, wake }) => ({ tendy, wake })));
  };

  const without = (tendy: TendyId, wake: Wake | null): void => {
    due = due.filter(
      (one) => one.tendy !== tendy || (wake !== null && one.wake !== wake),
    );
  };

  const laneOf = (to: Account): Lane => {
    const found = lanes.find((lane) => sameAccount(lane.to, to)) ?? null;
    if (found !== null) return found;
    const made: Lane = { to, moving: 0, waiting: [] };
    lanes.push(made);
    return made;
  };

  const release = async <T>(
    to: Account,
    move: () => Promise<T>,
  ): Promise<T> => {
    const lane = laneOf(to);
    if (lane.moving >= RELEASED_AT_ONCE)
      await new Promise<void>((resolve) => {
        lane.waiting.push(resolve);
      });
    else lane.moving += 1;
    try {
      return await move();
    } finally {
      const next = lane.waiting.shift();
      if (next === undefined) lane.moving -= 1;
      else next();
    }
  };

  return {
    at: (tendy, wake, when) => {
      without(tendy, wake);
      due.push({ tendy, wake, ms: Date.parse(when) });
      arm();
    },
    clear: (tendy, wake) => {
      without(tendy, wake);
      arm();
    },
    forget: (tendy) => {
      without(tendy, null);
      arm();
    },
    release,
    stop: () => {
      stopped = true;
      due = [];
      disarm();
    },
  };
};
