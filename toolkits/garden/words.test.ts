import { describe, expect, test } from "bun:test";

import { PROCEDURES, WHY_AT_MOST } from "../../packages/protocol/src/index";
import { callsNamed } from "../../packages/tend/src/ids";
import board from "../board/index";
import build from "../build/index";
import buildAndLand from "../build-and-land/index";
import databases from "../databases/index";
import files from "../files/index";
import github from "../github/index";
import memory from "../memory/index";
import messages from "../messages/index";
import pr from "../pr/index";
import branch from "../branch/index";
import safetyRules from "../safety-rules/index";
import saving from "../saving/index";
import tendy from "../tendy/index";
import tickets from "../tickets/index";
import tunnels from "../tunnels/index";
import values from "../values/index";
import garden from "./index";
import { saidTo, WORDS } from "./words";

const SHIPPED = [
  board,
  build,
  buildAndLand,
  databases,
  files,
  garden,
  github,
  memory,
  messages,
  pr,
  branch,
  safetyRules,
  saving,
  tendy,
  tickets,
  tunnels,
  values,
];

const TOOLS = new Set([
  ...SHIPPED.flatMap((toolkit) =>
    Object.keys(toolkit.tools).map((tool) => `${toolkit.id}.${tool}`),
  ),
  PROCEDURES["tendies.start"].tool.call,
  PROCEDURES["machines.held"].tool.call,
  PROCEDURES["tendies.move"].tool.call,
  PROCEDURES["tendies.answerMove"].tool.call,
  PROCEDURES["tendies.order"].tool.call,
  PROCEDURES["tendy.options"].tool.call,
  PROCEDURES["tendy.pick"].tool.call,
  PROCEDURES["settings.read"].tool.call,
  PROCEDURES["settings.change"].tool.call,
  PROCEDURES["settings.carry"].tool.call,
  PROCEDURES["secrets.ask"].tool.call,
  PROCEDURES["tendies.snooze"].tool.call,
]);

const named = (text: string): readonly string[] =>
  [...text.matchAll(/`([a-z][a-z-]*)\.([a-zA-Z]+)`/g)].map(
    (match) => `${match[1]}.${match[2]}`,
  );

const TEXTS = [
  ...WORDS.map((one) => one.says),
  garden.tools.about.says,
  PROCEDURES["tendies.start"].tool.says,
  PROCEDURES["machines.held"].tool.says,
  garden.tools.peers.says,
  messages.tools.mail.says,
];

describe("the texts a Tendy reads about Tend", () => {
  test("the Tend definition covers every agent and the garden each one has", () => {
    expect(WORDS.find(({ word }) => word === "Tend")!.says).toContain(
      "directs agents",
    );
    expect(WORDS.find(({ word }) => word === "Tend")!.says).toContain(
      "each Tendy has a garden",
    );
  });

  test("garden says to name a Tendy one starts for its work, since its garden goes by that name", () => {
    expect(WORDS.find((one) => one.word === "garden")!.says).toContain(
      "Name a Tendy you start for its work, as the person calls the project or the piece of work: its garden goes by that name wherever the person reads it.",
    );
  });

  test("garden says a garden with no repository of its own is given one with garden.chooseRepository, and only a chosen one is the person's to change", () => {
    expect(WORDS.find((one) => one.word === "garden")!.says).toContain(
      "A garden with no repository of its own is given one with `garden.chooseRepository`, except Home; changing one already chosen is the person's, on that garden's board.",
    );
  });

  test("condition says that a wait said with pr.waitFor holds for the Tendy that tends the pull request", () => {
    expect(WORDS.find((one) => one.word === "condition")!.says).toContain(
      "what you said with `pr.waitFor` for a pull request you tend,",
    );
  });

  test("settings proposals name the tool the Tendy calls and the Save button the person sees", () => {
    const entries = [
      "garden",
      "toolkit",
      "Automations",
      "settings",
      "person's folder",
    ].map((word) => WORDS.find((one) => one.word === word)!.says);
    expect(
      entries.map((says) => [
        says.includes("`settings.change`"),
        says.includes("Save"),
        /only the person/.test(says),
      ]),
    ).toEqual(entries.map(() => [true, true, false]));
  });

  test("settings says never to send the person to set a setting by hand, and whom to mail instead", () => {
    const says = WORDS.find((one) => one.word === "settings")!.says;
    expect([
      says.includes("Never tell the person to set it by hand."),
      says.includes("mail the Tendy heading that garden, or Home's Tendy"),
    ]).toEqual([true, true]);
  });

  test("garden.peers says a quiet turn is still working, with how long it has been quiet, and never calls it stalled", () => {
    const says = garden.tools.peers.says;
    expect([
      says.includes("state.kind working"),
      says.includes("silentFor"),
      says.includes("working · quiet 18 min"),
      /silent[^F]/.test(says),
    ]).toEqual([true, true, true, false]);
  });

  test("every toolkit.tool they name in backticks is a tool a shipped toolkit has", () => {
    expect(TEXTS.flatMap(named).filter((call) => !TOOLS.has(call))).toEqual([]);
  });

  test("none tells garden.start to take a place, which its input no longer has", () => {
    expect(
      [...TEXTS, garden.tools.fork.says].filter((text) =>
        /garden\.start\W[^.]*(place|inside or beside)/.test(text),
      ),
    ).toEqual([]);
  });

  test("they name tools at all, so the check above reads them", () => {
    expect(TEXTS.flatMap(named).length).toBeGreaterThan(20);
  });

  test("the glossary holds the words a Tendy meets, and none a tool's own description already says", () => {
    expect(WORDS.map((one) => one.word)).toEqual([
      "Tend",
      "Tendy",
      "garden",
      "Gardener",
      "move",
      "snooze",
      "Backyard",
      "board",
      "[tend selection]",
      "kit",
      "standing",
      "result",
      "work",
      "condition",
      "memory",
      "ask",
      "look",
      "mail",
      "brief",
      "role",
      "skill",
      "toolkit",
      "tool",
      "listener",
      "Automations",
      "settings",
      "program",
      "fallback",
      "fork",
      "Safety",
      "machine",
      "folder",
      "person's folder",
    ]);
  });

  test("garden.about says when to call it and that it tells which tools it names are not the caller's", () => {
    const says = garden.tools.about.says;
    expect([
      says.startsWith(
        "Explains one word of Tend: what it is, the tool for it, and what only the person does.",
      ),
      says.endsWith(
        "It names tools as toolkit.tool, for every role, and says which of them you do not hold.",
      ),
    ]).toEqual([true, true]);
  });

  test("the toolkit word sends a Tendy to the source for what a toolkit does, and never to its name", () => {
    const says = WORDS.find((one) => one.word === "toolkit")!.says;
    expect([
      says.includes("`garden.source`"),
      says.includes("`toolkits/`"),
      says.includes("`defineToolkit`"),
      says.endsWith(
        "Never tell what a toolkit does from its name. If you cannot read it, say so.",
      ),
    ]).toEqual([true, true, true, true]);
  });

  test("the tool word ends on telling the person which tool stopped the work", () => {
    expect(WORDS.find((one) => one.word === "tool")?.says).toEndWith(
      "When your work is stopped for want of a tool, tell the person which.",
    );
  });

  test("the Gardener word says nothing of a Tendy's goes through it, not that nothing does", () => {
    expect(WORDS.find((one) => one.word === "Gardener")?.says).toContain(
      "Nothing of a Tendy's goes through it: `messages.mail` goes to the Tendy that needs the words",
    );
  });

  test("the program word distinguishes starting a Tendy, switching its choice and proposing shared defaults", () => {
    const said = WORDS.find((one) => one.word === "program")!.says;
    expect([
      said.includes("`tendy.options`") &&
        said.includes("`tendy.pick`") &&
        said.includes("`settings.change`"),
      said.includes("unless `garden.start` names a route"),
      said.includes("No tool chooses them"),
      PROCEDURES["tendies.start"].tool.says.includes(
        "route is null to run on what the garden's settings choose",
      ),
    ]).toEqual([true, true, false, true]);
  });

  test("the move word says the person asks and answers the same way and that placing one among those beside it asks nobody, leaving how both Gardeners agree to the tools that ask and answer", () => {
    const said = WORDS.find((one) => one.word === "move")!.says;
    expect(named(said)).toEqual(["garden.move", "garden.order"]);
    expect([
      said.includes("The person asks the same way"),
      said.includes("may answer for either side"),
      said.includes("nobody is asked"),
      said.includes("lapses"),
      PROCEDURES["tendies.move"].tool.says.includes(
        "Nothing moves until both agree",
      ),
      PROCEDURES["tendies.answerMove"].tool.says.includes(
        `at most ${WHY_AT_MOST} characters`,
      ),
    ]).toEqual([true, true, true, false, true, true]);
  });

  test("the result word says the Tendy that started one is woken by its result once, and garden.start says a starter is woken once, so it ends its turn rather than wait in it", () => {
    expect(WORDS.find((one) => one.word === "result")?.says).toBe(
      "What a Tendy leaves when its work is finished: an outcome and a few words. It leaves it with `garden.leaveResult`, or, when its role holds a unit that owes one, with that unit's own call, such as `build.handIn`. The Tendy that started it is woken by it once; anyone reads its opening in `garden.peers` and all of it in `garden.result`.",
    );
    expect([
      PROCEDURES["tendies.start"].tool.says.includes(
        "You are woken once when it finishes: by the result it leaves, or by word that it went idle twice without one. So end your turn rather than wait in it; `garden.peers` shows its state meanwhile.",
      ),
      PROCEDURES["tendies.start"].tool.says.includes("You are not woken"),
    ]).toEqual([true, false]);
  });

  test("a Tendy that holds nothing is told of every tool a word names, as Tend itself reads tool names", () => {
    const told = WORDS.map((one) => [
      one.word,
      [...new Set(callsNamed(one.says).map(String))].filter(
        (call) => !saidTo(one, []).slice(one.says.length).includes(call),
      ),
      saidTo(one, callsNamed(one.says)) === one.says,
    ]);
    expect(told).toEqual(WORDS.map((one) => [one.word, [], true]));
  });

  test("a tool a word names twice is told as lacking once", () => {
    const lid = { word: "lid", says: "`jar.open` lifts it, `jar.open` again." };
    expect([saidTo(lid, []), saidTo(lid, ["jar.open"])]).toEqual([
      `${lid.says}\n\nYou do not hold \`jar.open\`.`,
      lid.says,
    ]);
  });

  test("no two words of the glossary share a name, whatever its case", () => {
    const keys = WORDS.map((one) => one.word.toLowerCase());
    expect(keys.filter((key, at) => keys.indexOf(key) !== at)).toEqual([]);
  });
});

describe("the board, as garden.about says it", () => {
  test("board is the primary visual surface via board.note by default, and a proposal is only for a change that should last", () => {
    const said = WORDS.find((one) => one.word === "board")!.says;
    expect(said).toContain("`board.note`");
    expect(said).toContain("without waiting to be asked");
    expect(said).toContain(
      "`board.add` and `board.show` propose regions that should last beyond the work, which the person keeps or drops.",
    );
  });
});
