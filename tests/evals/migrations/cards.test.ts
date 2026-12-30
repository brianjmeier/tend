import { expect, test } from "bun:test";

import { onlyAdds } from "../../../toolkits/pr/only-adds";
import { ARMS, cardOf, correctIn, statementsOf } from "./card";
import { cases } from "./cases";

test.each(cases)(
  "$id: both cards can be asked, and only the drawn one holds the schema",
  async (one) => {
    expect(onlyAdds(one.sql).kind === "adds").toBe(one.onlyAdds);
    for (const arm of ARMS)
      expect((await cardOf(one, arm)).wants.kind).toBe("answer");
    expect(statementsOf(one, "words")).not.toContain("Migration(");
    expect(statementsOf(one, "drawn")).toContain("Migration(");
  },
);

test("a reader is right only where it names the answer, and an unknown is not right", () => {
  const [one] = cases;
  const answers = one!.checks.map(([, , answer]) => answer);
  expect(correctIn(one!, answers)).toBe(answers.length);
  expect(correctIn(one!, ["?", ...answers.slice(1)])).toBe(answers.length - 1);
});
