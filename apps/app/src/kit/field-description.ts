import { createContext, useContext } from "react";

export const FieldDescription = createContext<string | undefined>(undefined);

export const useFieldDescription = (): string | undefined =>
  useContext(FieldDescription);
