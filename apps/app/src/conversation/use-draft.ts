import { useEffect, useMemo } from "react";
import { flushSync } from "react-dom";

import type {
  Client,
  Refused,
  Waits,
} from "../../../../packages/client/src/index";
import {
  isLongMessage,
  type DraftHeld,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { useTimers, type Timers } from "../kit/timers";
import { isLineDown, outcomeOf, type Outcome } from "../outcome";
import { patient } from "../retry";
import { useVisibility } from "../transcript/visibility";
import {
  draftKeeper,
  type Draft,
  type DraftFound,
  type DraftPorts,
  type DraftRefused,
} from "./draft";

export const UNSAVED = "The draft could not be saved";

type Unmade = Exclude<Outcome<unknown>, { readonly kind: "answer" }>;

const refusedOf = (outcome: Unmade): DraftRefused => ({
  kind: "refused",
  why: `${UNSAVED}: ${outcome.why}`,
  by:
    outcome.kind === "waits" || isLineDown(outcome)
      ? "line"
      : outcome.cause === "machine"
        ? "machine"
        : "computer",
});

const foundOf = (outcome: Outcome<DraftHeld>): DraftFound | DraftRefused =>
  outcome.kind === "answer"
    ? { kind: "held", ...outcome.answer }
    : refusedOf(outcome);

const isUnserved = (outcome: Outcome<unknown>): boolean =>
  outcome.kind === "refused" && outcome.cause === "unknown";

const portsOf = (
  client: Client,
  tendy: TendyId,
  timers: Timers,
  latest: { readonly box: Box },
): DraftPorts => {
  const asked = async <A>(calling: Promise<A | Refused | Waits>) =>
    outcomeOf<A>(await patient(timers, calling, null));
  // A linked machine on an older Tend knows no versions, so its words stand in for them, and two screens that save there at once can still miss each other.
  const older: Pick<DraftPorts, "read" | "replace"> = {
    read: async () => {
      const outcome = await asked(client.call("tendies.draft", { tendy }));
      return outcome.kind === "answer"
        ? { kind: "held", version: outcome.answer, draft: outcome.answer }
        : refusedOf(outcome);
    },
    replace: async (version, words) => {
      const found = await older.read();
      if (found.kind === "refused" || found.version !== version) return found;
      const outcome = await asked(
        client.call("tendies.keepDraft", { tendy, draft: words }),
      );
      return outcome.kind === "answer"
        ? { kind: "held", version: words, draft: words }
        : refusedOf(outcome);
    },
  };
  return {
    read: async () => {
      const outcome = await asked(client.call("tendies.heldDraft", { tendy }));
      return isUnserved(outcome) ? older.read() : foundOf(outcome);
    },
    replace: async (version, words) => {
      const outcome = await asked(
        client.call("tendies.replaceDraft", { tendy, version, draft: words }),
      );
      return isUnserved(outcome)
        ? older.replace(version, words)
        : foundOf(outcome);
    },
    canKeep: (words) => !isLongMessage(words),
    refused: (why) => latest.box.refused(why),
    // Drawn at once, so the next key lands in the words that came and not in the ones before.
    changed: (words) => flushSync(() => latest.box.changed(words)),
  };
};

type Box = Pick<DraftPorts, "changed" | "refused"> & {
  readonly draft: string;
  readonly keeper: BoxKeeper | null;
  readonly holds: (keeper: BoxKeeper) => void;
};

/** A box has one keeper for as long as the page holds the box, however often its chat is left and opened. */
export type BoxKeeper = {
  readonly client: Client;
  readonly tendy: TendyId;
  readonly timers: Timers;
  readonly latest: { box: Box };
  readonly keeper: Draft;
};

const keeperOf = (
  client: Client,
  tendy: TendyId,
  timers: Timers,
  box: Box,
): BoxKeeper => {
  const was = box.keeper?.tendy === tendy ? box.keeper : null;
  if (was?.client === client && was.timers === timers) return was;
  const latest = { box };
  const ports = portsOf(client, tendy, timers, latest);
  return {
    client,
    tendy,
    timers,
    latest,
    keeper: draftKeeper(ports, box.draft, timers),
  };
};

export type BoxDraft = Pick<Draft, "replacing"> & {
  /** For the element around the field. */
  readonly field: {
    readonly onFocus: () => void;
    readonly onBlur: () => void;
    readonly onCompositionStart: () => void;
    readonly onCompositionEnd: () => void;
  };
};

export const useKeptDraft = (
  client: Client,
  tendy: TendyId,
  lost: boolean,
  box: Box,
): BoxDraft => {
  const timers = useTimers();
  const visibility = useVisibility();
  const mine = useMemo(
    () => keeperOf(client, tendy, timers, box),
    [client, tendy, timers],
  );
  const { keeper, latest } = mine;
  latest.box = box;

  useEffect(() => {
    const was = latest.box.keeper;
    if (was === mine) return;
    was?.keeper.line(false);
    latest.box.holds(mine);
  }, [latest, mine]);

  useEffect(() => {
    if (box.draft !== keeper.value()) keeper.edit(box.draft);
  }, [keeper, box.draft]);

  useEffect(() => {
    keeper.open();
    return keeper.leave;
  }, [keeper]);

  useEffect(
    () =>
      visibility.watch((seen) => {
        if (seen === "shown") return keeper.look();
        keeper.composing(false);
        keeper.flush();
      }),
    [keeper, visibility],
  );

  useEffect(() => keeper.line(!lost), [keeper, lost]);

  return useMemo(
    () => ({
      replacing: keeper.replacing,
      field: {
        onFocus: keeper.look,
        // Not every keyboard says that composing has ended.
        onBlur: () => keeper.composing(false),
        onCompositionStart: () => keeper.composing(true),
        onCompositionEnd: () => keeper.composing(false),
      },
    }),
    [keeper],
  );
};
