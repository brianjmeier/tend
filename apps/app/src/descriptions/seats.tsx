import { createContext, useContext, type ReactNode } from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import type { PaneId } from "../shell/layout";

export type Seat = (tendy: TendyId) => ReactNode;

export type Talking = {
  readonly open: () => void;
  readonly fold: (() => void) | null;
};

export type Asked = "shown" | "left to the garden";

export type Transcript = "shown" | "hidden";

export type Shown = { readonly asks: Asked; readonly transcript: Transcript };

export type Beside = {
  readonly open: (tendy: TendyId) => void;
  readonly talk: ((tendy: TendyId, shown: Shown) => ReactNode) | null;
  readonly drawn: (
    tendy: TendyId,
    talking: Talking,
    pane: PaneId | null,
  ) => () => void;
};

export const NOTHING_BESIDE: Beside = {
  open: () => {},
  talk: null,
  drawn: () => () => {},
};

export type StepsAt = "folded" | "peeking";

export type Seats = {
  readonly update: ReactNode;
  readonly beside: Beside;
  readonly outlet: () => ReactNode;
  readonly theme: () => ReactNode;
  readonly steps: (at: StepsAt) => ReactNode;
  readonly toast: () => ReactNode;
};

const Seated = createContext<Seats | null>(null);

/** Grows a chat shrunk to its message box, so the conversation shows. One drawn at a fixed size has nothing to grow. */
export const MakeRoom = createContext<() => void>(() => {});

export const NO_SEATS =
  "What a description's talk seat holds is handed in where the description is drawn.";

export function SeatsIn({
  seats,
  children,
}: {
  readonly seats: Seats;
  readonly children: ReactNode;
}) {
  return <Seated.Provider value={seats}>{children}</Seated.Provider>;
}

export const useUpdateSeat = (): ReactNode => useContext(Seated)?.update;

export const useSeats = (): Seats => {
  const seats = useContext(Seated);
  if (seats === null) throw new Error(NO_SEATS);
  return seats;
};
