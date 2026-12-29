import { createContext, useContext } from "react";

export type FindSeat = {
  readonly hold: (slot: HTMLElement | null) => void;
  readonly typed: boolean;
};

export const FindSeatContext = createContext<FindSeat>({
  hold: () => {},
  typed: false,
});

export const useFindSeat = (): FindSeat => useContext(FindSeatContext);
