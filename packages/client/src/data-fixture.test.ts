import { expect, test } from "bun:test";

import { decodeWith, list } from "../../protocol/src/decode";
import whole from "../../protocol/fixtures/data.json";
import { data } from "./index";

test("the data the page reads decodes the protocol's fixture of it and sends it back the same, so a change to what it reads changes the fixture and the wire's mark", () => {
  const decoded = decodeWith(list(data), whole);
  if (decoded.kind === "refused") throw new Error(decoded.why);
  expect(JSON.parse(JSON.stringify(decoded.value))).toEqual(whole as never);
});

test("a Tendy sent by a daemon from before Tend kept gardens of its own reads as no garden Tend keeps, so the app still shows it", () => {
  const first = (
    whole as unknown as readonly {
      tendies: readonly Record<string, unknown>[];
    }[]
  )[0]!;
  const { kept: _kept, ...older } = first.tendies[0]!;
  const decoded = decodeWith(data, { ...first, tendies: [older] });
  expect(
    decoded.kind === "decoded" ? decoded.value.tendies[0]!.kept : decoded.why,
  ).toEqual({ kind: "none" });
});
