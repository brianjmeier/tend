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

export const NAMED_CARDS = "[data-card], [data-card-rest]";

export const CARDS =
  "[data-ask], [data-drawing-card], [data-kit-card], [data-tendies]";

export const heldOn = (world: HTMLElement): readonly HTMLElement[] => [
  ...world.querySelectorAll<HTMLElement>(
    `${NAMED_CARDS}, ${CARDS}, [data-questions-first], [data-ground-pin]`,
  ),
];
