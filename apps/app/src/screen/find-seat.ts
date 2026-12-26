import { createContext, useContext } from "react";

export type FindSeat = {
  readonly hold: (slot: HTMLElement | null) => void;
  readonly typed: boolean;
};

/** Where a phone's Find screen draws its field, and whether what it found stands there in place of the gardens. */
export const FindSeatContext = createContext<FindSeat>({
  hold: () => {},
  typed: false,
});

export const useFindSeat = (): FindSeat => useContext(FindSeatContext);
