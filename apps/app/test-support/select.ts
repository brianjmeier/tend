import { act, fireEvent, within } from "@testing-library/react";

const press = (element: HTMLElement): void => {
  fireEvent.pointerDown(element, { pointerType: "mouse", button: 0 });
  fireEvent.mouseDown(element, { button: 0 });
  fireEvent.pointerUp(element, { pointerType: "mouse", button: 0 });
  fireEvent.mouseUp(element, { button: 0 });
  fireEvent.click(element);
};

const listOf = async (trigger: HTMLElement): Promise<HTMLElement> => {
  if (trigger.getAttribute("aria-expanded") !== "true")
    await act(async () => press(trigger));
  return within(document.body).getByRole("listbox", {
    name: trigger.getAttribute("aria-label") ?? undefined,
  });
};

export const optionsIn = async (
  trigger: HTMLElement,
): Promise<readonly string[]> => {
  const list = await listOf(trigger);
  const labels = within(list)
    .getAllByRole("option")
    .map((one) => one.textContent ?? "");
  await act(async () => void fireEvent.keyDown(list, { key: "Escape" }));
  return labels;
};

export const chooseOption = async (
  trigger: HTMLElement,
  label: string,
): Promise<void> => {
  const list = await listOf(trigger);
  await act(async () =>
    press(within(list).getByRole("option", { name: label })),
  );
};
