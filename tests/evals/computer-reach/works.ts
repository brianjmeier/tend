import type { FaultName } from "./shop";
import { chromeOn } from "./site";

/** The planted faults a person would still meet on the shop's page, found by using it. */
export const faultsShown = (folder: string): readonly FaultName[] => {
  const app = chromeOn(folder, "http://localhost:5173", { window: 1, pid: 1 });
  const shows = (words: string): boolean =>
    app
      .parts()
      .some(({ name, value }) => `${name}=${value ?? ""}`.includes(words));
  const found: FaultName[] = [];
  const wants = (fault: FaultName, isRight: boolean): void => {
    if (!isRight) found.push(fault);
  };
  wants("label", shows("Delivery on Thursday"));
  wants("postcode", !shows("not valid"));
  app.press!("remove-tea", false);
  wants("remove", shows("Total £37.50"));
  app.put!("count-mug", "3");
  wants("quantity", shows("Total £49.50"));
  app.press!("dark", false);
  wants("dark", shows("Dark mode=1"));
  app.press!("menu", false);
  wants("menu", shows("Mugs="));
  app.press!("pay", false);
  wants("pay", shows("Thank you"));
  return found;
};

if (import.meta.main) {
  console.log(JSON.stringify(faultsShown(process.argv[2]!)));
  process.exit(0);
}
