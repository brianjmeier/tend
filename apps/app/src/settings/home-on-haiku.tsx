import { useCallback, useEffect, useState } from "react";

import type { Call, Called } from "../../../../packages/client/src/index";
import type { HomeHaiku } from "../../../../packages/protocol/src/index";
import { cx } from "../kit/icons";
import { Switch } from "../kit/switch";
import { noticeOf, outcomeOf } from "../outcome";
import { useQuietLine } from "../quiet-lines";
import { useFinding } from "./finding";
import { Note } from "./note";
import { ROW_LINE, SETTING } from "./row";
import { RowLabel } from "./row-label";

const TITLE = "Home's Tendy answers on Haiku";

const WHAT_IT_DOES =
  "Quicker replies while you talk, with less careful planning. It runs through Claude Code and changes Home's own Tendy alone. Turned off, Home goes back to what it ran on.";

export type HomeHaikuCalls = {
  readonly read: () => Promise<Called<"tendies.homeOnHaiku">>;
  readonly put: (on: boolean) => Promise<Called<"tendies.putHomeOnHaiku">>;
};

export const homeHaikuCalls = (call: Call): HomeHaikuCalls => ({
  read: () => call("tendies.homeOnHaiku", {}),
  put: (on) => call("tendies.putHomeOnHaiku", { on }),
});

const seenIn = (called: Called<"tendies.homeOnHaiku">): HomeHaiku => {
  const outcome = outcomeOf(called);
  return outcome.kind === "answer"
    ? outcome.answer
    : { on: false, why: outcome.why };
};

export function HomeOnHaikuRow({
  haiku,
  fresh,
}: {
  readonly haiku: HomeHaikuCalls;
  readonly fresh: unknown;
}) {
  const [seen, setSeen] = useState<HomeHaiku | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const finding = useFinding();
  const read = useCallback(
    async (): Promise<void> => setSeen(seenIn(await haiku.read())),
    [haiku],
  );
  useEffect(() => {
    void read();
  }, [read, fresh]);
  useQuietLine(() => void read());
  const flip = async (on: boolean): Promise<void> => {
    setRefusal(noticeOf(await haiku.put(on)));
    await read();
  };
  if (finding !== "") return null;
  return (
    <div data-home-on-haiku="" className={SETTING}>
      <div className={cx(ROW_LINE, "flex-wrap")}>
        <RowLabel label={TITLE} sub={WHAT_IT_DOES} />
        {seen === null || seen.why !== null ? null : (
          <Switch label={TITLE} on={seen.on} onFlip={(on) => void flip(on)} />
        )}
      </div>
      {seen === null || seen.why === null ? null : (
        <p role="status" className="m-0 break-words pb-3 text-meta text-ink">
          {seen.why}
        </p>
      )}
      <Note
        notice={refusal === null ? null : { words: refusal, tone: "error" }}
      />
    </div>
  );
}
