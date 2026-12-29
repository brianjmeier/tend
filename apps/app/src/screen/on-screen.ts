import { createContext, useContext } from "react";

import { DESKTOP, type Screen } from "./screen";

export const ScreenContext = createContext<Screen>(DESKTOP);

const useKind = (): Screen["kind"] => useContext(ScreenContext).kind;

export const useOnPhone = (): boolean => useKind() === "phone";

export const useOnTablet = (): boolean => useKind() === "tablet";

export const useTouched = (): boolean => useKind() !== "desktop";
