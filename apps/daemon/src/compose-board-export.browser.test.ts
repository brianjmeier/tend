import { afterEach, expect } from "bun:test";
import { readFile } from "node:fs/promises";
import { browserTest } from "../../../packages/renderer/src/boards/test-support/browser";
import {
  cleanupScratch,
  homeCallerOn,
  realRolesCode,
  send,
  tendyToken,
} from "./test-support/compose-harness";
import { fakeSecretStore } from "./settings/fake";

afterEach(cleanupScratch);

type Call = Awaited<ReturnType<typeof homeCallerOn>>["call"];
type Exported = (
  id: number,
  input: {
    format: "html" | "both";
    elements: { kind: "whole" } | { kind: "some"; elements: string[] };
  },
) => Promise<{
  content: { type: string; mimeType: string; text: string; data: string }[];
}>;

const withTwoCards = async (
  check: (call: Call, exported: Exported) => Promise<void>,
): Promise<void> => {
  const { daemon, call } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    const statements =
      'Diagram("Delivery", "flow", [Node("a", "Pick", [], "", "same"), Node("b", "Pack", [], "", "same"), Edge("a", "b", "fruit", "solid", "", "same")])';
    expect(
      (
        await call("board.note", {
          name: "supply-chain",
          title: "Orchard",
          statements,
        })
      ).kind,
    ).toBe("done");
    expect(
      (
        await call("board.note", {
          name: "aside",
          title: "Private",
          statements: 'Text("Do not export")',
        })
      ).kind,
    ).toBe("done");
    const token = tendyToken(daemon, daemon.program.launches().length - 1);
    const exported: Exported = async (id, input) => {
      const response = await send(daemon, "POST", "/v1/mcp", token, {
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name: "board_export", arguments: input },
      });
      return (response.body as { result: Awaited<ReturnType<Exported>> })
        .result;
    };
    await check(call, exported);
  } finally {
    await daemon.stop();
  }
};

browserTest(
  "a Tendy exports just its chosen cards and sees each saved format rendered in the MCP result",
  () =>
    withTwoCards(async (_call, exported) => {
      const result = await exported(1, {
        format: "both",
        elements: { kind: "some", elements: ["supply-chain"] },
      });
      expect(result.content.map((one) => one.type)).toEqual([
        "text",
        "image",
        "text",
        "image",
      ]);
      for (const [index, format] of ["html", "mermaid"].entries()) {
        const { path, format: saved } = JSON.parse(
          result.content[index * 2]!.text,
        );
        expect(saved).toBe(format);
        expect(path).not.toContain("/conversations/");
        expect(path.endsWith(format === "html" ? ".html" : ".mmd")).toBe(true);
        const source = await readFile(path, "utf8");
        expect(source).toContain("Orchard");
        expect(source).toContain("Pack");
        expect(source).toContain("fruit");
        expect(source).not.toContain("Private");
        expect(source).not.toContain("Do not export");
        expect(source).toContain(format === "html" ? "<svg" : "flowchart");
        const preview = result.content[index * 2 + 1]!;
        expect(preview.mimeType).toBe("image/jpeg");
        expect(preview.data.startsWith("/9j/")).toBe(true);
      }
      expect(result.content[1]!.data).not.toEqual(result.content[3]!.data);
    }),
);

browserTest(
  "a Tendy exports its whole board, and a choice that names no card is refused",
  () =>
    withTwoCards(async (call, exported) => {
      const { content } = await exported(1, {
        format: "html",
        elements: { kind: "whole" },
      });
      const page = await readFile(JSON.parse(content[0]!.text).path, "utf8");
      expect(page).toContain("Orchard");
      expect(page).toContain("Private");
      expect(
        (
          await call("board.export", {
            format: "html",
            elements: { kind: "some", elements: ["missing"] },
          })
        ).kind,
      ).toBe("refused");
      expect(
        (
          await call("board.export", {
            format: "html",
            elements: { kind: "some", elements: [] },
          })
        ).kind,
      ).toBe("refused");
      expect(
        (
          await call("board.export", {
            format: "html",
            elements: ["supply-chain"],
          })
        ).kind,
      ).toBe("refused");
      expect((await call("board.export", { format: "html" })).kind).toBe(
        "refused",
      );
    }),
);
