import { describe, expect, test } from "bun:test";
import { capToolOutput, outputLineCount, readToolOutput } from "./tool-output";

describe("reading a tool's text output", () => {
  test("an MCP result shows its text parts, and JSON inside them is pretty-printed", () => {
    const inner = JSON.stringify({ id: "EX-12", title: "Retry after failure" });
    const output = JSON.stringify({
      content: [
        { type: "text", text: inner },
        { type: "text", text: "Fetched one issue." },
      ],
    });
    expect(readToolOutput(output)).toEqual([
      {
        kind: "code",
        language: "json",
        text: '{\n  "id": "EX-12",\n  "title": "Retry after failure"\n}',
      },
      { kind: "prose", text: "Fetched one issue." },
    ]);
  });

  test("a part that is not text is kept as its JSON", () => {
    const output = JSON.stringify({
      content: [{ type: "image", mimeType: "image/png", data: "AAAA" }],
    });
    expect(readToolOutput(output)).toEqual([
      {
        kind: "code",
        language: "json",
        text: '{\n  "type": "image",\n  "mimeType": "image/png",\n  "data": "AAAA"\n}',
      },
    ]);
  });

  test("other JSON is pretty-printed whole", () => {
    expect(readToolOutput('[1,{"ok":true}]')).toEqual([
      {
        kind: "code",
        language: "json",
        text: '[\n  1,\n  {\n    "ok": true\n  }\n]',
      },
    ]);
    expect(readToolOutput('{"content":[]}')).toEqual([
      { kind: "code", language: "json", text: '{\n  "content": []\n}' },
    ]);
  });

  test("Markdown fences become code blocks between the prose around them", () => {
    expect(
      readToolOutput(
        "Two rows differ:\n\n```ts\nconst a = 1\n```\n\nThe rest agree.",
      ),
    ).toEqual([
      { kind: "prose", text: "Two rows differ:" },
      { kind: "code", language: "javascript", text: "const a = 1" },
      { kind: "prose", text: "The rest agree." },
    ]);
    expect(readToolOutput("```\nplain words\n```")).toEqual([
      { kind: "code", language: "plain", text: "plain words" },
    ]);
    expect(readToolOutput('```json\n{"a":1}\n```')).toEqual([
      { kind: "code", language: "json", text: '{"a":1}' },
    ]);
  });

  test("an unclosed fence keeps everything after it as code", () => {
    expect(readToolOutput("Partial:\n```\nline one\nline two")).toEqual([
      { kind: "prose", text: "Partial:" },
      { kind: "code", language: "plain", text: "line one\nline two" },
    ]);
  });

  test("plain output trims blank lines but keeps indentation and interior spacing", () => {
    expect(readToolOutput(" \t\n\n  start \n\n\tend \n")).toEqual([
      { kind: "prose", text: "  start \n\n\tend" },
    ]);
    expect(readToolOutput(" \t\n\n")).toEqual([]);
  });

  test("anything else is the text exactly as written", () => {
    const text = "{ not json\n  indented   spacing kept";
    expect(readToolOutput(text)).toEqual([{ kind: "prose", text }]);
    expect(readToolOutput('"just a string"')).toEqual([
      { kind: "prose", text: '"just a string"' },
    ]);
  });
});

describe("capping long output", () => {
  const lines = (count: number) =>
    Array.from({ length: count }, (_, index) => `line ${index + 1}`).join("\n");

  test("output within the rows is whole and not cut", () => {
    const blocks = readToolOutput(lines(12));
    expect(capToolOutput(blocks, 12, "first")).toEqual({ blocks, cut: false });
  });

  test("longer output keeps its first rows across blocks", () => {
    const capped = capToolOutput(
      [
        { kind: "prose", text: lines(4) },
        { kind: "code", language: "plain", text: lines(20) },
      ],
      6,
      "first",
    );
    expect(capped.cut).toBe(true);
    expect(capped.blocks).toEqual([
      { kind: "prose", text: lines(4) },
      { kind: "code", language: "plain", text: "line 1\nline 2" },
    ]);
  });

  test("a running preview keeps the end of wrapped code followed by prose", () => {
    const tail = "🌱".repeat(50);
    const blocks = readToolOutput(
      `intro\n\`\`\`ts\n${"x".repeat(5000)}${tail}\n\n\`\`\`\ndone`,
    );
    expect(capToolOutput(blocks, 3, "last")).toEqual({
      blocks: [
        { kind: "code", language: "javascript", text: `${tail}\n` },
        { kind: "prose", text: "done" },
      ],
      cut: true,
    });
    expect(outputLineCount(blocks)).toBe(4);
  });

  test("a newline just beyond the last full row still counts as a cut", () => {
    const row = "x".repeat(100);
    const code = { kind: "code", language: "plain", text: row } as const;
    expect(capToolOutput([{ ...code, text: `${row}\n` }], 1, "first")).toEqual({
      blocks: [code],
      cut: true,
    });
    expect(capToolOutput([{ ...code, text: `\n${row}` }], 1, "last")).toEqual({
      blocks: [code],
      cut: true,
    });
  });

  test("one very long line counts as the rows it wraps to", () => {
    const capped = capToolOutput(
      [{ kind: "prose", text: "x".repeat(5000) }],
      3,
      "first",
    );
    expect(capped.cut).toBe(true);
    expect(capped.blocks).toEqual([{ kind: "prose", text: "x".repeat(300) }]);
  });
});
