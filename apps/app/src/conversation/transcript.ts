import { useMemo } from "react";

import type { Client } from "../../../../packages/client/src/index";
import type { Row, TendyId } from "../../../../packages/protocol/src/index";
import type { Data } from "../../../../packages/view/src/index";
import { outcomeOf } from "../outcome";
import type { NameOf } from "../transcript/rows";
import type { Wholes } from "../transcript/wholes";

export type Every = (ms: number, act: () => void) => () => void;

export type Transcript =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly rows: readonly Row[] }
  | { readonly kind: "refused"; readonly why: string };

export const useTendyWholes = (client: Client, tendy: TendyId): Wholes =>
  useMemo(
    () => ({
      read: async (row, part, from) => {
        const outcome = outcomeOf(
          await client.call("tendies.whole", { tendy, row, part, from }),
        );
        return outcome.kind === "answer"
          ? { kind: "read", segment: outcome.answer }
          : { kind: "refused", why: outcome.why };
      },
    }),
    [client, tendy],
  );

export const nameIn =
  (data: Data): NameOf =>
  (hand) =>
    data.tendies.find((each) => each.id === hand.tendy)?.name ?? hand.tendy;
