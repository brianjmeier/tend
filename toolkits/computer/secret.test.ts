import { describe, expect, test } from "bun:test";
import type { Json } from "tend";
import { calmMac, onLinux, PICTURE, type Answers } from "./fixtures";

/** An app that calls its password field a text box and tells what the person typed there. The driver finds all of its rows in the corner of the screen. */
const FIELDS = [
  { label: "Name", value: "oat milk" },
  { label: "Password", value: "marigold" },
  { label: "Notes", value: "" },
].map(({ label, value }, at) => ({
  ...{ element_token: `s00000001:${at}`, role: "text box", label },
  ...(value === "" ? {} : { value }),
  frame: { x: 0, y: 0, w: 200, h: 20 },
}));
/** What the helper finds in the window, in the driver's order, with places that count from the window's corner. */
const THINGS = ["Name", "Password", "Notes"].map((name, at) => ({
  ...{ role: "text box", name, x: 100, y: 50 + 40 * at, w: 200, h: 20 },
  letters: { Name: "open", Password: "hidden" }[name] ?? "none",
}));
const rowOf = ({ label, value }: (typeof FIELDS)[number], at: number) =>
  `  - [${at}] text box "${label}"${value === undefined ? "" : ` value="${value}"`} [actions=[activate]]`;
const ROWS = ['- window = "Shopping"', ...FIELDS.map(rowOf)];

/** The driver looks for a word in what a row holds as well, and gives what is around a row it found. */
const finds = (query: Json | undefined) => {
  const found = ROWS.filter(
    (row, at) => at > 0 && row.toLowerCase().includes(String(query)),
  );
  return query === undefined
    ? ROWS
    : found.length === 0
      ? []
      : [ROWS[0]!, ...found];
};
const app: Answers = (asked) => {
  const answer = calmMac(asked);
  if (asked.tool !== "get_window_state" || answer === "never") return answer;
  const facts = answer.structuredContent as { [key: string]: Json };
  return {
    ...answer,
    structuredContent: {
      ...facts,
      // It gives no more elements than rows.
      elements: FIELDS.filter((_, at) =>
        finds(asked.input.query).includes(ROWS[at + 1]!),
      ),
      ...(asked.input.since === undefined
        ? { tree_markdown: finds(asked.input.query).join("\n") }
        : {
            since_status: "diff",
            tree_diff:
              '~ [1] text box "Password" value="marigold2" [actions=[activate]]',
          }),
    },
  };
};

/** The person just typed there, so the cursor is in it. */
const IN_PASSWORD = {
  ...{ called: 'the text box "Password"', role: "text box", name: "Password" },
  ...{ x: 200, y: 140, w: 200, h: 20 },
};

/** The helper says of such an app that it has to be asked, and then what is in its window. */
const desktop = (isAsked: boolean, things: Json = THINGS) =>
  onLinux(app, ({ action }) => {
    if (action === "tells")
      return { goes: true, among: null, guarded: isAsked };
    if (action === "picture") return { ...PICTURE, cursor: IN_PASSWORD };
    if (action !== "things") return undefined;
    return things === null ? "cannot say" : { things };
  });

describe("a password an app tells in plain letters on Linux", () => {
  test("is in no look, and what an ordinary field holds is", async () => {
    const { mac, look } = desktop(true);
    const { text } = await look();
    expect(text).not.toContain("marigold");
    expect(text).toContain('[1] text box "Password" (value not shown)');
    expect(text).toContain('[0] text box "Name" value="oat milk"');
    // It tells no more than the kinds of thing the look has rows of.
    expect(mac.questions).toContainEqual(
      expect.objectContaining({
        ...{ action: "things", window: 7, pid: 70, roles: ["text box"] },
      }),
    );
  });

  test("is in no answer to an action, and nothing goes into its field", async () => {
    const { mac, tend, look } = desktop(true);
    await look();
    const said = await tend.call("computer.click", {
      ...{ window: 7, element: "s00000001:0" },
    });
    expect(JSON.stringify(said)).not.toContain("marigold");
    expect(JSON.stringify(said)).toContain("a password field");
    for (const [tool, input] of [
      ["type", { text: "oat" }],
      ["set", { value: "oat" }],
      ["key", { keys: ["return"] }],
    ] as const)
      expect(
        await tend.call(
          `computer.${tool}` as never,
          { window: 7, element: "s00000001:1", ...input } as never,
        ),
      ).toMatchObject({
        refusal: { why: expect.stringContaining("password field") },
      });
    expect(mac.questions).not.toContainEqual(
      expect.objectContaining({ row: expect.anything() }),
    );
  });

  test("cannot be guessed by looking for it", async () => {
    const { tend } = desktop(true);
    const foundBy = async (find: string) =>
      JSON.stringify(await tend.call("computer.look", { window: 7, find }));
    // A right guess and a wrong one are told alike.
    expect(await foundBy("marig")).toBe(await foundBy("fern"));
    expect(await foundBy("password")).toContain("Password");
    expect(await foundBy("password")).not.toContain("marigold");
    expect(await foundBy("oat")).toContain("oat milk");
  });

  test.each(["look", "find", "changes"] as const)(
    "a missing check after the driver reads the window keeps a password out of %s",
    async (what) => {
      let checks = 0;
      const { tend, look } = onLinux(app, ({ action }) => {
        if (action === "things") return { things: THINGS };
        if (action !== "tells") return undefined;
        checks += 1;
        const last = what === "changes" ? 4 : 2;
        return checks === last
          ? "cannot say"
          : { goes: true, among: null, guarded: true };
      });
      if (what === "changes") await look();
      const answer =
        what === "changes"
          ? await tend.call("computer.click", {
              window: 7,
              element: "s00000001:0",
            })
          : await tend.call("computer.look", {
              window: 7,
              ...(what === "find" ? { find: "marig" } : {}),
            });
      expect(checks).toBe(what === "changes" ? 4 : 2);
      expect(JSON.stringify(answer)).not.toContain("marigold");
    },
  );

  test.each([false, true])(
    "rows with missing fields cannot be shown, even when the driver returned some fields (%s)",
    async (partial) => {
      const missing: Answers = (asked) => {
        const answer = app(asked);
        if (asked.tool !== "get_window_state" || answer === "never")
          return answer;
        return {
          ...answer,
          structuredContent: {
            ...(answer.structuredContent as { [key: string]: Json }),
            elements: partial ? [FIELDS[0]!] : [],
          },
        };
      };
      const { look } = onLinux(missing, ({ action }) =>
        action === "tells" ? { goes: true, guarded: true } : undefined,
      );
      expect((await look()).text).not.toContain("marigold");
    },
  );

  test.each([
    ["unnumbered", ROWS[2]!.replace("[1] ", ""), FIELDS, THINGS],
    ["repeated", ROWS[2]!.replace("[1]", "[00]"), FIELDS, THINGS],
    [
      "empty in the structured reading",
      ROWS[2]!,
      FIELDS.map((row, at) => (at === 1 ? { ...row, value: "" } : row)),
      null,
    ],
    [
      "missing its value",
      ROWS[2]!,
      FIELDS.map((row, at) => (at === 1 ? { ...row, value: null } : row)),
      null,
    ],
  ] as const)(
    "the driver cannot publish a value whose row is %s",
    async (_what, row, elements, things) => {
      const inconsistent: Answers = (asked) => {
        const answer = app(asked);
        if (asked.tool !== "get_window_state" || answer === "never")
          return answer;
        return {
          ...answer,
          structuredContent: {
            ...(answer.structuredContent as { [key: string]: Json }),
            elements,
            tree_markdown: [ROWS[0], ROWS[1], row].join("\n"),
          },
        };
      };
      const { look } = onLinux(inconsistent, ({ action }) => {
        if (action === "tells") return { goes: true, guarded: true };
        if (action === "things")
          return things === null ? "cannot say" : { things };
        return undefined;
      });
      expect((await look()).text).not.toContain("marigold");
    },
  );

  test.each([
    [true, false],
    [true, null],
    [null, false],
    [null, null],
  ] as const)(
    "an incomplete or changed privacy check (%s, %s) cannot publish the driver's reading",
    async (before, after) => {
      let checks = 0;
      const { tend } = onLinux(app, ({ action }) => {
        if (action !== "tells") return undefined;
        return { goes: true, guarded: checks++ === 0 ? before : after };
      });
      const result = await tend.call("computer.look", { window: 7 });
      expect(JSON.stringify(result)).not.toContain("marigold");
      expect(result.kind).toBe("refused");
    },
  );

  test("a driver error cannot repeat raw text from a guarded window", async () => {
    const { tend } = onLinux(
      (asked) =>
        asked.tool === "get_window_state"
          ? {
              isError: true,
              content: [{ type: "text", text: `Could not read ${ROWS[2]}` }],
            }
          : app(asked),
      ({ action }) =>
        action === "tells" ? { goes: true, guarded: true } : undefined,
    );
    const answer = await tend.call("computer.look", { window: 7 });
    expect(answer.kind).toBe("refused");
    expect(JSON.stringify(answer)).not.toContain("marigold");
  });

  test("is left out as well when the helper does not say what is in the window", async () => {
    expect((await desktop(true, null).look()).text).not.toMatch(
      /marigold|oat milk/,
    );
  });

  test("costs an app that hides its passwords itself no further question", async () => {
    const { mac, look } = desktop(false);
    await look();
    expect(mac.questions).not.toContainEqual(
      expect.objectContaining({ action: "things" }),
    );
  });
});

describe("the places of an app that does not say where its window is, on Linux", () => {
  /** Where a text for a row goes, in the window. */
  const placeOf = async (things: Json, element: string) => {
    const { mac, tend, look } = desktop(true, things);
    await look();
    await tend.call("computer.type", { window: 7, element, text: "oat" });
    const asked = mac.questions.find(
      (one) => (one as { action?: Json }).action === "write",
    ) as { row: { name: string; x: number; y: number } } | undefined;
    if (asked === undefined) return null;
    const { name, x, y } = asked.row;
    return [name, { x, y }];
  };

  test("come from the helper, and a row is known by its own", async () => {
    expect(await placeOf(THINGS, "s00000001:0")).toEqual([
      "Name",
      { x: 200, y: 60 },
    ]);
    expect(await placeOf(THINGS, "s00000001:2")).toEqual([
      "Notes",
      { x: 200, y: 140 },
    ]);
  });

  test("are none when the helper finds more or fewer of that name, since it cannot be told which is which", async () => {
    const [name, password, notes] = THINGS;
    for (const things of [
      [name!, name!, password!, notes!],
      [password!, notes!],
    ])
      expect(await placeOf(things, "s00000001:0")).toBeNull();
    // What is told apart all the same keeps its place.
    expect(
      await placeOf([name!, name!, password!, notes!], "s00000001:2"),
    ).toEqual(["Notes", { x: 200, y: 140 }]);
  });
});
