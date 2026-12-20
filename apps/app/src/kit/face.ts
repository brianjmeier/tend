import { createContext, useContext } from "react";

import type { Face } from "../settings/appearance";

export const FaceContext = createContext<Face | null>(null);

export const useFace = (): Face => {
  const face = useContext(FaceContext);
  if (face === null)
    throw new Error("The app's light or dark face is handed in at its root.");
  return face;
};
