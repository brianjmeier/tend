import { describe, expect, test } from "bun:test";

import { generationOf, UNKNOWN, V1, V2 } from "./generation";

describe("OpenCode generations", () => {
  test("recognizes 1.x, 2.x, and newer versions and falls back when the version cannot be read", () => {
    expect(generationOf("1.18.32")).toEqual(V1);
    expect(generationOf("opencode v1.18.32")).toEqual(V1);
    expect(generationOf("opencode v2.4.2")).toEqual(V2);
    expect(generationOf("2.4.2")).toEqual(V2);
    expect(generationOf("opencode v3.0.0-alpha.1")).toEqual(V2);
    expect(generationOf("unknown")).toEqual(UNKNOWN);
    expect(generationOf("")).toEqual(UNKNOWN);
  });
});
