import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";

export type Folds = {
  readonly current: TendyId | null;
  readonly folds: ReadonlyMap<TendyId, boolean>;
};

export type Listing = Folds & {
  readonly fold: (tendy: TendyId, folded: boolean) => void;
};

const Listed = createContext<Listing | null>(null);

export const useFolds = (current: TendyId | null): Listing => {
  const [folds, setFolds] = useState<ReadonlyMap<TendyId, boolean>>(new Map());
  return useMemo<Listing>(
    () => ({
      current,
      folds,
      fold: (tendy, folded) =>
        setFolds((held) => new Map([...held, [tendy, folded]])),
    }),
    [current, folds],
  );
};

export function ListingIn({
  listing,
  children,
}: {
  readonly listing: Listing;
  readonly children: ReactNode;
}) {
  return <Listed.Provider value={listing}>{children}</Listed.Provider>;
}

export function ListingKept({
  current,
  children,
}: {
  readonly current: TendyId | null;
  readonly children: ReactNode;
}) {
  return <ListingIn listing={useFolds(current)}>{children}</ListingIn>;
}

export const useListing = (): Listing => {
  const listing = useContext(Listed);
  if (listing === null)
    throw new Error(
      "A list of Tendies is drawn outside the shell that keeps its folds.",
    );
  return listing;
};
