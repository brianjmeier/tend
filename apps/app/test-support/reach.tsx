import type { ReactElement, ReactNode } from "react";
import { render, type RenderResult } from "@testing-library/react";

import {
  ReachContext,
  WINDOW_REACH,
  type GardenReach,
} from "../src/kit/offered";
import { WordsContext, type Words } from "../src/transcript/markdown";
import { NO_TENDY_REFS } from "../src/transcript/tendy-refs";

const AT_THE_ROOT: Words = {
  open: () => {},
  copy: async () => {},
  file: async () => ({ kind: "opened" }),
  notice: () => {},
  tendies: NO_TENDY_REFS,
  machine: null,
};

export function Reached({
  reach,
  children,
}: {
  readonly reach: GardenReach;
  readonly children: ReactNode;
}) {
  return (
    <ReachContext.Provider value={reach}>{children}</ReachContext.Provider>
  );
}

export function OnTheMac({ children }: { readonly children: ReactNode }) {
  return (
    <WordsContext.Provider value={AT_THE_ROOT}>
      <Reached reach={WINDOW_REACH}>{children}</Reached>
    </WordsContext.Provider>
  );
}

export const renderOnTheMac = (ui: ReactElement): RenderResult =>
  render(ui, { wrapper: OnTheMac });
