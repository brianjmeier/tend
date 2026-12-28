import { describe, expect, test } from "bun:test";

import {
  newerVersion,
  RoleId,
  SkillName,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import { VERSION_PIN } from "../../../../packages/world/src/install";
import {
  launchedWith,
  QUOTED_CHARS,
  releasedOf,
  releasedRead,
  type Guidance,
  type Released,
} from "./index";
import shipped from "./released.json";

const TENDY = TendyId.spelled("t-builder");
const BUILDER = RoleId.spelled("builder");
const READER = RoleId.spelled("reader");

const tool = (call: string, says: string) => ({ call, tool: { says } });

const LAUNCHED: Guidance = {
  tools: [
    tool("garden.about", "What a word means."),
    tool("messages.mail", "Mails a Tendy."),
  ],
  words: [{ word: "board", says: "What the person looks at." }],
  skills: [{ name: SkillName.spelled("role"), body: "You build." }],
  launch: ["Read the `role` skill before your first action."],
};

const READS: Guidance = {
  tools: [
    tool("garden.about", "What a word means."),
    tool("files.read", "Reads a file."),
    tool("files.list", "Lists a folder."),
  ],
  words: [],
  skills: [{ name: SkillName.spelled("role"), body: "You read." }],
  launch: [],
};

const NO_RELEASE: Released = { release: "0.0.0", pieces: {}, roles: {} };

type Told = { readonly tendy: TendyId; readonly words: string };

const noticing = (released: Released = NO_RELEASE, refusing = false) => {
  const told: Told[] = [];
  const world = fakeWorld(FAKE_START);
  const reading = launchedWith({
    files: world.files,
    under: "/state/launched-with",
    released,
    tell: async (tendy, words) => {
      if (refusing) throw new Error("the conversation is gone");
      told.push({ tendy, words });
    },
  });
  return { told, files: world.files, heard: reading.heard };
};

const alone = (guidance: Guidance) => ({
  held: guidance,
  shipped: () => guidance,
});

const withTool = (says: string): Guidance => ({
  ...LAUNCHED,
  tools: LAUNCHED.tools.map((one) =>
    one.call === "messages.mail" ? tool(one.call, says) : one,
  ),
});

describe("a Tendy hears once what changed in what it read when it started", () => {
  test("a Tendy whose guidance is unchanged hears nothing, however often it is launched again or the code reloaded", async () => {
    const { told, heard } = noticing();
    await heard(TENDY, BUILDER, alone(LAUNCHED), { kind: "fresh" });
    await heard(TENDY, BUILDER, alone(LAUNCHED), { kind: "launched" });
    await heard(TENDY, BUILDER, alone(LAUNCHED), { kind: "reloaded" });
    expect(told).toHaveLength(0);
  });

  test("after a reload a changed tool's new description is quoted, since the running program's tool list is still the old one", async () => {
    const { told, heard } = noticing();
    await heard(TENDY, BUILDER, alone(LAUNCHED), { kind: "fresh" });
    await heard(
      TENDY,
      BUILDER,
      alone(withTool("Mails a Tendy; the key makes it once.")),
      { kind: "reloaded" },
    );
    expect(told).toHaveLength(1);
    expect(told[0]!.words).toContain("`messages.mail` says something new");
    expect(told[0]!.words).toContain("> Mails a Tendy; the key makes it once.");
    expect(told[0]!.words).not.toContain("garden.about");
    expect(told[0]!.words).not.toContain("skill");
  });

  test("after a launch that continues its conversation, a changed tool and skill are named, not quoted, since both are fresh in front of it", async () => {
    const { told, heard } = noticing();
    await heard(TENDY, BUILDER, alone(LAUNCHED), { kind: "fresh" });
    await heard(
      TENDY,
      BUILDER,
      alone({
        ...withTool("Mails a Tendy, once."),
        skills: [
          { name: SkillName.spelled("role"), body: "You build, then hand in." },
        ],
      }),
      { kind: "launched" },
    );
    const words = told[0]!.words;
    expect(words).toContain(
      "`messages.mail` says something new: read its description in your tool list.",
    );
    expect(words).toContain("Your skill `role` changed: open it.");
    expect(words).not.toContain("> ");
  });

  test("the same change is told once, however often the code is loaded again or the Tendy launched again", async () => {
    const { told, heard } = noticing();
    await heard(TENDY, BUILDER, alone(LAUNCHED), { kind: "fresh" });
    const changed = alone(withTool("Mails a Tendy, once."));
    await heard(TENDY, BUILDER, changed, { kind: "reloaded" });
    await heard(TENDY, BUILDER, changed, { kind: "launched" });
    await heard(TENDY, BUILDER, changed, { kind: "reloaded" });
    expect(told).toHaveLength(1);
  });

  test("a notice that could not be left is left at the next chance, and still once", async () => {
    const failing = noticing(NO_RELEASE, true);
    await failing.heard(TENDY, BUILDER, alone(LAUNCHED), { kind: "fresh" });
    await expect(
      failing.heard(TENDY, BUILDER, alone(withTool("New.")), {
        kind: "reloaded",
      }),
    ).rejects.toThrow("the conversation is gone");
    const reading = launchedWith({
      files: failing.files,
      under: "/state/launched-with",
      released: NO_RELEASE,
      tell: async (tendy, words) => void failing.told.push({ tendy, words }),
    });
    await reading.heard(TENDY, BUILDER, alone(withTool("New.")), {
      kind: "reloaded",
    });
    await reading.heard(TENDY, BUILDER, alone(withTool("New.")), {
      kind: "reloaded",
    });
    expect(failing.told).toHaveLength(1);
  });

  test("a new conversation reads everything afresh, so it hears nothing and the next change is measured from it", async () => {
    const { told, heard } = noticing();
    await heard(TENDY, BUILDER, alone(LAUNCHED), { kind: "fresh" });
    await heard(TENDY, BUILDER, alone(withTool("Second.")), { kind: "fresh" });
    await heard(TENDY, BUILDER, alone(withTool("Second.")), {
      kind: "launched",
    });
    expect(told).toHaveLength(0);
  });

  test("a Tendy whose role changed is told so by the change itself, and the next change is measured from its new role", async () => {
    const { told, heard } = noticing();
    await heard(TENDY, BUILDER, alone(LAUNCHED), { kind: "fresh" });
    const fixer = RoleId.spelled("fixer");
    await heard(TENDY, fixer, alone(withTool("The Fixer's mail.")), {
      kind: "launched",
    });
    await heard(TENDY, fixer, alone(withTool("The Fixer's mail, changed.")), {
      kind: "reloaded",
    });
    expect(told).toHaveLength(1);
    expect(told[0]!.words).toContain("> The Fixer's mail, changed.");
  });

  test("a changed word points to garden.about, changed launch words are quoted, and lost or new pieces are named", async () => {
    const { told, heard } = noticing();
    await heard(TENDY, BUILDER, alone(LAUNCHED), { kind: "fresh" });
    const now: Guidance = {
      tools: [LAUNCHED.tools[0]!, tool("tend.assign", "Assigns work.")],
      words: [{ word: "board", says: "Where the work is drawn." }],
      skills: LAUNCHED.skills,
      launch: ["Read the `role` skill first."],
    };
    await heard(TENDY, BUILDER, alone(now), { kind: "reloaded" });
    const words = told[0]!.words;
    expect(words).toContain("`garden.about` and the word `board`");
    expect(words).toContain("> Read the `role` skill first.");
    expect(words).toContain("You now hold `tend.assign`");
    expect(words).toContain("You no longer hold `messages.mail`");
  });

  test("quotes stop at a budget, and what is past it is still named", async () => {
    const { told, heard } = noticing();
    const many = (says: string): Guidance => ({
      ...LAUNCHED,
      tools: Array.from({ length: 6 }, (_, index) =>
        tool(`big.tool${index}`, `${says} ${"word ".repeat(250)}`),
      ),
    });
    await heard(TENDY, BUILDER, alone(many("Old.")), { kind: "fresh" });
    await heard(TENDY, BUILDER, alone(many("New.")), { kind: "reloaded" });
    const words = told[0]!.words;
    expect(words.length).toBeLessThan(QUOTED_CHARS + 1_500);
    expect(
      Array.from({ length: 6 }, (_, index) =>
        words.includes(`big.tool${index}`),
      ),
    ).toEqual([true, true, true, true, true, true]);
    expect(words).toContain(
      "your tool list shows its new description when you next start",
    );
  });
});

describe("a Tendy started before Tend kept any record is measured against its own role in the last release", () => {
  const released = releasedOf("0.0.8", [
    { role: BUILDER, guidance: LAUNCHED },
    { role: READER, guidance: READS },
  ]);

  test("a Builder is never told it lost what only the Reader held, nor a Reader what only the Builder held", async () => {
    const { told, heard } = noticing(released);
    await heard(TENDY, BUILDER, alone(LAUNCHED), { kind: "launched" });
    await heard(TendyId.spelled("t-reader"), READER, alone(READS), {
      kind: "launched",
    });
    expect(told).toHaveLength(0);
  });

  test("it hears what changed in its role and what its role gained, but not what its garden added", async () => {
    const { told, heard } = noticing(released);
    const role = {
      ...withTool("Mails a Tendy, now with keys."),
      tools: [
        ...withTool("Mails a Tendy, now with keys.").tools,
        tool("follow-ups.next", "The next follow-up."),
      ],
    };
    const held = {
      ...role,
      tools: [...role.tools, tool("pr.attach", "Attaches.")],
    };
    await heard(
      TENDY,
      BUILDER,
      { held, shipped: () => role },
      { kind: "launched" },
    );
    expect(told).toHaveLength(1);
    expect(told[0]!.words).toContain("`messages.mail` says something new");
    expect(told[0]!.words).toContain("You now hold `follow-ups.next`");
    expect(told[0]!.words).not.toContain("pr.attach");
    expect(told[0]!.words).not.toContain("no longer");
  });

  test("a folder's base tool and a machine's replacement cause no release notice, then actual changes to those tools are reported", async () => {
    const { told, heard } = noticing(released);
    const role = {
      ...LAUNCHED,
      tools: [...LAUNCHED.tools, tool("lamp.on", "Light the lamp.")],
    };
    const held = {
      ...role,
      tools: role.tools.filter(({ call }) => call !== "messages.mail"),
    };
    const reading = { held, shipped: () => LAUNCHED };
    await heard(TENDY, BUILDER, reading, { kind: "launched" });
    expect(told).toEqual([]);

    await heard(TENDY, BUILDER, alone(LAUNCHED), { kind: "reloaded" });
    expect(told).toHaveLength(1);
    expect(told[0]!.words).toContain("You now hold `messages.mail`");
    expect(told[0]!.words).toContain("You no longer hold `lamp.on`");
  });

  test("a tool gone from Tend is told with the one to call in its place", async () => {
    const { told, heard } = noticing(released);
    const before = {
      ...LAUNCHED,
      tools: [...LAUNCHED.tools, tool("garden.startOnce", "Starts one.")],
    };
    await heard(TENDY, BUILDER, alone(before), { kind: "fresh" });
    await heard(TENDY, BUILDER, alone(LAUNCHED), { kind: "reloaded" });
    expect(told[0]!.words).toContain(
      "You no longer hold `garden.startOnce`: garden.startOnce is now garden.start, so call garden.start with the same input.",
    );
  });

  test("a shipped removal is reported only if the tool is gone locally, and a changed tool hidden on this machine is skipped", async () => {
    const { told, heard } = noticing(released);
    const role = {
      ...LAUNCHED,
      tools: [
        tool("messages.mail", "Mails with keys."),
        tool("follow-ups.next", "The next follow-up."),
      ],
    };
    const held = { ...LAUNCHED, tools: [] };
    const reading = { held, shipped: () => role };
    await heard(TENDY, BUILDER, reading, { kind: "launched" });
    expect(told).toHaveLength(1);
    expect(told[0]!.words).toContain("You no longer hold `garden.about`");
    expect(told[0]!.words).not.toContain("messages.mail");
    expect(told[0]!.words).not.toContain("follow-ups.next");

    const stillHeld = { ...held, tools: [LAUNCHED.tools[0]!] };
    await heard(
      TendyId.spelled("t-other"),
      BUILDER,
      { ...reading, held: stillHeld },
      { kind: "launched" },
    );
    expect(told).toHaveLength(1);
  });

  test("a personal role reusing a former shipped role's name starts its own record", async () => {
    const { told, heard } = noticing(released);
    await heard(
      TENDY,
      BUILDER,
      { held: READS, shipped: () => null },
      { kind: "launched" },
    );
    expect(told).toEqual([]);
  });

  test("a Tendy of a role the last release did not have hears nothing", async () => {
    const { told, heard } = noticing(
      releasedOf("0.0.8", [{ role: READER, guidance: READS }]),
    );
    await heard(TENDY, BUILDER, alone(withTool("Changed.")), {
      kind: "launched",
    });
    expect(told).toHaveLength(0);
  });

  test("the last release that ships with Tend reads, holds every role apart, and is no newer than the version this checkout pins", () => {
    const last = releasedRead(shipped);
    expect(
      newerVersion(VERSION_PIN, last.release) || VERSION_PIN === last.release,
    ).toBe(true);
    expect(Object.keys(last.roles).length).toBeGreaterThan(1);
  });
});
