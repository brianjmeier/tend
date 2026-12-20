import { useEffect, useState } from "react";

import type { Client } from "../../../../packages/client/src/index";
import type { TendyId } from "../../../../packages/protocol/src/index";
import { outcomeOf } from "../outcome";

export const useSent = (
  client: Client,
  tendy: TendyId,
  said: number,
): readonly string[] => {
  const [sent, setSent] = useState<readonly string[]>([]);
  useEffect(() => {
    let mounted = true;
    void client.call("tendies.sent", { tendy }).then((called) => {
      const outcome = outcomeOf(called);
      if (mounted && outcome.kind === "answer") setSent(outcome.answer);
    });
    return () => {
      mounted = false;
    };
  }, [client, tendy, said]);
  return sent;
};
