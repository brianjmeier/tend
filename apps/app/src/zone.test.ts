import { expect, test } from "bun:test";

import { refusal } from "../../../packages/client/src/index";
import { zoneTeller } from "./zone";

const teller = (
  failing: readonly string[],
  refused: readonly string[] = [],
) => {
  let zone = "Europe/Zurich";
  const written: string[] = [];
  const said: string[] = [];
  const tell = zoneTeller({
    zone: () => zone,
    write: async (one) => {
      written.push(one);
      if (failing.includes(one)) throw new Error("the daemon is restarting");
      return refused.includes(one)
        ? refusal("unreachable", "Tend is not reachable")
        : null;
    },
    said: (why) => said.push(why),
  });
  return { tell, written, said, move: (to: string) => void (zone = to) };
};

const settled = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

test("the page writes the person's zone the first time and again only when it differs from the last one written", async () => {
  const { tell, written, move } = teller([]);
  tell();
  tell();
  move("America/New_York");
  tell();
  tell();
  move("Europe/Zurich");
  tell();
  await settled();
  expect(written).toEqual([
    "Europe/Zurich",
    "America/New_York",
    "Europe/Zurich",
  ]);
});

test("a write that fails is said and made again at the next focus, without waiting on the first", async () => {
  const { tell, written, said } = teller(["Europe/Zurich"]);
  tell();
  await settled();
  tell();
  await settled();
  expect([written, said]).toEqual([
    ["Europe/Zurich", "Europe/Zurich"],
    [
      "the page could not tell Tend its time zone",
      "the page could not tell Tend its time zone",
    ],
  ]);
});

test("a write the daemon cannot be reached for is said and made again at the next focus", async () => {
  const { tell, written, said } = teller([], ["Europe/Zurich"]);
  tell();
  await settled();
  tell();
  await settled();
  expect([written, said]).toEqual([
    ["Europe/Zurich", "Europe/Zurich"],
    [
      "the page could not tell Tend its time zone",
      "the page could not tell Tend its time zone",
    ],
  ]);
});
