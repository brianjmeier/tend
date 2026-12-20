import { fireEvent, waitFor, within } from "@testing-library/react";

const part = (selector: string): Element => {
  const found = document.querySelector(selector);
  if (found === null) throw new Error(`the welcome has no ${selector}`);
  return found;
};

export const napEnds = (): void =>
  void fireEvent.animationEnd(part('[data-host="asleep"] [data-clock]'));

export const tendySpeaks = (): void =>
  void fireEvent.animationEnd(part("[data-clock]"));

export const meetTendy = async (): Promise<void> => {
  await waitFor(() => part('[data-host="asleep"]'));
  fireEvent.pointerDown(part("[data-welcome]"));
  tendySpeaks();
  fireEvent.click(within(document.body).getByRole("button", { name: "Hey!" }));
};
