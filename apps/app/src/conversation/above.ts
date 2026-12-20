import { useCallback, useEffect, useRef, useState } from "react";

import {
  isRefused,
  isWaits,
  type Called,
  type Client,
} from "../../../../packages/client/src/index";
import type {
  Above,
  AboveAt,
  At,
  Row,
  TendyId,
} from "../../../../packages/protocol/src/index";
import type { Acts, Data } from "../../../../packages/view/src/index";

export type AbovePart = {
  readonly starter: TendyId;
  readonly name: string;
  readonly at: At;
  readonly rows: readonly Row[];
};

export type AboveShown = {
  readonly of: TendyId | null;
  readonly parts: readonly AbovePart[];
  readonly unreadable: string | null;
  readonly older: AboveAt | null;
  readonly loading: boolean;
  readonly asked: boolean;
};

export type AboveDrawn = {
  readonly shown: AboveShown;
  readonly earlier: () => Promise<void>;
  readonly open: (starter: TendyId, name: string) => void;
};

export const NOTHING_ABOVE: AboveShown = {
  of: null,
  parts: [],
  unreadable: null,
  older: null,
  loading: false,
  asked: false,
};

export const NO_ABOVE: AboveDrawn = {
  shown: NOTHING_ABOVE,
  earlier: async () => {},
  open: () => {},
};

const UNKNOWN = "unknown";

export const starterOpener =
  (data: Data, onAct: Acts): AboveDrawn["open"] =>
  (starter, name) =>
    void onAct(
      data.tendies.some((one) => one.id === starter)
        ? { kind: "open", subject: { kind: "tendy", tendy: starter } }
        : { kind: "readEnded", tendy: starter, name },
    );

const withPart = (
  parts: readonly AbovePart[],
  read: Extract<Above, { readonly kind: "read" }>,
): readonly AbovePart[] => {
  const first = parts[0];
  if (first !== undefined && first.starter === read.starter)
    return [
      { ...first, rows: [...read.rows, ...first.rows] },
      ...parts.slice(1),
    ];
  return [
    { starter: read.starter, name: read.name, at: read.at, rows: read.rows },
    ...parts,
  ];
};

export const withAbove = (shown: AboveShown, read: Above): AboveShown => {
  const done = { ...shown, loading: false, asked: true };
  if (read.kind === "none") return { ...done, older: null };
  if (read.kind === "unreadable")
    return { ...done, older: null, unreadable: read.why };
  return { ...done, parts: withPart(shown.parts, read), older: read.older };
};

type Unasked = { readonly kind: "unasked"; readonly why: string | null };

const unasked = (why: string | null): Unasked => ({ kind: "unasked", why });

const calledOf = (called: Called<"tendies.above">): Above | Unasked => {
  if (isRefused(called))
    return unasked(
      called.kind === UNKNOWN
        ? null
        : `What this conversation was forked from could not be read: ${called.why}`,
    );
  if (isWaits(called))
    return unasked(
      `What this conversation was forked from waits for the link to ${called.machine}.`,
    );
  return called;
};

const answeredWith = (
  shown: AboveShown,
  called: Above | Unasked,
): AboveShown => {
  if (called.kind === "unasked")
    return {
      ...shown,
      loading: false,
      asked: true,
      older: null,
      unreadable: called.why,
    };
  return withAbove(shown, called);
};

export const useAbove = (
  client: Client,
  tendy: TendyId,
  reached: boolean,
  open: AboveDrawn["open"],
): AboveDrawn => {
  const [shown, setShown] = useState<AboveShown>({
    ...NOTHING_ABOVE,
    of: tendy,
  });
  const asking = useRef(false);
  const ask = useCallback(
    async (at: AboveAt | null): Promise<void> => {
      if (asking.current) return;
      asking.current = true;
      setShown((now) => (now.of === tendy ? { ...now, loading: true } : now));
      const called = calledOf(
        await client.call("tendies.above", { tendy, at }),
      );
      asking.current = false;
      setShown((now) => (now.of === tendy ? answeredWith(now, called) : now));
    },
    [client, tendy],
  );
  useEffect(() => {
    asking.current = false;
    setShown({ ...NOTHING_ABOVE, of: tendy });
  }, [client, tendy]);
  const current = shown.of === tendy;
  useEffect(() => {
    if (reached && current && !shown.asked && !shown.loading) void ask(null);
  }, [reached, current, shown.asked, shown.loading, ask]);
  const older = shown.older;
  return {
    shown: current ? shown : { ...NOTHING_ABOVE, of: tendy },
    earlier: async () => (older === null ? undefined : ask(older)),
    open,
  };
};
