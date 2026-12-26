import { createContext, useContext, useState, type ReactNode } from "react";

export type Holds = "a card" | "no card";

export const HoldsContext = createContext<Holds>("no card");

export const useHolds = (): Holds => useContext(HoldsContext);

export const HeardHolds = createContext<(holds: Holds) => void>(() => {});

export function BoardHolds({ children }: { readonly children: ReactNode }) {
  const [holds, setHolds] = useState<Holds>("no card");
  return (
    <HeardHolds.Provider value={setHolds}>
      <HoldsContext.Provider value={holds}>{children}</HoldsContext.Provider>
    </HeardHolds.Provider>
  );
}

/** Whether cards here stand on a board, whichever way it is laid out. */
export const OnBoard = createContext(false);

export const useOnBoard = (): boolean => useContext(OnBoard);

export const NAMED_CARDS = "[data-card], [data-card-rest]";

export const CARDS =
  "[data-ask], [data-drawing-card], [data-kit-card], [data-tendies]";
