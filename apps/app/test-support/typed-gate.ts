import { act, fireEvent, within } from "@testing-library/react";

import { GATE_WORDS } from "../../../packages/protocol/src/index";

export const typedInto = (cover: HTMLElement, words: string): Promise<void> =>
  act(
    async () =>
      void fireEvent.change(within(cover).getByRole("textbox"), {
        target: { value: words },
      }),
  );

export const changeIn = (cover: HTMLElement): HTMLElement =>
  within(cover).getByRole("button", { name: "Change" });

export const letThrough = async (cover: HTMLElement): Promise<void> => {
  await typedInto(cover, GATE_WORDS);
  await act(async () => void fireEvent.click(changeIn(cover)));
};
