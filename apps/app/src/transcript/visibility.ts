import { createContext, useContext, useEffect, useRef, useState } from "react";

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

export const useFollowedWhenShown = (
  following: boolean,
  follow: () => void,
): void => {
  const visibility = useVisibility();
  const now = useRef(following);
  const back = useRef(follow);
  useEffect(() => {
    now.current = following;
    back.current = follow;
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
