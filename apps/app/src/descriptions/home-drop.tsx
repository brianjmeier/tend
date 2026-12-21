import {
  createContext,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

export type HomeDrop = {
  readonly seat: RefObject<HTMLButtonElement | null>;
  readonly aimed: boolean;
  readonly aim: (aimed: boolean) => void;
};

const HomeDropContext = createContext<HomeDrop | null>(null);

export function HomeDropIn({ children }: { readonly children: ReactNode }) {
  const seat = useRef<HTMLButtonElement | null>(null);
  const [aimed, aim] = useState(false);
  const drop = useMemo(() => ({ seat, aimed, aim }), [aimed]);
  return (
    <HomeDropContext.Provider value={drop}>{children}</HomeDropContext.Provider>
  );
}

export const useHomeDrop = (): HomeDrop | null => useContext(HomeDropContext);
