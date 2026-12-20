import { useEffect, useState } from "react";

import type { Client } from "../../../../packages/client/src/index";
import type { ArchivedLine } from "../../../../packages/protocol/src/index";
import { outcomeOf } from "../outcome";

const NO_LINES: readonly ArchivedLine[] = [];

export const useArchivedWhileOpen = (
  client: Client,
  open: boolean,
): readonly ArchivedLine[] => {
  const [lines, setLines] = useState(NO_LINES);
  useEffect(() => {
    setLines(NO_LINES);
    if (!open) return;
    void client.call("tendies.archived", {}).then((called) => {
      const outcome = outcomeOf(called);
      if (outcome.kind === "answer") setLines(outcome.answer);
    });
  }, [client, open]);
  return lines;
};
