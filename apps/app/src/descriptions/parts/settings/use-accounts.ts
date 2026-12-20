import { useCallback, useEffect, useState } from "react";

import type { ProgramAccounts } from "../../../../../../packages/protocol/src/index";
import { outcomeOf } from "../../../outcome";
import type { AccountCalls } from "./accounts";

export type Listing =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly programs: readonly ProgramAccounts[] }
  | { readonly kind: "refused"; readonly why: string };

export const useAccounts = (
  calls: AccountCalls,
): { readonly listing: Listing; readonly read: () => Promise<void> } => {
  const [listing, setListing] = useState<Listing>({ kind: "reading" });
  const read = useCallback(async (): Promise<void> => {
    const outcome = outcomeOf(await calls.list());
    setListing(
      outcome.kind === "answer"
        ? { kind: "read", programs: outcome.answer }
        : { kind: "refused", why: outcome.why },
    );
  }, [calls]);
  useEffect(() => void read(), [read]);
  return { listing, read };
};
