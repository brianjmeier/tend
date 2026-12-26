import { createContext, useContext } from "react";

import { DESKTOP, type Screen } from "./screen";

/** What this page is drawn on, as `screenOf` measured it. Every part that looks another way on a phone or under a finger asks here. */
export const ScreenContext = createContext<Screen>(DESKTOP);

const useKind = (): Screen["kind"] => useContext(ScreenContext).kind;

export const useOnPhone = (): boolean => useKind() === "phone";

export const useOnTablet = (): boolean => useKind() === "tablet";

export const useTouched = (): boolean => useKind() !== "desktop";
