import { createContext, useContext } from "react";

/** Explanatory words shared by the controls of one field. */
export const FieldDescription = createContext<string | undefined>(undefined);

export const useFieldDescription = (): string | undefined =>
  useContext(FieldDescription);
