import { useCallback, useEffect, useRef, useState } from "react";

import type { Client } from "../../../../packages/client/src/index";
import {
  NO_PALETTE_HISTORY,
  type PaletteHistory,
} from "../../../../packages/view/src/palette-history";
import { outcomeOf } from "../outcome";

export type Remembered = {
  readonly history: PaletteHistory;
  readonly record: (row: string, query: string) => void;
};

export const usePaletteHistory = (
  client: Client,
  open: boolean,
  refuse: (why: string) => void,
  remembers: boolean,
): Remembered => {
  const [history, setHistory] = useState<PaletteHistory>(NO_PALETTE_HISTORY);
  const said = useRef(refuse);
  said.current = refuse;
  const read = useCallback(() => {
    if (!remembers) return;
    void client.call("palette.history", {}).then((called) => {
      const outcome = outcomeOf(called);
      if (outcome.kind === "answer") return setHistory(outcome.answer);
      said.current(outcome.why);
    });
  }, [client, remembers]);
  useEffect(read, [read]);
  useEffect(() => {
    if (open) read();
  }, [open, read]);
  const record = (row: string, query: string): void => {
    if (!remembers) return;
    void client.call("palette.record", { row, query }).then((called) => {
      const outcome = outcomeOf(called);
      if (outcome.kind === "answer") return read();
      said.current(outcome.why);
    });
  };
  return { history, record };
};
