import type {
  Answer,
  Errand,
  ErrandEnded,
  ErrandOutcome,
  ErrandsSeen,
  Hand,
  PhoneErrand,
  PhoneErrands,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { ERRAND_WAIT_MS } from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import { derivedToolkit } from "../../../../packages/tend/src/derived";
import type { ItsTendyWords, Tend } from "../../../../packages/tend/src/tend";
import type { Toolkit } from "../../../../packages/tend/src/toolkit";
import type { Clock, Ids } from "../../../../packages/world/src/index";
import { PAGE_GONE_MS } from "../overlay/page";
import { waitedFor } from "../overlay/wait";

export const HOME_ALONE_ASKS =
  "Only Home's Tendy asks something of the person's phone, by its own call.";

export const PHONING: ItsTendyWords = {
  byToolkit: HOME_ALONE_ASKS,
  undrawn: HOME_ALONE_ASKS,
};

export const PHONE_AWAY =
  "Tend is not open on an Android phone, so nothing was asked. The person opens Tend on their phone, or does it themselves.";

export const PHONE_SILENT =
  "Tend heard no answer from the phone in time, and the question is gone from it. If the person pressed, the phone could not say so: check with them before you ask again.";

export const PHONE_DECLINED =
  "The person said no on their phone, so nothing was done. Do not ask for the same thing again unless they bring it up.";

export const PHONE_STOPPED = "The call was stopped before the person pressed.";

export const ERRAND_GONE =
  "This is no longer asked: it was answered, or its time ran out.";

export const ERRANDS_MOST = 4;

export const ERRANDS_FULL = `${ERRANDS_MOST} things already wait for the person on their phone. Wait for them to answer one.`;

export const phoneToolkit = (
  ask: (tend: Tend, errand: Errand) => Promise<Answer>,
): Toolkit =>
  derivedToolkit("phone.do", "Phone", "home", (tend, input) =>
    ask(tend, input.errand),
  );

export type Errands = {
  readonly ask: (
    by: Hand,
    errand: Errand,
    signal: AbortSignal,
  ) => Promise<Answer>;
  readonly next: (
    seen: ErrandsSeen,
    signal: AbortSignal,
  ) => Promise<PhoneErrands>;
  readonly ended: (ended: ErrandEnded) => Answer;
};

type Waiting = PhoneErrand & {
  readonly settle: (answer: Answer) => void;
};

const answerOf = (errand: Errand, outcome: ErrandOutcome): Answer => {
  if (outcome.kind === "done") return done("phone", errand.kind);
  return outcome.kind === "declined"
    ? refused("denied", PHONE_DECLINED)
    : refused("unreachable", `The phone could not do it: ${outcome.why}`);
};

export const errandsOn = ({
  root,
  clock,
  ids,
}: {
  readonly root: () => TendyId | null;
  readonly clock: Pick<Clock, "setTimeout" | "clearTimeout">;
  readonly ids: Pick<Ids, "mint">;
}): Errands => {
  const held = new Map<string, Waiting>();
  const phones = new Set<() => void>();
  let going: unknown = null;
  let shownNow = false;
  const open = (): boolean => shownNow && (phones.size > 0 || going !== null);
  const changed = (): void => {
    for (const wake of [...phones]) wake();
  };
  const sameAs = (seen: readonly string[]): boolean =>
    seen.length === held.size && seen.every((id) => held.has(id));

  return {
    ask: (by, errand, signal) => {
      if (by.kind !== "tendy" || by.tendy !== root())
        return Promise.resolve(refused("denied", HOME_ALONE_ASKS));
      if (!open()) return Promise.resolve(refused("unreachable", PHONE_AWAY));
      if (held.size >= ERRANDS_MOST)
        return Promise.resolve(refused("unreachable", ERRANDS_FULL));
      if (signal.aborted)
        return Promise.resolve(refused("gone", PHONE_STOPPED));
      return new Promise((resolve) => {
        const id = ids.mint();
        const settle = (answer: Answer): void => {
          if (!held.delete(id)) return;
          clock.clearTimeout(timer);
          signal.removeEventListener("abort", stopped);
          resolve(answer);
          changed();
        };
        const stopped = (): void => settle(refused("gone", PHONE_STOPPED));
        const timer = clock.setTimeout(
          () => settle(refused("unreachable", PHONE_SILENT)),
          ERRAND_WAIT_MS,
        );
        signal.addEventListener("abort", stopped, { once: true });
        held.set(id, { id, errand, settle });
        changed();
      });
    },
    next: ({ seen, shown }, signal) => {
      clock.clearTimeout(going);
      going = null;
      shownNow = shown;
      return waitedFor({
        clock,
        waiting: phones,
        due: () => !sameAs(seen),
        signal,
        answer: () => {
          if (phones.size === 0 && !signal.aborted) {
            clock.clearTimeout(going);
            going = clock.setTimeout(() => {
              going = null;
            }, PAGE_GONE_MS);
          }
          return {
            errands: [...held.values()].map(({ id, errand }) => ({
              id,
              errand,
            })),
          };
        },
      });
    },
    ended: ({ id, outcome }) => {
      const waiting = held.get(id);
      if (waiting === undefined) return refused("gone", ERRAND_GONE);
      waiting.settle(answerOf(waiting.errand, outcome));
      return done("errand", id);
    },
  };
};
