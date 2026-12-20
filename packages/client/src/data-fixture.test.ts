import { expect, test } from "bun:test";

import { decodeWith, list } from "../../protocol/src/decode";
import whole from "../../protocol/fixtures/data.json";
import { data } from "./index";

test("the data the page reads decodes the protocol's fixture of it and sends it back the same, so a change to what it reads changes the fixture and the wire's mark", () => {
  const decoded = decodeWith(list(data), whole);
  if (decoded.kind === "refused") throw new Error(decoded.why);
  expect(JSON.parse(JSON.stringify(decoded.value))).toEqual(whole as never);
});
