import { useCallback, useEffect, useMemo, useState } from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import { isHelper, type Data } from "../../../../packages/view/src/index";

type Tendies = Data["tendies"];

const endsWith = (
  tendies: Tendies,
  tendy: TendyId,
): readonly TendyId[] | null => {
  const under = tendies.filter((one) => one.parent === tendy);
  if (under.some((one) => !isHelper(one))) return null;
  const ended: TendyId[] = [tendy];
  for (const helper of under) {
    const helped = endsWith(tendies, helper.id);
    if (helped === null) return null;
    ended.push(...helped);
  }
  return ended;
};

export const leavingWith = (
  tendies: Tendies,
  leaving: ReadonlySet<TendyId>,
): ReadonlySet<TendyId> =>
  new Set([...leaving].flatMap((tendy) => endsWith(tendies, tendy) ?? []));

export const withoutLeaving = (
  data: Data,
  leaving: ReadonlySet<TendyId>,
): Data => {
  if (leaving.size === 0) return data;
  const gone = leavingWith(data.tendies, leaving);
  return gone.size === 0
    ? data
    : { ...data, tendies: data.tendies.filter((one) => !gone.has(one.id)) };
};

const stillStanding = (
  leaving: ReadonlySet<TendyId>,
  tendies: Tendies,
): ReadonlySet<TendyId> => {
  const standing = new Set(tendies.map((one) => one.id));
  return [...leaving].every((tendy) => standing.has(tendy))
    ? leaving
    : new Set([...leaving].filter((tendy) => standing.has(tendy)));
};

export type Archiving = (tendy: TendyId, left: Promise<boolean>) => void;

const NONE: ReadonlySet<TendyId> = new Set();

export const useLeaving = (
  data: Data | null,
): { readonly shown: Data | null; readonly archiving: Archiving } => {
  const [leaving, setLeaving] = useState(NONE);
  const tendies = data?.tendies ?? null;
  useEffect(() => {
    if (tendies !== null) setLeaving((held) => stillStanding(held, tendies));
  }, [tendies]);
  const archiving: Archiving = useCallback((tendy, left) => {
    setLeaving((held) => new Set([...held, tendy]));
    const back = (): void =>
      setLeaving((held) => new Set([...held].filter((one) => one !== tendy)));
    void left.then((gone) => {
      if (!gone) back();
    }, back);
  }, []);
  const shown = useMemo(
    () => (data === null ? null : withoutLeaving(data, leaving)),
    [data, leaving],
  );
  return { shown, archiving };
};
