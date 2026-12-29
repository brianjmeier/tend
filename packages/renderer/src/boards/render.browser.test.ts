import { expect, test, test as browserTest } from "bun:test";
import { realWorld } from "../../../world/src/real";
import { group, selectBlocks, text } from "./content";
import { render } from "./render";

test("the board preview can open and read a page", async () => {
  const view = realWorld().openWebView(160, 100);
  try {
    await view.navigate("data:text/html,<title>Board</title>");
    expect(await view.evaluate("document.title")).toBe("Board");
  } finally {
    view.close();
  }
});

browserTest(
  "HTML keeps the readable parts of pages, code and tables offline and inert",
  async () => {
    const blocks = [
      group(
        ["chosen"],
        "Review & results",
        [
          { kind: "markdown", text: "## Today\n\n**Checked**" },
          {
            kind: "html",
            text: '<p onclick="run()">Shown</p><script>never()</script><img src="https://example.invalid/beacon"><iframe srcdoc="private"></iframe><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="4"/></svg>',
          },
          { kind: "code", text: "<script>example()</script>" },
          {
            kind: "table",
            columns: ["Task", "State"],
            rows: [["Print", "Done"]],
          },
        ],
        false,
      ),
    ];
    const files = await render(
      realWorld(),
      "Fern",
      blocks,
      "html",
      new AbortController().signal,
    );
    expect(files).toHaveLength(1);
    const [file] = files;
    expect(file!.format).toBe("html");
    expect(file!.images[0]!.startsWith("/9j/")).toBe(true);
    for (const kept of [
      "Review &amp; results",
      "<strong>Checked</strong>",
      "<p>Shown</p>",
      "<circle",
      "&lt;script&gt;example()",
      "<td>Done</td>",
    ])
      expect(file!.source).toContain(kept);
    for (const excluded of [
      "<script",
      "never()",
      "onclick",
      "beacon",
      "iframe",
      "private",
    ])
      expect(file!.source).not.toContain(excluded);
  },
);

browserTest(
  "Mermaid alone renders escaped punctuation and contains only visible page words",
  async () => {
    const files = await render(
      realWorld(),
      "Fern",
      [
        text('A "quote" & a pipe |'),
        { kind: "html", text: "<p>Public</p><script>never()</script>" },
      ],
      "mermaid",
      new AbortController().signal,
    );
    expect(files).toHaveLength(1);
    expect(files[0]!.format).toBe("mermaid");
    expect(files[0]!.source).toContain("Public");
    expect(files[0]!.source).not.toContain("never");
    expect(files[0]!.images[0]!.startsWith("/9j/")).toBe(true);
  },
);

browserTest(
  "shared files omit comments and hidden subtrees before selecting page fragments",
  async () => {
    const page = `<div id="report">Public<!--Private note--><p hidden>Private text</p>
    <span style="display: NONE !important"><b id="draft">Private draft</b></span>
    <span style="visibility:hidden">Private link</span></div>`;
    const signal = new AbortController().signal;
    const files = await render(
      realWorld(),
      "Fern",
      [{ kind: "fragment", text: page, ids: ["report"] }],
      "both",
      signal,
    );
    expect(files).toHaveLength(2);
    for (const file of files) {
      expect(file.source).toContain("Public");
      expect(file.source).not.toContain("Private");
    }
    await expect(
      render(
        realWorld(),
        "Fern",
        [{ kind: "fragment", text: page, ids: ["draft"] }],
        "html",
        signal,
      ),
    ).rejects.toThrow("draft");
  },
);

test("cancelling a render closes its browser exactly once", async () => {
  const controller = new AbortController();
  let closes = 0;
  const openWebView = () => ({
    navigate: async () => {
      controller.abort();
      throw new Error("closed");
    },
    evaluate: async () => {
      throw new Error("unexpected evaluation");
    },
    screenshot: async () => {
      throw new Error("unexpected capture");
    },
    resize: async () => {},
    close: () => {
      closes++;
    },
  });
  await expect(
    render({ openWebView }, "Fern", [text("Work")], "both", controller.signal),
  ).rejects.toThrow("closed");
  expect(closes).toBe(1);
});

browserTest(
  "selecting page elements by id cannot include an adjacent sibling or count descendants twice",
  async () => {
    const blocks = [
      group(
        ["page"],
        "",
        [
          {
            kind: "html",
            text: '<article id="chosen"><b id="first">First</b></article><p id="other">Other</p><p id="last">Last</p>',
          },
        ],
        false,
      ),
    ];
    const part = selectBlocks(blocks, {
      kind: "some",
      elements: ["page#chosen", "page#first", "page#last"],
    });
    if (part.kind !== "selected") throw new Error(part.why);
    const files = await render(
      realWorld(),
      "Fern",
      part.blocks,
      "both",
      new AbortController().signal,
    );
    for (const file of files) {
      expect(file.source.match(/First/g)).toHaveLength(1);
      expect(file.source).toContain("Last");
      expect(file.source).not.toContain("Other");
    }
    expect(
      selectBlocks(blocks, { kind: "some", elements: ["page#missing"] }).kind,
    ).toBe("refused");
  },
);

browserTest(
  "long HTML sheets are returned in readable sections, with the full file independent of the preview limit",
  async () => {
    const rows = Array.from({ length: 120 }, (_, i) => text("Row " + i));
    const [file] = await render(
      realWorld(),
      "Fern",
      rows,
      "html",
      new AbortController().signal,
    );
    expect(file!.source).toContain("Row 119");
    expect(file!.images.length).toBeGreaterThan(1);
    expect(file!.pages).toBeGreaterThan(file!.images.length);
    expect(new Set(file!.images).size).toBe(file!.images.length);
  },
);
