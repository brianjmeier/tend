import { describe, expect, test } from "bun:test"

import {
  expandToJsonSchema,
  validateCommandInput,
  validateInputSchema,
} from "./command-schema"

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
          properties: { login: "string", role: { type: "string", enum: ["lead", "peer"] } },
        },
      }),
    ).not.toThrow()
  })

  test("an unknown node keyword is refused, named", () => {
    expect(() =>
      validateInputSchema({ url: { type: "string", default: "x" } as never }),
    ).toThrow(/default/)
  })

  test("an unknown type is refused", () => {
    expect(() =>
      validateInputSchema({ when: { type: "date" } as never }),
    ).toThrow(/date/)
  })

  test("enum must fit the scalar it decorates", () => {
    expect(() =>
      validateInputSchema({ level: { type: "number", enum: ["high"] } as never }),
    ).toThrow(/enum/)
    expect(() =>
      validateInputSchema({ flag: { type: "boolean", enum: [true] } as never }),
    ).toThrow(/enum/)
  })

  test("arrays need items, objects need properties — full nodes at any depth", () => {
    expect(() =>
      validateInputSchema({ list: { type: "array" } as never }),
    ).toThrow(/items/)
    expect(() =>
      validateInputSchema({ shape: { type: "object" } as never }),
    ).toThrow(/properties/)
    expect(() =>
      validateInputSchema({
        deep: {
          type: "array",
          items: { type: "object", properties: { bad: { type: "mystery" } as never } },
        },
      }),
    ).toThrow(/mystery/)
  })
})

describe("validateCommandInput", () => {
  const schema = {
    url: "string",
    draft: { type: "boolean", optional: true },
    priority: { type: "number", enum: [1, 2] },
    labels: { type: "array", items: "string", optional: true },
  } as const

  test("a valid invocation decodes, optionals absent", () => {
    expect(
      validateCommandInput(schema, { url: "https://x", priority: 2 }),
    ).toEqual({ url: "https://x", priority: 2 })
  })

  test("absent optional means absent; present optional decodes", () => {
    expect(
      validateCommandInput(schema, {
        url: "u",
        priority: 1,
        draft: true,
        labels: ["a", "b"],
      }),
    ).toEqual({ url: "u", priority: 1, draft: true, labels: ["a", "b"] })
  })

  test("a missing required field is refused before run is called, naming it", () => {
    expect(() => validateCommandInput(schema, { priority: 1 })).toThrow(/url/)
  })

  test("an unknown key is refused like the wire envelope's", () => {
    expect(() =>
      validateCommandInput(schema, { url: "u", priority: 1, extra: true }),
    ).toThrow(/extra/)
  })

  test("enum membership is enforced", () => {
    expect(() =>
      validateCommandInput(schema, { url: "u", priority: 9 }),
    ).toThrow(/priority/)
  })

  test("depth is honored: required inside nested objects, typed array items", () => {
    const nested = {
      reviewer: {
        type: "object",
        properties: { login: "string", weight: { type: "number", optional: true } },
      },
    } as const
    expect(() =>
      validateCommandInput(nested, { reviewer: { weight: 2 } }),
    ).toThrow(/login/)
    expect(() =>
      validateCommandInput(schema, { url: "u", priority: 1, labels: ["ok", 3] }),
    ).toThrow(/labels\[1\]/)
  })
})

describe("expandToJsonSchema", () => {
  test("shorthand expands to its object node, mechanically", () => {
    expect(
      expandToJsonSchema({
        url: "string",
        draft: { type: "boolean", optional: true, description: "No review yet." },
      }),
    ).toEqual({
      type: "object",
      additionalProperties: false,
      required: ["url"],
      properties: {
        url: { type: "string" },
        draft: { type: "boolean", description: "No review yet." },
      },
    })
  })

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
    })
  })
})
