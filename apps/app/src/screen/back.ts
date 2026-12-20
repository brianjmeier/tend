import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

type Dismiss = () => void;
type Register = (dismiss: Dismiss) => () => void;

export const TouchSheets = createContext<Register | null>(null);

export const useSheetBack = (dismiss: Dismiss | null): boolean => {
  const register = useContext(TouchSheets);
  const latest = useRef(dismiss);
  latest.current = dismiss;
  const open = dismiss !== null;
  useEffect(() => {
    if (register !== null && open) return register(() => latest.current?.());
  }, [register, open]);
  return register !== null;
};

export const useTouchBack = (
  active: boolean,
  depth: number,
  onBack: () => void,
): Register | null => {
  const [sheets, setSheets] = useState<readonly Dismiss[]>([]);
  const register = useCallback<Register>((dismiss) => {
    setSheets((held) => [...held, dismiss]);
    return () => setSheets((held) => held.filter((one) => one !== dismiss));
  }, []);
  const layers = depth + sheets.length;
  const held = useRef(0);
  const latest = useRef(onBack);
  latest.current = sheets.at(-1) ?? onBack;

  useEffect(() => {
    if (!active) {
      held.current = 0;
      return;
    }
    while (held.current < layers) {
      held.current += 1;
      window.history.pushState({ tend: "back", depth: held.current }, "");
    }
    if (layers === 0) held.current = 0;
  }, [active, layers]);

  useEffect(() => {
    if (!active) return;
    const popped = (): void => {
      if (held.current <= 0) return;
      held.current -= 1;
      latest.current();
    };
    window.addEventListener("popstate", popped);
    return () => window.removeEventListener("popstate", popped);
  }, [active]);
  return active ? register : null;
};
