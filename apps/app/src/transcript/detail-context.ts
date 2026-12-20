import { createContext, useContext } from "react";

import type { Detailed } from "./detail";

export type OpenDetail = (detailed: Detailed) => void;

export const DetailContext = createContext<OpenDetail | null>(null);

export const useDetail = (): OpenDetail => {
  const open = useContext(DetailContext);
  if (open === null)
    throw new Error("a transcript is drawn inside a DetailContext");
  return open;
};
