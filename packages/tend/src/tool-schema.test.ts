import { describe, expect, test } from "bun:test";

import {
  expandToJsonSchema,
  validateToolInput,
  validateInputSchema,
} from "./tool-schema";

describe("validateInputSchema — the §6 grammar, exactly", () => {
  test("shorthand and object nodes are both spoken", () => {
    expect(() =>
      validateInputSchema({
        url: "string",
        draft: { type: "boolean", optional: true },
        count: { type: "number", enum: [1, 2, 3] },
        labels: { type: "array", items: "string", optional: true },
        reviewer: {
          type: "object",
          optional: true,
          properties: {
            login: "string",
            role: { type: "string", enum: ["lead", "peer"] },
          },
        },
      }),
    ).not.toThrow();
  });

  test("an unknown node keyword is refused, named", () => {
    expect(() =>
      validateInputSchema({ url: { type: "string", default: "x" } as never }),
    ).toThrow(/default/);
  });

  test("an unknown type is refused", () => {
    expect(() =>
      validateInputSchema({ when: { type: "date" } as never }),
    ).toThrow(/date/);
  });

  test("enum must fit the scalar it decorates", () => {
    expect(() =>
      validateInputSchema({
        level: { type: "number", enum: ["high"] } as never,
      }),
    ).toThrow(/enum/);
    expect(() =>
      validateInputSchema({ flag: { type: "boolean", enum: [true] } as never }),
    ).toThrow(/enum/);
  });

  test("arrays need items, objects need properties — full nodes at any depth", () => {
    expect(() =>
      validateInputSchema({ list: { type: "array" } as never }),
    ).toThrow(/items/);
    expect(() =>
      validateInputSchema({ shape: { type: "object" } as never }),
    ).toThrow(/properties/);
    expect(() =>
      validateInputSchema({
        deep: {
          type: "array",
          items: {
            type: "object",
            properties: { bad: { type: "mystery" } as never },
          },
        },
      }),
    ).toThrow(/mystery/);
  });
});

describe("validateToolInput", () => {
  const schema = {
    url: "string",
    draft: { type: "boolean", optional: true },
    priority: { type: "number", enum: [1, 2] },
    labels: { type: "array", items: "string", optional: true },
  } as const;

  test("a valid invocation decodes, optionals absent", () => {
    expect(
      validateToolInput(schema, { url: "https://x", priority: 2 }),
    ).toEqual({ url: "https://x", priority: 2 });
  });

  test("absent optional means absent; present optional decodes", () => {
    expect(
      validateToolInput(schema, {
        url: "u",
        priority: 1,
        draft: true,
        labels: ["a", "b"],
      }),
    ).toEqual({ url: "u", priority: 1, draft: true, labels: ["a", "b"] });
  });

  test("a missing required field is refused before run is called, naming it", () => {
    expect(() => validateToolInput(schema, { priority: 1 })).toThrow(/url/);
  });

  test("a missing choice teaches its enum and declared meaning", () => {
    expect(() =>
      validateToolInput(
        {
          relationship: {
            type: "string",
            enum: ["child", "sibling"],
            description:
              "child stays under this worker; sibling becomes a top-level peer.",
          },
        },
        {},
      ),
    ).toThrow(
      'The input is missing "relationship". Choose one of "child" or "sibling". child stays under this worker; sibling becomes a top-level peer.',
    );
  });

  test("an unknown key is refused like the wire envelope's", () => {
    expect(() =>
      validateToolInput(schema, { url: "u", priority: 1, extra: true }),
    ).toThrow(/extra/);
  });

  test("enum membership is enforced", () => {
    expect(() => validateToolInput(schema, { url: "u", priority: 9 })).toThrow(
      /priority/,
    );
  });

  test("depth is honored: required inside nested objects, typed array items", () => {
    const nested = {
      reviewer: {
        type: "object",
        properties: {
          login: "string",
          weight: { type: "number", optional: true },
        },
      },
    } as const;
    expect(() =>
      validateToolInput(nested, { reviewer: { weight: 2 } }),
    ).toThrow(/login/);
    expect(() =>
      validateToolInput(schema, { url: "u", priority: 1, labels: ["ok", 3] }),
    ).toThrow(/labels\[1\]/);
  });

  test("prototype-named fields decode as inert own data at every depth", () => {
    const schema = JSON.parse(`{
      "__proto__":"string",
      "constructor":"string",
      "toString":"string",
      "nested":{"type":"object","properties":{
        "__proto__":"string",
        "constructor":"string",
        "toString":"string"
      }}
    }`);
    const input = JSON.parse(`{
      "__proto__":"top proto",
      "constructor":"top constructor",
      "toString":"top string",
      "nested":{
        "__proto__":"nested proto",
        "constructor":"nested constructor",
        "toString":"nested string"
      }
    }`);
    const expanded = expandToJsonSchema(schema);
    const decoded = validateToolInput(schema, input);
    const nested = decoded.nested as Record<string, unknown>;

    expect(Object.keys(expanded.properties!)).toContain("__proto__");
    expect(Object.keys(expanded.properties!.nested!.properties!)).toContain(
      "__proto__",
    );
    expect(Object.getPrototypeOf(expanded.properties!)).toBeNull();
    expect(
      Object.getPrototypeOf(expanded.properties!.nested!.properties!),
    ).toBeNull();
    expect(Object.getPrototypeOf(decoded)).toBeNull();
    expect(Object.getPrototypeOf(nested)).toBeNull();
    expect(decoded).toEqual(input);
    expect(Object.keys(decoded)).toEqual(Object.keys(input));
    expect(Object.keys(nested)).toEqual(Object.keys(input.nested));
  });

  test("its established refusal copy stays exact at root and depth", () => {
    const messageFrom = (run: () => unknown): string => {
      try {
        run();
      } catch (error) {
        return error instanceof Error
          ? (error.message.split(" This tool now takes ")[0] ?? "")
          : String(error);
      }
      throw new Error("the tool input unexpectedly passed");
    };
    const nested = {
      reviewer: {
        type: "object",
        properties: { login: "string" },
      },
      labels: { type: "array", items: "string" },
      priority: { type: "number", enum: [1, 2] },
    } as const;

    expect(messageFrom(() => validateToolInput(nested, null))).toBe(
      "The tool input must be a JSON object.",
    );
    expect(
      messageFrom(() =>
        validateToolInput(nested, {
          reviewer: { login: "x" },
          labels: [],
          priority: 1,
          extra: true,
        }),
      ),
    ).toBe('The input carries an unknown key "extra".');
    expect(
      messageFrom(() => validateToolInput(nested, { labels: [], priority: 1 })),
    ).toBe('The input is missing "reviewer".');
    expect(
      messageFrom(() =>
        validateToolInput(nested, {
          reviewer: null,
          labels: [],
          priority: 1,
        }),
      ),
    ).toBe("reviewer must be an object.");
    expect(
      messageFrom(() =>
        validateToolInput(nested, {
          reviewer: { login: "x", extra: true },
          labels: [],
          priority: 1,
        }),
      ),
    ).toBe('reviewer carries an unknown key "extra".');
    expect(
      messageFrom(() =>
        validateToolInput(nested, {
          reviewer: {},
          labels: [],
          priority: 1,
        }),
      ),
    ).toBe('The input is missing "reviewer.login".');
    expect(
      messageFrom(() =>
        validateToolInput(nested, {
          reviewer: { login: "x" },
          labels: null,
          priority: 1,
        }),
      ),
    ).toBe("labels must be an array.");
    expect(
      messageFrom(() =>
        validateToolInput(nested, {
          reviewer: { login: 1 },
          labels: [],
          priority: 1,
        }),
      ),
    ).toBe("reviewer.login must be a string.");
    expect(
      messageFrom(() =>
        validateToolInput(nested, {
          reviewer: { login: "x" },
          labels: [],
          priority: 3,
        }),
      ),
    ).toBe("priority must be one of 1, 2.");
  });

  test("unknown keys win before value decoding and output follows schema order", () => {
    const orderedSchema = {
      first: "string",
      nested: {
        type: "object",
        properties: { left: "string", right: "number" },
      },
      last: "boolean",
    } as const;
    const input = {
      last: true,
      nested: { right: 2, left: "one" },
      first: "start",
    };
    const decoded = validateToolInput(orderedSchema, input);

    expect(Object.keys(decoded)).toEqual(["first", "nested", "last"]);
    expect(Object.keys(decoded.nested as Record<string, unknown>)).toEqual([
      "left",
      "right",
    ]);
    expect(() =>
      validateToolInput(orderedSchema, {
        first: 1,
        surprise: true,
        nested: { left: "one", right: 2 },
        last: true,
      }),
    ).toThrow('The input carries an unknown key "surprise".');
    expect(() =>
      validateToolInput(orderedSchema, {
        first: "start",
        nested: { left: 1, surprise: true, right: 2 },
        last: true,
      }),
    ).toThrow('nested carries an unknown key "surprise".');
  });

  test("array nodes decode indexes without public hooks or sparse omissions", () => {
    const schema = {
      labels: { type: "array", items: "string" },
    } as const;
    const labels = ["ready"];
    Object.defineProperty(labels, "map", {
      get() {
        throw new Error("action array map was read");
      },
    });

    expect(validateToolInput(schema, { labels })).toEqual({
      labels: ["ready"],
    });
    expect(() =>
      validateToolInput(schema, { labels: new Array<string>(1) }),
    ).toThrow("labels[0] must be a string.");
  });
});

describe("expandToJsonSchema", () => {
  test("shorthand expands to its object node, mechanically", () => {
    expect(
      expandToJsonSchema({
        url: "string",
        draft: {
          type: "boolean",
          optional: true,
          description: "No review yet.",
        },
      }),
    ).toEqual({
      type: "object",
      additionalProperties: false,
      required: ["url"],
      properties: {
        url: { type: "string" },
        draft: { type: "boolean", description: "No review yet." },
      },
    });
  });

  test("a custom field describes its own use without changing the shared schema for other fields", () => {
    const mode = { type: "string", enum: ["visual", "none"] } as const;
    const schema = { ...mode, description: "How to present the work." };
    const description = "Draw the trade-offs on the question.";
    const expanded = expandToJsonSchema({
      argument: { type: "schema", schema: mode, description },
      decision: { type: "schema", schema, description },
      report: { type: "schema", schema, optional: true },
    });
    expect(expanded.properties).toEqual({
      argument: { ...mode, description },
      decision: { ...mode, description },
      report: { ...mode, description: "How to present the work." },
    });
    expect(expanded.required).toEqual(["argument", "decision"]);
  });

  test("nesting and enums survive the trip", () => {
    expect(
      expandToJsonSchema({
        reviewers: {
          type: "array",
          items: { type: "object", properties: { login: "string" } },
        },
        level: { type: "string", enum: ["lead", "peer"] },
      }),
    ).toEqual({
      type: "object",
      additionalProperties: false,
      required: ["reviewers", "level"],
      properties: {
        reviewers: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["login"],
            properties: { login: { type: "string" } },
          },
        },
        level: { type: "string", enum: ["lead", "peer"] },
      },
    });
  });
});

describe("a refused input names the shape the tool takes now", () => {
  const workersSchema = {
    workers: {
      type: "array",
      items: {
        type: "object",
        properties: {
          by: { type: "string", enum: ["slot", "tendyId", "workerId"] },
          id: "string",
          reach: { type: "string", enum: ["one", "tree"], optional: true },
        },
      },
    },
    confirmed: { type: "boolean", optional: true },
  } as const;

  test("an unknown key names the current shape and that the tool list may be older", () => {
    let refused: unknown;
    try {
      validateToolInput(workersSchema, { by: "slot", id: "x" });
    } catch (error) {
      refused = error;
    }
    expect((refused as Error).message).toBe(
      `The input carries an unknown key "by". This tool now takes {workers: [{by: 'slot'|'tendyId'|'workerId', id: string, reach?: 'one'|'tree'}], confirmed?: boolean}. Your tool list may be older than this daemon; re-read it.`,
    );
    expect((refused as { code?: unknown }).code).toBe("input-shape");
  });

  test("a missing field and a wrong type name the current shape without blaming the tool list", () => {
    expect(() => validateToolInput(workersSchema, {})).toThrow(
      `The input is missing "workers". This tool now takes {workers: [{by:`,
    );
    expect(() =>
      validateToolInput(workersSchema, { workers: [{ by: "slot", id: 1 }] }),
    ).toThrow(
      "workers[0].id must be a string. This tool now takes {workers: [{by:",
    );
    expect(() => validateToolInput(workersSchema, {})).not.toThrow(
      "may be older",
    );
  });

  test("a long shape is cut near 600 characters", () => {
    const wide = Object.fromEntries(
      Array.from({ length: 80 }, (_, index) => [
        `field${index}`,
        "string" as const,
      ]),
    );
    expect(() => validateToolInput(wide, {})).toThrow(
      'The input is missing "field0". field0 takes string.',
    );
    let refused: unknown;
    try {
      validateToolInput(wide, { field0: 1 });
    } catch (error) {
      refused = error;
    }
    const hint =
      (refused as Error).message.split("This tool now takes ")[1] ?? "";
    expect(hint.length).toBeLessThanOrEqual(601);
    expect(hint.endsWith("….")).toBe(true);
  });
});
