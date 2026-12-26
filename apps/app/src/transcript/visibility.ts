import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { useOnPhone } from "../screen/on-screen";

export type Seen = "hidden" | "shown";

export type Visibility = {
  readonly watch: (changed: (seen: Seen) => void) => () => void;
  readonly box: (
    element: HTMLElement,
    changed: (seen: Seen) => void,
  ) => () => void;
};

export const VisibilityContext = createContext<Visibility | null>(null);

export const useVisibility = (): Visibility => {
  const visibility = useContext(VisibilityContext);
  if (visibility === null)
    throw new Error(
      "a page that follows its newest row is drawn inside a VisibilityContext",
    );
  return visibility;
};

export const usePhoneVisibility = (visibility: Visibility): Seen | null => {
  const onPhone = useOnPhone();
  const [seen, setSeen] = useState<Seen>("hidden");
  useLayoutEffect(() => {
    if (onPhone) return visibility.watch(setSeen);
  }, [onPhone, visibility]);
  return onPhone ? seen : null;
};

export const useWhenShownAgain = (
  active: boolean,
  shownAgain: () => void,
): void => {
  const visibility = useVisibility();
  const now = useRef(active);
  const back = useRef(shownAgain);
  useEffect(() => {
    now.current = active;
    back.current = shownAgain;
  });
  useEffect(() => {
    let left = false;
    return visibility.watch((seen) => {
      if (seen === "hidden") left = now.current;
      if (seen === "shown" && left) back.current();
    });
  }, [visibility]);
};

export const useBoxSeen = (element: HTMLElement | null): Seen => {
  const visibility = useVisibility();
  const [seen, setSeen] = useState<Seen>("hidden");
  useEffect(() => {
    if (element === null) return setSeen("hidden");
    return visibility.box(element, setSeen);
  }, [visibility, element]);
  return seen;
};
