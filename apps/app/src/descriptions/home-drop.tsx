import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";

export type HomeSeat = {
  readonly garden: TendyId;
  readonly element: HTMLElement;
};

export type HomeDrop = {
  readonly seat: RefObject<HomeSeat | null>;
  readonly aimed: boolean;
  readonly aim: (garden: TendyId | null) => void;
};

const HomeDropContext = createContext<HomeDrop | null>(null);

export function HomeDropIn({ children }: { readonly children: ReactNode }) {
  const seat = useRef<HomeSeat | null>(null);
  const [aimed, setAimed] = useState(false);
  const aim = useCallback(
    (garden: TendyId | null) =>
      setAimed(garden !== null && garden === seat.current?.garden),
    [],
  );
  const drop = useMemo(() => ({ seat, aimed, aim }), [aimed, aim]);
  return (
    <HomeDropContext.Provider value={drop}>{children}</HomeDropContext.Provider>
  );
}

export const useHomeDrop = (): HomeDrop | null => useContext(HomeDropContext);
