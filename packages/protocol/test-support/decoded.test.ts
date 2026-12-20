import { describe, expect, test } from "bun:test";
import { list, text } from "../src/index";
import { decoded } from "./decoded";

describe("decoded", () => {
  test("gives the value its decoder reads", () => {
    expect(decoded(list(text), ["a", "b"])).toEqual(["a", "b"]);
  });

  test("fails in words, naming what the decoder refused, when the value does not decode", () => {
    expect(() => decoded(list(text), ["a", 1])).toThrow(
      "what came back does not decode: value[1] must be a string",
    );
  });
});
