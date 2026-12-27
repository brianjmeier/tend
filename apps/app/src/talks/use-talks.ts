import { useCallback, useEffect, useMemo, useState } from "react";

import type { Subject, TendyId } from "../../../../packages/protocol/src/index";
import type { Data } from "../../../../packages/view/src/index";
import { readKept, writeKept } from "../composer/stash";
import type { Place } from "../shell/tabs";
import { usePhoneVisibility, type Visibility } from "../transcript/visibility";
import type { TalksHeld } from "./held";
import {
  conversationsIn,
  facesWith,
  keptLooked,
  lookedAt,
  metIn,
  type Looked,
} from "./talks";

export const LOOKED_KEY = "tend.talks.looked";

export type Standing =
  | { readonly kind: "elsewhere" }
  | { readonly kind: "list" }
  | { readonly kind: "page"; readonly tendy: TendyId };

const ELSEWHERE: Standing = { kind: "elsewhere" };

const LIST: Standing = { kind: "list" };

const NO_FACES: readonly TendyId[] = [];

const same = (a: readonly TendyId[], b: readonly TendyId[]): boolean =>
  a.length === b.length && a.every((one, at) => one === b[at]);

/** Where a phone stands: on its list, or on one Tendy's page. Home's own Tendy has a page too, though Home is the list. */
export const useTalks = ({
  visibility,
  data,
  home,
  active,
  current,
  keep,
  openSubject,
}: {
  readonly visibility: Visibility;
  readonly data: Data;
  readonly home: TendyId;
  readonly active: Subject;
  readonly current: boolean;
  readonly keep: Place;
  readonly openSubject: (subject: Subject) => void;
}): {
  readonly standing: Standing;
  readonly held: Pick<
    TalksHeld,
    "faces" | "looked" | "open" | "leave" | "writes" | "boardOf" | "showBoard"
  >;
} => {
  const phoneVisibility = usePhoneVisibility(visibility);
  const onPhone = phoneVisibility !== null;
  const [withHome, setWithHome] = useState(false);
  const [writes, setWrites] = useState<TendyId | null>(null);
  const [boardOf, showBoard] = useState<TendyId | null>(null);
  const [faces, setFaces] = useState(NO_FACES);
  const [looked, setLooked] = useState<Looked>(() =>
    keptLooked(readKept(keep)),
  );
  const page = ((): TendyId | null => {
    if (!onPhone) return null;
    if (active.kind === "home") return withHome ? home : null;
    if (active.kind !== "tendy") return null;
    return data.tendies.some((one) => one.id === active.tendy)
      ? active.tendy
      : null;
  })();
  const over =
    page === null ? NO_FACES : facesWith(faces, conversationsIn(data), page);
  if (!same(over, faces)) setFaces(over);
  useEffect(() => {
    if (phoneVisibility === null || !current) return;
    setLooked((was) => {
      const met = metIn(was, data);
      const here = data.tendies.find((one) => one.id === page);
      const now =
        here !== undefined && phoneVisibility === "shown"
          ? lookedAt(met, here)
          : met;
      if (now !== was) writeKept(keep, now);
      return now;
    });
  }, [phoneVisibility, data, page, current, keep]);
  const open = useCallback(
    (tendy: TendyId, writing: boolean): void => {
      showBoard(null);
      setWrites(writing ? tendy : null);
      setWithHome(tendy === home);
      openSubject(tendy === home ? { kind: "home" } : { kind: "tendy", tendy });
    },
    [home, openSubject],
  );
  const leave = useCallback((): void => {
    showBoard(null);
    setWrites(null);
    setWithHome(false);
    openSubject({ kind: "home" });
  }, [openSubject]);
  const onList = onPhone && active.kind === "home" && !withHome;
  const standing = useMemo<Standing>(() => {
    if (page !== null) return { kind: "page", tendy: page };
    return onList ? LIST : ELSEWHERE;
  }, [page, onList]);
  const held = useMemo(
    () => ({ faces: over, looked, open, leave, writes, boardOf, showBoard }),
    [over.join(" "), looked, open, leave, writes, boardOf],
  );
  return { standing, held };
};
