import { act, fireEvent, waitFor, within } from "@testing-library/react";

import { openMenu } from "./dom";

export const chooseIn = async (
  container: HTMLElement,
  more: string,
  item: string,
): Promise<void> => {
  await act(async () =>
    openMenu(
      within(container).getByRole("button", { name: `More for ${more}` }),
    ),
  );
  await act(
    async () =>
      void fireEvent.click(
        within(document.body).getByRole("menuitem", { name: item }),
      ),
  );
};

export const offeredIn = async (
  container: HTMLElement,
  more: string,
): Promise<readonly string[]> => {
  const trigger = within(container).queryByRole("button", {
    name: `More for ${more}`,
  });
  if (trigger === null) return [];
  await act(async () => openMenu(trigger));
  const menu = within(document.body).getByRole("menu", {
    name: `More for ${more}`,
  });
  const items = within(menu)
    .getAllByRole("menuitem")
    .map((one) => one.textContent ?? "");
  await act(async () => void fireEvent.keyDown(menu, { key: "Escape" }));
  return items;
};

export const chooseForAccount = async (
  container: HTMLElement,
  program: string,
  more: string,
  item: string,
): Promise<void> => {
  const part = await waitFor(() => {
    const found = container.querySelector<HTMLElement>(
      `[data-account-program="${program}"]`,
    );
    if (found === null) throw new Error(`${program} is not drawn yet`);
    return found;
  });
  const opener = part.querySelector(
    "[data-program-row] [aria-expanded='false']:not([aria-haspopup])",
  );
  if (opener !== null) await act(async () => void fireEvent.click(opener));
  await chooseIn(part, more, item);
};
