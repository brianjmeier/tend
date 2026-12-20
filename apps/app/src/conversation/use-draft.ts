import { useEffect, useMemo, useRef } from "react";

import type { Client } from "../../../../packages/client/src/index";
import {
  isLongMessage,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { useTimers } from "../kit/timers";
import { useVisibility } from "../transcript/visibility";
import { outcomeOf } from "../outcome";
import { draftKeeper } from "./draft";
import { PASSING } from "./outgoing";
import { thrownWords } from "../../../../packages/world/src/index";

class Unsaved extends Error {
  readonly passing: boolean;
  constructor(why: string, passing: boolean) {
    super(why);
    this.passing = passing;
  }
}

const saver =
  (client: Client, tendy: TendyId) =>
  async (draft: string): Promise<void> => {
    if (isLongMessage(draft)) return;
    const outcome = outcomeOf(
      await client.call("tendies.keepDraft", { tendy, draft }),
    );
    if (outcome.kind === "refused")
      throw new Unsaved(outcome.why, outcome.cause === PASSING);
    if (outcome.kind === "waits") throw new Unsaved(outcome.why, true);
  };

export const UNSAVED = "The draft could not be saved";

export const useKeptDraft = (
  client: Client,
  tendy: TendyId,
  draft: string,
  onRead: (draft: string) => void,
  lost: boolean,
  refused: (why: string) => void,
): void => {
  const timers = useTimers();
  const visibility = useVisibility();
  const told = useRef({ onRead, refused });
  told.current = { onRead, refused };
  const keeper = useMemo(
    () =>
      draftKeeper(
        saver(client, tendy),
        (error) => {
          if (error instanceof Unsaved && error.passing) return;
          told.current.refused(`${UNSAVED}: ${thrownWords(error)}`);
        },
        timers,
      ),
    [client, tendy, timers],
  );

  useEffect(() => {
    if (draft !== keeper.value()) keeper.edit(draft);
  }, [keeper, draft]);

  useEffect(() => {
    let mounted = true;
    void client.call("tendies.draft", { tendy }).then((called) => {
      const outcome = outcomeOf(called);
      if (!mounted || outcome.kind !== "answer") return;
      const before = keeper.value();
      keeper.observe(outcome.answer);
      if (keeper.value() !== before) told.current.onRead(keeper.value());
    });
    return () => {
      mounted = false;
      keeper.flush();
    };
  }, [client, tendy, keeper]);

  useEffect(
    () =>
      visibility.watch((seen) => {
        if (seen === "hidden") keeper.flush();
      }),
    [keeper, visibility],
  );

  useEffect(() => {
    if (lost) keeper.disconnect();
    else keeper.reconnect();
  }, [keeper, lost]);
};
