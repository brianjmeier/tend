import {
  createContext,
  useContext,
  type ComponentType,
  type ReactNode,
} from "react";

import {
  GardenCover,
  WindowCover,
  type Covering,
} from "./parts/overlay/covering";

export type Place = { readonly Cover: ComponentType<Covering> };

export const IN_THE_WINDOW: Place = { Cover: WindowCover };

export const IN_THE_GARDEN: Place = { Cover: GardenCover };

const Placed = createContext<Place | null>(null);

const NO_PLACE =
  "Where a description's overlays mount is handed in where the description is drawn.";

export function OverlaysIn({
  place,
  children,
}: {
  readonly place: Place;
  readonly children: ReactNode;
}) {
  return <Placed.Provider value={place}>{children}</Placed.Provider>;
}

export const usePlaceHere = (): Place | null => useContext(Placed);

export const usePlace = (): Place => {
  const place = usePlaceHere();
  if (place === null) throw new Error(NO_PLACE);
  return place;
};

export function Cover(covering: Covering) {
  const { Cover: Placed } = usePlace();
  return <Placed {...covering} />;
}
