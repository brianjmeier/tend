import { useCallback, useEffect, useRef, useState } from "react";

import type { Client } from "../../../../packages/client/src/index";
import {
  sameJson,
  type TendyHosting,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { Data } from "../../../../packages/view/src/index";
import { outcomeOf } from "../outcome";
import { useQuietLine } from "../quiet-lines";

export type Hosting =
  | { readonly kind: "unasked" }
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly hosting: TendyHosting }
  | {
      readonly kind: "stale";
      readonly hosting: TendyHosting;
      readonly why: string;
    }
  | { readonly kind: "unread"; readonly why: string };

export type Hosted = { readonly hosting: Hosting; readonly again: () => void };

export const lastRead = (hosting: Hosting): TendyHosting | null =>
  hosting.kind === "read" || hosting.kind === "stale" ? hosting.hosting : null;

const failedRead = (was: Hosting, why: string): Hosting => {
  const kept = lastRead(was);
  return kept === null
    ? { kind: "unread", why }
    : { kind: "stale", hosting: kept, why };
};

export const useHosting = (
  client: Client,
  tendy: TendyId,
  data: Data,
  reads: boolean,
): Hosted => {
  const [hosting, setHosting] = useState<Hosting>({
    kind: reads ? "reading" : "unasked",
  });
  const asked = useRef<TendyId>(tendy);
  asked.current = tendy;
  const asks = useRef(0);
  const applied = useRef(0);

  const again = useCallback(() => {
    if (!reads) return;
    asks.current += 1;
    const ask = asks.current;
    void client.call("tendies.hosting", { tendy }).then((called) => {
      if (asked.current !== tendy || ask < applied.current) return;
      applied.current = ask;
      const outcome = outcomeOf(called);
      setHosting((was) => {
        const next: Hosting =
          outcome.kind === "answer"
            ? { kind: "read", hosting: outcome.answer }
            : failedRead(was, outcome.why);
        return sameJson(was, next) ? was : next;
      });
    });
  }, [client, tendy, reads]);

  useEffect(
    () => setHosting({ kind: reads ? "reading" : "unasked" }),
    [tendy, reads],
  );

  useEffect(again, [again, data]);
  useQuietLine(again);

  return { hosting, again };
};
