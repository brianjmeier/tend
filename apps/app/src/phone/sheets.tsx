import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

export type SheetKind = "offer" | "errand" | "line" | "alerts";

const IN_FRONT_FIRST: readonly SheetKind[] = [
  "offer",
  "errand",
  "line",
  "alerts",
];

type Sheets = {
  readonly wants: (kind: SheetKind) => () => void;
  readonly front: () => SheetKind | null;
  readonly watch: (changed: () => void) => () => void;
};

const heldSheets = (): Sheets => {
  const wanting = new Map<SheetKind, number>();
  const watchers = new Set<() => void>();
  let front: SheetKind | null = null;
  const counted = (kind: SheetKind, by: 1 | -1): void => {
    wanting.set(kind, (wanting.get(kind) ?? 0) + by);
    front = IN_FRONT_FIRST.find((one) => (wanting.get(one) ?? 0) > 0) ?? null;
    watchers.forEach((changed) => changed());
  };
  return {
    wants: (kind) => {
      counted(kind, 1);
      return () => counted(kind, -1);
    },
    front: () => front,
    watch: (changed) => {
      watchers.add(changed);
      return () => watchers.delete(changed);
    },
  };
};

const SheetsContext = createContext<Sheets | null>(null);

export function OneSheet({ children }: { readonly children: ReactNode }) {
  const [held] = useState(heldSheets);
  return (
    <SheetsContext.Provider value={held}>{children}</SheetsContext.Provider>
  );
}

export const useSheet = (kind: SheetKind, wants: boolean): boolean => {
  const sheets = useContext(SheetsContext);
  if (sheets === null) throw new Error("A phone sheet is drawn in OneSheet");
  const front = useSyncExternalStore(sheets.watch, sheets.front);
  useLayoutEffect(
    () => (wants ? sheets.wants(kind) : undefined),
    [sheets, kind, wants],
  );
  return (
    wants &&
    (front === null ||
      IN_FRONT_FIRST.indexOf(front) >= IN_FRONT_FIRST.indexOf(kind))
  );
};
