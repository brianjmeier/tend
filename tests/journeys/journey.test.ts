import { describe, expect, test } from "bun:test";

import { JOURNEYS } from "./index";
import { limited, walked, type Page, type Step } from "./journey";

const page: Page = {
  press: async () => {},
  write: async () => {},
  sees: async () => {},
  open: async () => {},
};

const step = (does: string, run: Step["run"]): Step => ({
  does,
  sees: `${does}, seen`,
  run,
});

const fine = async (): Promise<void> => {};

const evidence = { keep: async (name: string) => [`${name}.jpg`] };

describe("walking a journey", () => {
  test("passes with a picture of every step", async () => {
    expect(
      await walked([step("Open", fine), step("Say", fine)], page, evidence),
    ).toEqual({ kind: "passed", evidence: ["01-seen.jpg", "02-seen.jpg"] });
  });

  test("ends at the first step that fails, with what was done before it", async () => {
    const steps = [
      step("Open", fine),
      step("Say", async () => {
        throw new Error("nothing answered");
      }),
      step("Leave", async () => {
        throw new Error("never reached");
      }),
    ];
    expect(await walked(steps, page, evidence)).toEqual({
      kind: "failed",
      did: ["Open"],
      does: "Say",
      expected: "Say, seen",
      why: "nothing answered",
      evidence: ["01-seen.jpg", "02-failed.jpg"],
    });
  });

  test("still says why when the page is gone and no picture can be taken", async () => {
    const ran = await walked(
      [
        step("Open", async () => {
          throw new Error("the page closed");
        }),
      ],
      page,
      {
        keep: async () => {
          throw new Error("no page");
        },
      },
    );
    expect(ran).toMatchObject({ kind: "failed", why: "the page closed" });
    expect(ran.evidence).toEqual([]);
  });
});

test("a page that never answers ends the step it is stuck in", async () => {
  const stuck = step("Say", () =>
    limited(new Promise<void>(() => {}), 1, '"An answer" was not there'),
  );
  expect(await walked([stuck], page, evidence)).toMatchObject({
    kind: "failed",
    why: '"An answer" was not there',
  });
});

test("every journey has its own name, and a step says what it does and what is seen", () => {
  const names = JOURNEYS.map((one) => one.name);
  expect(new Set(names).size).toBe(names.length);
  for (const { steps } of JOURNEYS) {
    expect(steps.length).toBeGreaterThan(0);
    for (const one of steps) expect(one.does && one.sees).toBeTruthy();
  }
});
