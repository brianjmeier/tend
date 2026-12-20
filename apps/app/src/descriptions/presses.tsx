import { createContext, useContext, type ReactNode } from "react";

import type { Presses } from "./acts";

const Pressing = createContext<Presses | null>(null);

export function PressesIn({
  presses,
  children,
}: {
  readonly presses: Presses;
  readonly children: ReactNode;
}) {
  return <Pressing.Provider value={presses}>{children}</Pressing.Provider>;
}

export const usePresses = (): Presses => {
  const presses = useContext(Pressing);
  if (presses === null)
    throw new Error(
      "A press is sent and asked through the presses handed in where it is drawn.",
    );
  return presses;
};
