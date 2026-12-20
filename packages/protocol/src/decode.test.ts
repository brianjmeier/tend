import { expect, test } from "bun:test";

import { declaredIn, decodedOr, list, text } from "./decode";

test("a value that does not decode is answered by the fallback, and one that does is itself", () => {
  expect(decodedOr(list(text), ["jam"], [])).toEqual(["jam"]);
  expect(decodedOr(list(text), null, [])).toEqual([]);
  expect(decodedOr(list(text), ["jam", 3], ["none"])).toEqual(["none"]);
});

test("a record read by a written name gives only what it declares: constructor, toString and __proto__ read as nothing unless the record names them itself", () => {
  const tools: { readonly [name: string]: number } = { peek: 1 };
  const naming: { readonly [name: string]: number } = JSON.parse(
    '{"constructor": 2, "__proto__": 3}',
  );
  expect([
    ["peek", "constructor", "toString", "__proto__", "hasOwnProperty"].map(
      (name) => declaredIn(tools, name),
    ),
    declaredIn(naming, "constructor"),
    declaredIn(naming, "__proto__"),
  ]).toEqual([[1, null, null, null, null], 2, 3]);
});
