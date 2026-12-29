import {
  isDraftState,
  type Answer,
  type TendyId,
} from "../../protocol/src/index";
import { done, refused } from "./answers";
import { loopThrough, loopWords } from "./loops";
import { getTendy, inReach, type Roster } from "./ports";

export const finishedWords = (
  name: string,
  outcome: string,
  words: string,
): string => `${name} finished: ${outcome}: ${words}`;

export type ResultWait = {
  readonly peer: TendyId;
  readonly name: string;
  readonly after: string | null;
};

type Notice = { readonly words: string; readonly key: string };

type Results = {
  readonly waiting: (who: TendyId) => readonly ResultWait[];
  readonly starter: (peer: TendyId) => TendyId | null;
  readonly save: (
    who: TendyId,
    waits: readonly ResultWait[],
    news: readonly Notice[],
  ) => void;
};

// Only waiters need a look when the roster changes. The durable record belongs
// to the waiter, including when the peer runs on another machine.
export const resultWaits = ({ waiting, starter, save }: Results) => {
  const watching = new Set<TendyId>();
  const track = (who: TendyId, waits: readonly ResultWait[]) => {
    if (waits.length === 0) watching.delete(who);
    else watching.add(who);
  };
  const change = (
    who: TendyId,
    waits: readonly ResultWait[],
    news: readonly Notice[] = [],
  ) => {
    track(who, waits);
    save(who, waits, news);
  };

  const wait = (
    roster: Roster,
    who: TendyId,
    peer: TendyId,
    after: string | null,
    stop: boolean,
  ): Answer => {
    const held = waiting(who);
    const others = held.filter((one) => one.peer !== peer);
    if (stop) {
      if (others.length !== held.length) change(who, others);
      return done("stopped", peer);
    }
    if (who === peer)
      return refused("invalid", "You cannot wait for yourself.");
    const other = getTendy(roster, peer);
    if (other === null || isDraftState(other.state))
      return refused("invalid", "Wait for a Tendy that has begun.");
    if (other.result && other.result.id !== after)
      return done("result", other.result);
    if (after !== null && !other.result)
      return refused("invalid", "This Tendy has left no result. Omit after.");
    if (other.state.kind === "missed")
      return refused(
        "invalid",
        `${other.name} stalled. Check garden.peers before waiting.`,
      );
    // The starter already receives the result through ordinary delivery.
    if (
      starter(peer) === who ||
      held.some((one) => one.peer === peer && one.after === after)
    )
      return done("waiting", other.name);
    const edges = [...watching].flatMap((waits) =>
      waiting(waits).map((one) => ({ waits, on: one.peer })),
    );
    const added = { waits: who, on: peer };
    const cycle = loopThrough(edges, added, (id) => id);
    if (cycle)
      return refused(
        "invalid",
        loopWords(
          added,
          cycle,
          (id) => getTendy(roster, id)?.name ?? "another Tendy",
        ),
      );
    change(who, [...others, { peer, after, name: other.name }]);
    return done("waiting", other.name);
  };

  const observed = (roster: Roster) => {
    for (const who of watching) {
      if (!getTendy(roster, who)) {
        watching.delete(who);
        continue;
      }
      const peers = inReach(roster, { kind: "tendy", tendy: who });
      const news: Notice[] = [];
      const left = waiting(who).filter(({ peer, name, after }) => {
        const entry = peers.find((one) => one.id === peer);
        const result = entry?.result;
        const changed = result && result.id !== after;
        if (entry && !changed && entry.state.kind !== "missed") return true;
        const words = !entry
          ? `${name} is no longer in view. Check what happened to its work.`
          : changed
            ? finishedWords(entry.name, result.outcome, result.words)
            : `${entry.name} stalled before leaving its result.`;
        news.push({
          words,
          key: `finishing/${who}/peer/${peer}/${changed ? result.id : entry ? "stalled" : "gone"}`,
        });
        return false;
      });
      if (news.length > 0) change(who, left, news);
    }
  };
  return { wait, observed, track };
};
