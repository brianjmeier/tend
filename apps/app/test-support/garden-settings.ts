import { act, fireEvent, waitFor, within } from "@testing-library/react";
import { expect } from "bun:test";

import type { TendyId } from "../../../packages/protocol/src/index";

export const MORE_AS_HOME = / more as Home$/;

export const gardenShown = (garden: TendyId): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-garden-settings="${garden}"]`);

export const everyRowOf = async (garden: TendyId): Promise<void> => {
  const more = await waitFor(() => {
    const shown = gardenShown(garden)!;
    const found = within(shown).queryByRole("button", { name: MORE_AS_HOME });
    expect(
      found !== null || shown.querySelector("[data-setting]") !== null,
    ).toBe(true);
    return found;
  });
  if (more !== null) await act(async () => void fireEvent.click(more));
  await waitFor(() =>
    expect(gardenShown(garden)!.querySelector("[data-setting]")).not.toBeNull(),
  );
};
