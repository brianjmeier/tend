import { useEffect, useState } from "react";

import type { Client } from "../../../../packages/client/src/index";
import type {
  ArchivedLine,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { outcomeOf } from "../outcome";

export type FoundLine =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly line: ArchivedLine | null };

export const useArchivedLine = (client: Client, tendy: TendyId): FoundLine => {
  const [found, setFound] = useState<FoundLine>({ kind: "reading" });
  useEffect(() => {
    let mounted = true;
    void client.call("tendies.archived", {}).then((called) => {
      const outcome = outcomeOf(called);
      if (mounted)
        setFound({
          kind: "read",
          line:
            outcome.kind === "answer"
              ? (outcome.answer.find((one) => one.id === tendy) ?? null)
              : null,
        });
    });
    return () => {
      mounted = false;
    };
  }, [client, tendy]);
  return found;
};
