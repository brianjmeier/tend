import { useEffect, useRef, useSyncExternalStore } from "react";

import type { Client } from "../../../../packages/client/src/index";
import type {
  Returned,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { turnOpen } from "../../../../packages/view/src/asks";
import type { Data } from "../../../../packages/view/src/index";
import type { Stop } from "../composer/composer";
import { outcomeOf } from "../outcome";

export const waitsOnThePerson = (data: Data, tendy: TendyId): boolean =>
  data.tendies.find((one) => one.id === tendy)?.state.kind === "waitingOnYou";

const NOT_ASKED: Stop = { kind: "none" };

const ASKED: Stop = { kind: "asked" };

export const escStops = (
  stopTurns: boolean,
  data: Data,
  tendy: TendyId,
  stop: Stop,
): boolean =>
  stopTurns &&
  turnOpen(data, tendy) &&
  !waitsOnThePerson(data, tendy) &&
  stop.kind === "none";

export type Stopper = { readonly stop: Stop; readonly press: () => void };

export type Stops = {
  readonly now: (tendy: TendyId) => Stop;
  readonly set: (tendy: TendyId, stop: Stop) => void;
  readonly watch: (changed: () => void) => () => void;
};

export const stopsOf = (): Stops => {
  const asked = new Set<TendyId>();
  const watchers = new Set<() => void>();
  const now = (tendy: TendyId): Stop => (asked.has(tendy) ? ASKED : NOT_ASKED);
  return {
    now,
    set: (tendy, next) => {
      if (now(tendy).kind === next.kind) return;
      if (next.kind === "none") asked.delete(tendy);
      else asked.add(tendy);
      watchers.forEach((changed) => changed());
    },
    watch: (changed) => {
      watchers.add(changed);
      return () => watchers.delete(changed);
    },
  };
};

export const useStop = (
  stops: Stops,
  client: Client,
  tendy: TendyId,
  working: boolean,
  stopSending: (tendy: TendyId) => void,
  onWithdrawn: (withdrawn: readonly Returned[]) => void,
  onRefused: (why: string) => void,
): Stopper => {
  const stop = useSyncExternalStore(stops.watch, () => stops.now(tendy));
  const stillWorking = useRef(working);
  stillWorking.current = working;

  useEffect(() => {
    if (!working) stops.set(tendy, NOT_ASKED);
  }, [working, stops, tendy]);

  const press = () => {
    if (stops.now(tendy).kind !== "none") return;
    stops.set(tendy, ASKED);
    stopSending(tendy);
    void client.call("tendies.stop", { tendy }).then((called) => {
      const outcome = outcomeOf(called);
      if (outcome.kind !== "answer") {
        stops.set(tendy, NOT_ASKED);
        return onRefused(outcome.why);
      }
      const answer = outcome.answer;
      if (answer.kind === "refused") {
        stops.set(tendy, NOT_ASKED);
        return onRefused(answer.refusal.why);
      }
      if (answer.withdrawn.length > 0) onWithdrawn(answer.withdrawn);
      if (!stillWorking.current) stops.set(tendy, NOT_ASKED);
    });
  };

  return { stop, press };
};
