import { describe, expect, test } from "bun:test"
import { decodeNativeDiagnosticContext, decodeDiagnosticHeaders, encodeDiagnosticHeaders } from "./diagnostic-context"

// Rust reads this JSON literal directly; keep the markers and literal delimiters stable.
const cases = JSON.parse(String.raw`
[
  {
    "name": "valid",
    "nativeJson": "{\"schemaVersion\":1,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01\"}",
    "expected": "valid"
  },
  {
    "name": "unsampled",
    "nativeJson": "{\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-00\",\"schemaVersion\":1}",
    "expected": "valid"
  },
  {
    "name": "null",
    "nativeJson": "null",
    "expected": "invalid"
  },
  {
    "name": "array",
    "nativeJson": "[]",
    "expected": "invalid"
  },
  {
    "name": "string",
    "nativeJson": "\"x\"",
    "expected": "invalid"
  },
  {
    "name": "empty",
    "nativeJson": "{}",
    "expected": "invalid"
  },
  {
    "name": "extra",
    "nativeJson": "{\"schemaVersion\":1,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01\",\"baggage\":\"x\"}",
    "expected": "invalid"
  },
  {
    "name": "nested",
    "nativeJson": "{\"schemaVersion\":1,\"traceparent\":{\"deep\":[\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"]}}",
    "expected": "invalid"
  },
  {
    "name": "missing-parent",
    "nativeJson": "{\"schemaVersion\":1}",
    "expected": "invalid"
  },
  {
    "name": "unsupported",
    "nativeJson": "{\"schemaVersion\":2,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01\"}",
    "expected": "unsupported-version"
  },
  {
    "name": "unsupported-zero",
    "nativeJson": "{\"schemaVersion\":0,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01\"}",
    "expected": "unsupported-version"
  },
  {
    "name": "unsupported-max",
    "nativeJson": "{\"schemaVersion\":9007199254740991,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01\"}",
    "expected": "unsupported-version"
  },
  {
    "name": "negative",
    "nativeJson": "{\"schemaVersion\":-1,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01\"}",
    "expected": "invalid"
  },
  {
    "name": "fraction",
    "nativeJson": "{\"schemaVersion\":1.5,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01\"}",
    "expected": "invalid"
  },
  {
    "name": "unsafe",
    "nativeJson": "{\"schemaVersion\":9007199254740992,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01\"}",
    "expected": "invalid"
  },
  {
    "name": "bool",
    "nativeJson": "{\"schemaVersion\":true,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01\"}",
    "expected": "invalid"
  },
  {
    "name": "null-version",
    "nativeJson": "{\"schemaVersion\":null,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01\"}",
    "expected": "invalid"
  },
  {
    "name": "string-version",
    "nativeJson": "{\"schemaVersion\":\"1\",\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01\"}",
    "expected": "invalid"
  },
  {
    "name": "uppercase",
    "nativeJson": "{\"schemaVersion\":1,\"traceparent\":\"00-0123456789ABCDEF0123456789ABCDEF-0123456789ABCDEF-01\"}",
    "expected": "invalid"
  },
  {
    "name": "zero-trace",
    "nativeJson": "{\"schemaVersion\":1,\"traceparent\":\"00-00000000000000000000000000000000-0123456789abcdef-01\"}",
    "expected": "invalid"
  },
  {
    "name": "zero-span",
    "nativeJson": "{\"schemaVersion\":1,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0000000000000000-01\"}",
    "expected": "invalid"
  },
  {
    "name": "flags",
    "nativeJson": "{\"schemaVersion\":1,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-02\"}",
    "expected": "invalid"
  },
  {
    "name": "future",
    "nativeJson": "{\"schemaVersion\":1,\"traceparent\":\"01-0123456789abcdef0123456789abcdef-0123456789abcdef-01\"}",
    "expected": "invalid"
  },
  {
    "name": "injection",
    "nativeJson": "{\"schemaVersion\":1,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01\\r\\nx: y\"}",
    "expected": "invalid"
  },
  {
    "name": "long",
    "nativeJson": "{\"schemaVersion\":1,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01x\"}",
    "expected": "invalid"
  },
  {
    "name": "space",
    "nativeJson": "{\"schemaVersion\":1,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01 \"}",
    "expected": "invalid"
  },
  {
    "name": "ascii-byte-256",
    "nativeJson": "{\"schemaVersion\":1,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "invalid"
  },
  {
    "name": "ascii-byte-257",
    "nativeJson": "{\"schemaVersion\":1,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "oversized"
  },
  {
    "name": "unicode",
    "nativeJson": "{\"schemaVersion\":1,\"traceparent\":\"\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\\u00e9\"}",
    "expected": "oversized"
  },
  {
    "name": "escaped",
    "nativeJson": "{\"schemaVersion\":1,\"traceparent\":\"\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\\n\"}",
    "expected": "oversized"
  },
  {
    "name": "surrogate",
    "nativeJson": "{\"schemaVersion\":1,\"traceparent\":\"\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\\ud800\"}",
    "expected": "oversized",
    "nativeFramingError": true
  },
  {
    "name": "oversized-before-version",
    "nativeJson": "{\"schemaVersion\":2,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "oversized"
  },
  {
    "name": "duplicate-inner",
    "nativeJson": "{\"schemaVersion\":1,\"schemaVersion\":1,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01\"}",
    "expected": "invalid",
    "nativeOnly": true
  },
  {
    "name": "one-decimal",
    "nativeJson": "{\"schemaVersion\":1.0,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01\"}",
    "expected": "valid"
  },
  {
    "name": "one-exponent",
    "nativeJson": "{\"schemaVersion\":1e0,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01\"}",
    "expected": "valid"
  },
  {
    "name": "negative-zero",
    "nativeJson": "{\"schemaVersion\":-0,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01\"}",
    "expected": "unsupported-version"
  },
  {
    "name": "one-decimal-byte-256",
    "nativeJson": "{\"schemaVersion\":1.0,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "invalid"
  },
  {
    "name": "one-decimal-byte-257",
    "nativeJson": "{\"schemaVersion\":1.0,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "oversized"
  },
  {
    "name": "negative-zero-byte-256",
    "nativeJson": "{\"schemaVersion\":-0,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "unsupported-version"
  },
  {
    "name": "negative-zero-byte-257",
    "nativeJson": "{\"schemaVersion\":-0,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "oversized"
  },
  {
    "name": "fraction-byte-256",
    "nativeJson": "{\"schemaVersion\":1.5,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "invalid"
  },
  {
    "name": "fraction-byte-257",
    "nativeJson": "{\"schemaVersion\":1.5,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "oversized"
  },
  {
    "name": "small-exponent-byte-256",
    "nativeJson": "{\"schemaVersion\":1e-7,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "invalid"
  },
  {
    "name": "small-exponent-byte-257",
    "nativeJson": "{\"schemaVersion\":1e-7,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "oversized"
  },
  {
    "name": "small-decimal-byte-256",
    "nativeJson": "{\"schemaVersion\":1e-6,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "invalid"
  },
  {
    "name": "small-decimal-byte-257",
    "nativeJson": "{\"schemaVersion\":1e-6,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "oversized"
  },
  {
    "name": "large-decimal-byte-256",
    "nativeJson": "{\"schemaVersion\":1e20,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "invalid"
  },
  {
    "name": "large-decimal-byte-257",
    "nativeJson": "{\"schemaVersion\":1e20,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "oversized"
  },
  {
    "name": "large-exponent-byte-256",
    "nativeJson": "{\"schemaVersion\":1e21,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "invalid"
  },
  {
    "name": "large-exponent-byte-257",
    "nativeJson": "{\"schemaVersion\":1e21,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "oversized"
  },
  {
    "name": "negative-exponent-byte-256",
    "nativeJson": "{\"schemaVersion\":-1e21,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "invalid"
  },
  {
    "name": "negative-exponent-byte-257",
    "nativeJson": "{\"schemaVersion\":-1e21,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "oversized"
  },
  {
    "name": "long-exponent-byte-256",
    "nativeJson": "{\"schemaVersion\":1.2345678901234567e25,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "invalid"
  },
  {
    "name": "long-exponent-byte-257",
    "nativeJson": "{\"schemaVersion\":1.2345678901234567e25,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "oversized"
  },
  {
    "name": "subnormal-byte-256",
    "nativeJson": "{\"schemaVersion\":4.9406564584124654e-324,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "invalid"
  },
  {
    "name": "subnormal-byte-257",
    "nativeJson": "{\"schemaVersion\":4.9406564584124654e-324,\"traceparent\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}",
    "expected": "oversized"
  },
  {
    "name": "out-of-range-number",
    "nativeJson": "{\"schemaVersion\":1e999,\"traceparent\":\"00-0123456789abcdef0123456789abcdef-0123456789abcdef-01\"}",
    "expected": "invalid",
    "nativeFramingError": true
  }
]
`) as Array<{ name: string; nativeJson: string; expected: string; nativeOnly?: boolean; nativeFramingError?: boolean }>
const outcomeName = (outcome: ReturnType<typeof decodeNativeDiagnosticContext>): string => outcome.kind === "dropped" ? outcome.reason : outcome.kind

describe("closed diagnostic carrier", () => {
  test("the shared native corpus is nonempty", () => expect(cases.length).toBeGreaterThan(20))
  for (const row of cases.filter(row => !row.nativeOnly)) test(row.name, () => {
    const value = JSON.parse(row.nativeJson)
    const result = decodeNativeDiagnosticContext(value)
    expect(outcomeName(result)).toBe(row.expected)
    const encoded = encodeDiagnosticHeaders(value)
    if (row.expected === "valid") {
      expect(encoded).toEqual({ "tend-diagnostic-version": "1", traceparent: value.traceparent })
      expect(decodeDiagnosticHeaders(new Headers(encoded))).toEqual(result)
    } else expect(encoded).toEqual({})
  })
  test("absence is normal", () => {
    expect(decodeNativeDiagnosticContext(undefined)).toEqual({ kind: "absent" })
    expect(decodeDiagnosticHeaders(new Headers())).toEqual({ kind: "absent" })
  })
})

test("diagnostic HTTP values are exact, bounded and never split or trimmed", () => {
  const parent = "00-0123456789abcdef0123456789abcdef-0123456789abcdef-01"
  const cases: Array<[string | null, string | null, string]> = [
    [null, parent, "invalid"], ["1", null, "invalid"], ["1, 1", parent, "invalid"],
    ["1", `${parent}, ${parent}`, "invalid"], [" 1", parent, "invalid"],
    ["1", `${parent} `, "invalid"], ["2", parent, "unsupported-version"],
    ["0", parent, "unsupported-version"], ["01", parent, "invalid"],
    ["9007199254740991", parent, "unsupported-version"], ["9007199254740992", parent, "invalid"],
    ["-1", parent, "invalid"], ["1.0", parent, "invalid"], ["1", "x".repeat(255), "invalid"],
    ["1", "x".repeat(256), "oversized"], ["2", "x".repeat(256), "oversized"],
    ["1", "é".repeat(128), "oversized"],
  ]
  for (const [version, traceparent, expected] of cases) {
    const list: Array<[string, string]> = []
    if (version !== null) list.push(["tend-diagnostic-version", version])
    if (traceparent !== null) list.push(["traceparent", traceparent])
    expect(outcomeName(decodeDiagnosticHeaders(list))).toBe(expected)
  }
})

test("a repeated diagnostic header on the raw list is Tend's own refusal, whatever the runtime joins", () => {
  const parent = "00-0123456789abcdef0123456789abcdef-0123456789abcdef-01"
  const valid: ReturnType<typeof decodeDiagnosticHeaders> = { kind: "valid", context: { schemaVersion: 1, traceparent: parent } }
  /* Names are matched as HTTP does, case-insensitively; values stay exact. */
  expect(decodeDiagnosticHeaders([["TeNd-Diagnostic-Version", "1"], ["TraceParent", parent]])).toEqual(valid)
  expect(decodeDiagnosticHeaders([["host", "home"], ["tend-diagnostic-version", "1"], ["x-other", "1"], ["traceparent", parent]])).toEqual(valid)
  const repeated: Array<Array<[string, string]>> = [
    [["tend-diagnostic-version", "1"], ["tend-diagnostic-version", "1"], ["traceparent", parent]],
    [["tend-diagnostic-version", "1"], ["traceparent", parent], ["traceparent", parent]],
    [["tend-diagnostic-version", "1"], ["TEND-DIAGNOSTIC-VERSION", "2"], ["traceparent", parent]],
    [["traceparent", parent], ["tend-diagnostic-version", "1"], ["traceparent", `${parent.slice(0, -1)}0`]],
    /* Repeated and absent together is still a refusal, never absence. */
    [["traceparent", parent], ["traceparent", parent]],
    /* A repeat is decided before size: no oversized value is measured. */
    [["tend-diagnostic-version", "1"], ["tend-diagnostic-version", "1"], ["traceparent", "x".repeat(300)]],
  ]
  for (const list of repeated) expect(decodeDiagnosticHeaders(list)).toEqual({ kind: "dropped", reason: "invalid" })
  /* A runtime that already collapsed the repeat hands over one pair; there is
     nothing left here to refuse, and the pair is judged on its own. */
  expect(decodeDiagnosticHeaders(new Headers([["tend-diagnostic-version", "1"], ["traceparent", parent]]))).toEqual(valid)
})
