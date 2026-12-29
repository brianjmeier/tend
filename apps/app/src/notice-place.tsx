import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

import { useTouched } from "./screen/on-screen";
import { useScroll } from "./transcript/scroll";

type Place = {
  readonly element: HTMLElement;
  readonly stands: "beside a message box" | "over the page";
};

type Hold = (place: Place) => () => void;

const NOWHERE: Hold = () => () => {};

const NoticePlaces = createContext<Hold>(NOWHERE);

const PlaceAbove = createContext<RefObject<HTMLDivElement | null> | null>(null);

/** In the window the host has no box of its own, so the notices stand in the page's corner as its own children. */
const HOST_CLASS =
  "pointer-events-none contents max-h-full min-h-0 flex-col items-center gap-2 overflow-y-auto touch:flex has-[>:not(:empty)]:py-2";

const noticesHost = (): HTMLDivElement => {
  const host = document.createElement("div");
  host.className = HOST_CLASS;
  host.dataset.noticesHost = "";
  return host;
};

const chosenOf = (places: readonly Place[]): Place | undefined =>
  places.filter((one) => one.stands === "beside a message box").at(-1) ??
  places[0];

/** Keeps the notices mounted in one element, which stands in the best place the drawn screen offers. */
export function NoticesIn({
  notices,
  children,
}: {
  readonly notices: ReactNode;
  readonly children: ReactNode;
}) {
  const [host] = useState(noticesHost);
  const [places, setPlaces] = useState<readonly Place[]>([]);
  const hold = useCallback<Hold>((place) => {
    setPlaces((was) => [...was, place]);
    return () => setPlaces((was) => was.filter((one) => one !== place));
  }, []);
  const element = chosenOf(places)?.element ?? null;
  useLayoutEffect(() => element?.append(host), [element, host]);
  return (
    <NoticePlaces.Provider value={hold}>
      {children}
      {createPortal(notices, host)}
    </NoticePlaces.Provider>
  );
}

/** What is drawn inside offers no place: the notices stand in the one given, or elsewhere on this screen. */
export function NoticesElsewhere({
  when,
  above,
  children,
}: {
  readonly when: boolean;
  readonly above: RefObject<HTMLDivElement | null> | null;
  readonly children: ReactNode;
}) {
  const outside = useContext(NoticePlaces);
  return (
    <NoticePlaces.Provider value={when ? NOWHERE : outside}>
      <PlaceAbove.Provider value={above}>{children}</PlaceAbove.Provider>
    </NoticePlaces.Provider>
  );
}

/** Tells a talk by how much the notices above it pushed its top down, or let it go back up. */
export const usePushedDown = (pushed: (by: number) => void): void => {
  const above = useContext(PlaceAbove);
  const scroll = useScroll();
  const latest = useRef(pushed);
  latest.current = pushed;
  useLayoutEffect(() => {
    const place = above?.current ?? null;
    if (place === null) return;
    let tall = scroll.size(place).height;
    return scroll.resized(place, () => {
      const was = tall;
      tall = scroll.size(place).height;
      if (tall !== was) latest.current(tall - was);
    });
  }, [above, scroll]);
};

/** In the window a message box offers no place: there notices only float over the page. */
export function NoticePlace({
  stands,
  className,
  style,
  at,
}: {
  readonly stands: Place["stands"];
  readonly className: string;
  readonly style?: CSSProperties;
  readonly at?: RefObject<HTMLDivElement | null>;
}) {
  const hold = useContext(NoticePlaces);
  const own = useRef<HTMLDivElement | null>(null);
  const place = at ?? own;
  const offered = useTouched() || stands === "over the page";
  useLayoutEffect(() => {
    const element = place.current;
    return element === null ? undefined : hold({ element, stands });
  }, [hold, place, stands, offered]);
  if (!offered) return null;
  return (
    <div
      ref={place}
      data-notice-place={stands}
      className={`pointer-events-none flex flex-col ${className}`}
      style={style}
    />
  );
}
