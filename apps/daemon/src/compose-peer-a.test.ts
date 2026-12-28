import { afterEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  isRecord,
  placeWordsOf,
  RegionId,
  PageId,
  TendyId,
  type Letter,
  type NewComment,
  type Json,
  type ListedSetting,
  type TendyLine,
  type TranscriptRow,
} from "../../../packages/protocol/src/index";
import { refused } from "../../../packages/tend/src/answers";
import type { Data } from "../../../packages/view/src/index";
import { homeKnownOf } from "../../../packages/view/src/set-up";
import { realWorld } from "../../../packages/world/src/real";
import { mintLinkCredential, PING_WAIT_MS } from "./link/index";
import { partKey } from "./runtime/stores";
import { openWriter } from "./state/index";
import { sealedClient } from "./phone/test-support/phone";
import { startRelay } from "../../relay/src/program";
import { asideFolderOf, type Copy } from "./tendies/home-copy";
import { FAR_HOME_COPY } from "./tendies/home-move";
import {
  arrived,
  DEVBOX,
  FAKE_REPO,
  LEAP_BUDGET,
  LEAP_MS,
  ROOT,
  UNTOLD,
  cleanupScratch,
  composedAs,
  composedWith,
  cutOff,
  daemonOf,
  farBuilder,
  firstData,
  homeOf,
  kindOfBody,
  leapedUntil,
  leaping,
  linesOf,
  linkKind,
  linkedAs,
  linkedPairOn,
  listedOf,
  listedOn,
  nameOn,
  partsOf,
  restingLeaps,
  rowsOf,
  rpc,
  rpcAnswer,
  sayOf,
  scratch,
  socketOf,
  startHeld,
  startOn,
  stateValuesOf,
  tendyToken,
  until,
  whyOfBody,
  type Daemon,
} from "./test-support/compose-harness";
import {
  BUILT,
  PAGE_READ,
  PLAN,
  atHome,
  boardOn,
  cycled,
  dataUntil,
  devboxPair,
  homeIdle,
  homePartsOf,
  homeSettingsOf,
  keptCopyOn,
  keptPair,
  movedTo,
  paged,
  parentsHeld,
  personWords,
  raised,
  rootCode,
  rootPair,
  rootSpoken,
  rootsOn,
  sameBoard,
  sentOf,
  textUnder,
  tool,
  treeOf,
} from "./test-support/compose-peer-harness";

afterEach(cleanupScratch);

describe("what a daemon keeps for the Tendies it hosts is shown by its peer", () => {
  test("a Tendy at Home shows on devbox with the board Home keeps for it, after a board change at Home", async () => {
    const pair = await keptPair();
    const { near, token } = await atHome(pair);
    await tool(pair.home, token, "reach.propose", {});
    const proposedAtHome = (await firstData(pair.home)).data;
    const proposed = await dataUntil(pair.far(), (data) =>
      sameBoard(data, proposedAtHome, near),
    );
    const locked = await rpc(pair.home, "boards.lock", pair.home.app, {
      board: { kind: "tendy", tendy: near },
    });
    const lockedAtHome = (await firstData(pair.home)).data;
    const shown = await dataUntil(pair.far(), (data) =>
      sameBoard(data, lockedAtHome, near),
    );
    await pair.stop();
    expect([boardOn(proposed, near)?.proposals.length, locked.body]).toEqual([
      1,
      { kind: "changed" },
    ]);
    expect([
      boardOn(shown, near),
      boardOn(shown, near)?.proposals.length,
    ]).toEqual([boardOn(lockedAtHome, near), 0]);
    expect(pair.reports).toEqual([]);
  });

  test("a region and a page a Tendy at Home drew are in devbox's data, the page's body opens there, and Home's root is shown there as the one root", async () => {
    const pair = await keptPair();
    const { root, near, token } = await atHome(pair);
    await paged(pair.home, token);
    const data = await dataUntil(pair.far(), (seen) => seen.pages.length > 0);
    const read = await rpc(pair.far(), "boards.page", pair.far().app, {
      tendy: near,
      page: PLAN,
    });
    await pair.stop();
    expect([data.pages, data.drawn]).toEqual([
      [{ tendy: near, page: PLAN, format: "markdown", revision: 1 }],
      [
        {
          by: near,
          region: RegionId.spelled("canvas"),
          view: { kind: "page", tendy: near, page: PLAN },
          made: { kind: "tendy", tendy: near },
          at: expect.any(String),
        },
      ],
    ]);
    expect(read.body).toEqual(PAGE_READ);
    const named = [
      ...data.tendies.map((one) => one.id),
      ...data.asks.map((one) => one.from),
      ...data.drawn.map((one) => one.by),
      ...data.pages.map((one) => one.tendy),
      ...data.threads.map((one) => one.tendy),
    ];
    expect([
      named.includes(root),
      data.tendies.filter((one) => one.parent === null).map((one) => one.id),
    ]).toEqual([true, [root]]);
  });

  test("an open ask of a Tendy at Home is in devbox's data; answered there, the answer reaches the Tendy at Home, and the ask leaves both daemons' data", async () => {
    const pair = await keptPair();
    const { near, token } = await atHome(pair);
    const ask = await raised(pair.home, token);
    const shown = await dataUntil(pair.far(), (data) => data.asks.length > 0);
    const answer = await rpc(pair.far(), "asks.answer", pair.far().app, {
      ask,
      version: 1,
      replies: [{ kind: "picked", labels: ["No"], words: "" }],
    });
    const mails = await until(
      async () =>
        (await rowsOf(pair.home, near)).filter((row) => row.kind === "mail"),
      (rows) => rows.length > 0,
    );
    const left = await dataUntil(pair.far(), (data) => data.asks.length === 0);
    const leftHome = (await firstData(pair.home)).data;
    await pair.stop();
    expect([
      ask.startsWith("ask-"),
      shown.asks.map((one) => [String(one.id), one.from]),
    ]).toEqual([true, [[ask, near]]]);
    expect([
      answer.status,
      (answer.body as { readonly ask: string }).ask,
      mails.length,
    ]).toEqual([200, ask, 1]);
    expect([left.asks, leftHome.asks]).toEqual([[], []]);
    expect(pair.reports).toEqual([]);
  });

  test("an ask of a Tendy at Home answered on devbox is in both daemons' data as answered", async () => {
    const pair = await keptPair();
    const { near, token } = await atHome(pair);
    const ask = await raised(pair.home, token);
    await dataUntil(pair.far(), (data) => data.asks.length > 0);
    await rpc(pair.far(), "asks.answer", pair.far().app, {
      ask,
      version: 1,
      replies: [{ kind: "picked", labels: ["No"], words: "" }],
    });
    const far = await dataUntil(pair.far(), (data) => data.answered.length > 0);
    const home = (await firstData(pair.home)).data;
    await pair.stop();
    const answeredOf = (data: Data) =>
      data.answered.map((one) => [
        String(one.ask.id),
        one.ask.from,
        one.replies,
      ]);
    expect([answeredOf(far), answeredOf(home)]).toEqual([
      [[ask, near, [{ kind: "picked", labels: ["No"], words: "" }]]],
      [[ask, near, [{ kind: "picked", labels: ["No"], words: "" }]]],
    ]);
    expect(pair.reports).toEqual([]);
  });

  test("a parent at Home answered on devbox from its child's garden there is told to that child, across the link, and to no garden above the parent", async () => {
    const pair = await keptPair();
    const { root, near, token } = await atHome(pair);
    const child = await startOn(pair.home, near, "devbox", "yolo");
    await listedOn(pair.far(), child);
    const ask = await raised(pair.home, token);
    await dataUntil(pair.far(), (data) => data.asks.length > 0);
    await rpc(pair.far(), "asks.answer", pair.far().app, {
      ask,
      version: 1,
      replies: [{ kind: "picked", labels: ["No"], words: "" }],
    });
    await dataUntil(pair.far(), (data) => data.answered.length > 0);
    const answeredIn = (garden: TendyId) =>
      rpc(pair.far(), "asks.answeredFrom", pair.far().app, { ask, garden });
    const above = await answeredIn(root);
    const told = await answeredIn(child);
    await pair.stop();
    expect([above.status, told.status, told.body]).toEqual([
      404,
      200,
      { fyi: expect.any(String) },
    ]);
    expect(pair.reports).toEqual([]);
  });

  test.each(["here", "devbox"] as const)(
    "retrying a message to a Tendy running %s leaves its program question open until the person says something new",
    async (where) => {
      const pair = await keptPair();
      try {
        const here = where === "here";
        const tendy = here
          ? (await atHome(pair)).near
          : (await farBuilder(pair, "yolo")).far;
        const owner = here ? pair.home : pair.far();
        const send = (words: string) =>
          rpc(pair.home, "tendies.say", pair.home.app, {
            tendy,
            words,
            id: sayOf(words),
            goes: "now",
            files: [],
            pointed: [],
          });
        const words = "ask the person whether to go on";
        const sent = await send(words);
        const { asks } = await dataUntil(
          here ? pair.far() : pair.home,
          (data) => data.asks.some((one) => one.askedBy === "program"),
        );
        const question = asks.find((one) => one.askedBy === "program")!;
        // The page lost the first reply and sent exactly the same request.
        expect((await send(words)).body).toEqual(sent.body);
        expect((await firstData(owner)).data.asks).toContainEqual(question);
        expect(owner.program.answers()).toEqual([]);
        await send("never mind the question");
        expect(owner.program.answers().map((one) => one.answer)).toEqual([
          { kind: "dismissed" },
        ]);
        expect((await firstData(owner)).data.asks).not.toContainEqual(question);
      } finally {
        await pair.stop();
      }
    },
  );

  test("a question a Tendy at Home's program asks is in devbox's data as asked by the program; answered, dismissed or talked over on devbox it stays open, answered at Home the answer reaches the program and never goes by mail, and a second one dismissed at Home reaches it as a dismissal", async () => {
    const pair = await keptPair();
    const { near } = await atHome(pair);
    const asked = async (words: string): Promise<Data> => {
      await rpc(pair.home, "tendies.say", pair.home.app, {
        tendy: near,
        words,
        id: sayOf(words),
        goes: "now",
        files: [],
        pointed: [],
      });
      return dataUntil(pair.far(), (data) =>
        data.asks.some((ask) => ask.askedBy === "program"),
      );
    };
    const first = await asked("ask the person whether to go on");
    const one = first.asks.find((ask) => ask.askedBy === "program")!.id;
    const yes = {
      ask: one,
      version: 1,
      replies: [{ kind: "picked", labels: ["Yes"], words: "" }],
    } as const;
    const tried = [
      await rpc(pair.far(), "asks.answer", pair.far().app, yes),
      await rpc(pair.far(), "asks.dismiss", pair.far().app, { ask: one }),
    ];
    await rpc(pair.far(), "tendies.say", pair.far().app, {
      tendy: near,
      words: "never mind the question",
      id: sayOf("never mind the question"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const open = (await firstData(pair.home)).data.asks.map((ask) => ask.id);
    const unheard = pair.home.program.answers().length;
    const answer = await rpc(pair.home, "asks.answer", pair.home.app, yes);
    await dataUntil(pair.far(), (data) => data.asks.length === 0);
    const second = await asked("ask the person again");
    const two = second.asks.find((ask) => ask.askedBy === "program")!.id;
    const dismissed = await rpc(pair.home, "asks.dismiss", pair.home.app, {
      ask: two,
    });
    const left = await dataUntil(pair.far(), (data) => data.asks.length === 0);
    const leftHome = (await firstData(pair.home)).data;
    const mails = (await rowsOf(pair.home, near)).filter(
      (row) => row.kind === "mail",
    );
    const answers = pair.home.program.answers().map((one) => one.answer);
    await pair.stop();
    expect([
      first.asks.map((ask) => [ask.from, ask.askedBy]),
      answer.status,
      dismissed.status,
      dismissed.body,
    ]).toEqual([[[near, "program"]], 200, 200, { dismissed: two }]);
    expect(tried.map(({ body }) => JSON.stringify(body))).toEqual(
      tried.map(() =>
        expect.stringContaining(
          "answered in Tend on the computer you sit at, or on a phone paired with it",
        ),
      ),
    );
    expect([open, unheard]).toEqual([[one], 0]);
    expect(answers).toEqual([
      { kind: "replies", replies: [{ kind: "picked", labels: ["Yes"] }] },
      { kind: "dismissed" },
    ]);
    expect([left.asks, leftHome.asks, mails]).toEqual([[], [], []]);
    expect(pair.reports).toEqual([]);
  });

  test("a thread on a page of a Tendy at Home is in devbox's data, and a reply and a resolve sent on devbox land at Home", async () => {
    const pair = await keptPair();
    const { near, token } = await atHome(pair);
    await paged(pair.home, token);
    const comment: NewComment = {
      about: { kind: "page", page: PLAN, on: { kind: "page" } },
      body: "Which Friday?",
    };
    const letter: Letter = { kind: "comments", to: near, comments: [comment] };
    const sent = await rpc(pair.far(), "comments.send", pair.far().app, {
      letter,
      key: "draft-1",
    });
    const shown = await dataUntil(
      pair.far(),
      (data) => data.threads.length > 0,
    );
    const thread = shown.threads[0]!.id;
    const replied = await rpc(pair.far(), "comments.reply", pair.far().app, {
      thread,
      body: "The 20th.",
    });
    const resolved = await rpc(pair.far(), "comments.resolve", pair.far().app, {
      thread,
      resolved: true,
    });
    const atHomeThreads = (await firstData(pair.home)).data.threads;
    const onDevbox = await dataUntil(
      pair.far(),
      (data) => data.threads[0]?.resolved !== null,
    );
    const parts = [await partsOf(pair.home), await partsOf(pair.far())];
    await pair.stop();
    expect([sent.body, replied.body, resolved.body]).toEqual([
      { sent: 1 },
      { replied: thread },
      { resolved: thread },
    ]);
    expect(
      atHomeThreads.map((one) => [
        one.tendy,
        one.replies.map((reply) => [reply.from, reply.body]),
        one.resolved?.by ?? null,
      ]),
    ).toEqual([
      [near, [[{ kind: "person" }, "The 20th."]], { kind: "person" }],
    ]);
    expect(onDevbox.threads).toEqual(atHomeThreads);
    expect(
      parts.map((held) => held.includes(partKey(["comments", near]))),
    ).toEqual([true, false]);
  });

  test("with the link cut, devbox's data still shows what it last read of Home, and an answer to Home's ask waits for the link to Home, listed in devbox's data", async () => {
    const pair = await keptPair();
    const { near, token } = await atHome(pair);
    await paged(pair.home, token);
    const ask = await raised(pair.home, token);
    const before = await dataUntil(
      pair.far(),
      (data) => data.asks.length > 0 && data.pages.length > 0,
    );
    await pair.home.stop();
    const cut = (await firstData(pair.far())).data;
    const answer = await rpc(pair.far(), "asks.answer", pair.far().app, {
      ask,
      version: 1,
      replies: [{ kind: "picked", labels: ["No"], words: "" }],
    });
    const waiting = (await firstData(pair.far())).data.waiting;
    await pair.stopFar();
    expect([cut.asks, cut.drawn, cut.pages, boardOn(cut, near)]).toEqual([
      before.asks,
      before.drawn,
      before.pages,
      boardOn(before, near),
    ]);
    expect([
      answer.status,
      waiting.map((one) => [one.procedure, one.about, one.machine]),
    ]).toEqual([
      202,
      [["asks.answer", { kind: "kept", what: "ask", id: ask }, "local"]],
    ]);
  });

  test("through Home's socket a Tendy on devbox shows its board, page, region and ask as devbox lists them, each once, and Home's document holds no part for them", async () => {
    const pair = await keptPair();
    const { far, token } = await farBuilder(pair, "yolo");
    await paged(pair.far(), token);
    const ask = await raised(pair.far(), token);
    await tool(pair.far(), token, "reach.propose", {});
    const data = await dataUntil(
      pair.home,
      (seen) =>
        seen.asks.length > 1 &&
        seen.pages.length > 0 &&
        (boardOn(seen, far)?.proposals.length ?? 0) > 0,
    );
    const parts = [await partsOf(pair.home), await partsOf(pair.far())];
    await pair.stop();
    expect([
      data.tendies.filter((one) => one.id === far).length,
      boardOn(data, far)?.proposals.length,
    ]).toEqual([1, 1]);
    expect([
      data.pages.map((one) => one.tendy),
      data.drawn.map((one) => one.by),
      data.asks
        .map((one) => [
          one.askedBy === "proposal" ? "proposals" : String(one.id),
          one.from,
        ])
        .sort(),
    ]).toEqual([
      [far],
      [far],
      [
        [ask, far],
        ["proposals", far],
      ].sort(),
    ]);
    expect(
      parts.map((held) =>
        [partKey(["boards", far]), partKey(["draws", far])].map((key) =>
          held.includes(key),
        ),
      ),
    ).toEqual([
      [false, false],
      [true, true],
    ]);
  });

  test("after the listings settle, both sockets hand the app the same tree: the same Tendies with the same parent, machine, name and role, the same asks, drawn regions, pages and threads; one Tendy has no parent and every parent named is held, on both; Home's Tendy is refused a page until a canvas region is proposed on its board", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    const rootToken = await rootSpoken(pair, root);
    const near = await startOn(pair.home, root, "local", "yolo");
    const far = await startOn(pair.home, root, "devbox", "yolo");
    const nearToken = tendyToken(
      pair.home,
      pair.home.program.launches().length - 1,
    );
    await paged(pair.home, nearToken);
    await raised(pair.home, nearToken);
    await paged(pair.far(), tendyToken(pair.far(), 0));
    await raised(pair.home, rootToken);
    const rootPaged = await paged(pair.home, rootToken);
    const comment: NewComment = {
      about: { kind: "page", page: PLAN, on: { kind: "page" } },
      body: "Which Friday?",
    };
    await rpc(pair.home, "comments.send", pair.home.app, {
      letter: { kind: "comments", to: near, comments: [comment] },
      key: "draft-1",
    });
    const settled = (both: readonly Data[]): boolean =>
      JSON.stringify(treeOf(both[0]!)) === JSON.stringify(treeOf(both[1]!)) &&
      both[0]!.tendies.length === 3 &&
      both[0]!.asks.length === 2 &&
      both[0]!.pages.length === 2 &&
      both[0]!.threads.length === 1;
    const both = await leapedUntil(
      pair.clock,
      async () =>
        [
          (await firstData(pair.home)).data,
          (await firstData(pair.far())).data,
        ] as const,
      settled,
    );
    const rootName = await nameOn(pair.home, root);
    await pair.stop();
    const [atHome, onDevbox] = both;
    expect(rootPaged).toEqual(
      refused(
        "invalid",
        `${rootName}'s board has no region for ${rootName} to fill, so "canvas" cannot be filled: a list, a table or a note for the work at hand is shown with board.note; a place for pages that should last beyond this piece of work is proposed with board.add (component canvas, source garden.canvas)`,
      ),
    );
    expect(treeOf(onDevbox)).toEqual(treeOf(atHome));
    expect(atHome.tendies.map((one) => one.id).sort()).toEqual(
      [root, near, far].sort(),
    );
    expect(
      [atHome, onDevbox].map((data) => [
        data.tendies.filter((one) => one.parent === null).map((one) => one.id),
        parentsHeld(data),
      ]),
    ).toEqual([
      [[root], true],
      [[root], true],
    ]);
    expect(pair.reports).toEqual([]);
  });

  test("Home's Tendy's name names one Tendy on both daemons: mail to it by that name from a Tendy on devbox reaches Home's root", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    const far = await startOn(pair.home, root, "devbox", "yolo");
    await listedOn(pair.far(), far);
    const farName = await nameOn(pair.home, far);
    const rootName = await nameOn(pair.home, root);
    const mailed = (
      await rpc(pair.far(), "tools.call", tendyToken(pair.far(), 0), {
        call: "crew.mail",
        input: { to: rootName, body: "the devbox shelf is stocked" },
      })
    ).body;
    const delivered = await leapedUntil(
      pair.clock,
      async () => pair.home.program.deliveries().map((one) => one.text),
      (texts) => texts.length > 0,
    );
    const named = [
      (await linesOf(pair.home)).filter((one) => one.name === rootName).length,
      (await linesOf(pair.far())).filter((one) => one.name === rootName).length,
    ];
    await pair.stop();
    expect([mailed, named]).toEqual([
      { kind: "done", done: { mailed: root } },
      [1, 1],
    ]);
    expect(delivered).toEqual([
      `Mail from ${farName}, a Tendy you started; if you will not do what it asks, tell ${farName} so with \`messages.mail\`:\n\nthe devbox shelf is stocked`,
    ]);
  });

  test("from devbox's socket in the person's hand, words said to the root arrive, an ask the root raised is answered and the pick kept as a line said to the root, and a new name for the root lands at Home; a proposal for Home's board is refused", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    const rootToken = await rootSpoken(pair, root);
    const ask = await raised(pair.home, rootToken);
    await dataUntil(pair.far(), (data) =>
      data.asks.some((one) => one.id === ask),
    );
    const answered = await rpc(pair.far(), "asks.answer", pair.far().app, {
      ask,
      version: 1,
      replies: [{ kind: "picked", labels: ["No"], words: "" }],
    });
    const proposed = await rpc(pair.far(), "boards.propose", pair.far().app, {
      board: { kind: "home" },
      edit: { kind: "remove", region: "asks" },
    });
    const renamed = await rpc(pair.far(), "tendies.rename", pair.far().app, {
      tendy: root,
      name: "Homestead",
    });
    const rows = await until(
      () => rowsOf(pair.home, root),
      (seen) => seen.some((row) => row.kind === "mail"),
    );
    const shown = await dataUntil(pair.far(), (data) =>
      data.tendies.some(
        (one) => one.id === root && String(one.name) === "Homestead",
      ),
    );
    const atHome = (await firstData(pair.home)).data;
    await pair.stop();
    expect([
      answered.status,
      kindOfBody(renamed.body),
      JSON.stringify(proposed.body),
    ]).toEqual([
      200,
      "done",
      expect.stringContaining(
        "this is done in Tend on the computer you sit at",
      ),
    ]);
    const said = (row: TranscriptRow): readonly string[] => {
      if (row.kind === "answer") return row.picks.map((pick) => pick.line);
      return row.kind === "person" ? [row.words] : [];
    };
    expect(rows.flatMap(said)).toEqual(["hello Home, from devbox", "No"]);
    expect([
      boardOn(atHome, root)?.proposals.length,
      boardOn(shown, root),
    ]).toEqual([0, boardOn(atHome, root)]);
    expect(pair.reports).toEqual([]);
  });

  test("with the link down, words to the root, an answer to its ask and a new name for it, made on devbox's socket, wait and are each applied once when the link is back", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    const rootToken = await rootSpoken(pair, root);
    const ask = await raised(pair.home, rootToken);
    await dataUntil(pair.far(), (data) =>
      data.asks.some((one) => one.id === ask),
    );
    await cutOff(pair);
    await until(
      () => firstData(pair.far()),
      () => true,
    );
    const answers = [
      await rpc(pair.far(), "tendies.say", pair.far().app, {
        tendy: root,
        words: "while the link was down",
        id: sayOf("while the link was down"),
        goes: "now",
        files: [],
        pointed: [],
      }),
      await rpc(pair.far(), "asks.answer", pair.far().app, {
        ask,
        version: 1,
        replies: [{ kind: "picked", labels: ["No"], words: "" }],
      }),
      await rpc(pair.far(), "tendies.rename", pair.far().app, {
        tendy: root,
        name: "Homestead",
      }),
    ];
    const listed = (await firstData(pair.far())).data.waiting.map((one) => [
      one.procedure,
      one.about,
    ]);
    pair.mend();
    const emptied = await leapedUntil(
      pair.clock,
      async () => (await firstData(pair.far())).data.waiting,
      (waiting) => waiting.length === 0,
    );
    const rows = await leapedUntil(
      pair.clock,
      () => rowsOf(pair.home, root),
      (seen) =>
        seen.filter((row) => row.kind === "mail").length > 0 &&
        seen.some(
          (row) =>
            row.kind === "person" &&
            (row as { readonly words: string }).words ===
              "while the link was down",
        ),
    );
    const atHome = await leapedUntil(
      pair.clock,
      async () => (await firstData(pair.home)).data,
      (data) =>
        data.tendies.some(
          (one) => one.id === root && String(one.name) === "Homestead",
        ),
    );
    await pair.stop();
    expect(answers.map((one) => one.status)).toEqual([202, 202, 202]);
    expect(listed).toEqual([
      ["tendies.say", { kind: "tendy", tendy: root }],
      ["asks.answer", { kind: "kept", what: "ask", id: ask }],
      ["tendies.rename", { kind: "tendy", tendy: root }],
    ]);
    expect(emptied).toEqual([]);
    expect([
      rows.filter(
        (row) =>
          row.kind === "person" &&
          (row as { readonly words: string }).words ===
            "while the link was down",
      ).length,
      rows.filter((row) => row.kind === "mail").length,
      atHome.tendies.filter((one) => String(one.name) === "Homestead").length,
      atHome.asks,
    ]).toEqual([1, 1, 1, []]);
  });

  test("words said to a Tendy on devbox while the link was down wait, unrefused and under their own ids, through all of devbox's start, then arrive once each and in order", async () => {
    const pair = await keptPair();
    const root = await homeOf(pair.home);
    const tendy = await startOn(pair.home, root, "devbox", "yolo");
    await cutOff(pair);
    const said = ["before devbox started", "and after it"];
    for (const words of said)
      await rpc(pair.home, "tendies.say", pair.home.app, {
        tendy,
        words,
        id: sayOf(words),
        goes: "now",
        files: [],
        pointed: [],
      });
    const waiting = async () =>
      (await firstData(pair.home)).data.waiting.map((one) => [
        one.procedure,
        one.id,
        one.refused,
      ]);
    const kept = await waiting();
    const starts = async () =>
      (await rpcAnswer(pair.home, "machines.links", pair.home.app, {})).map(
        (one) => [one.link.kind, one.start.kind],
      );
    await startHeld(async ({ reached, letGo }) => {
      const starting = pair.restartFar();
      await reached;
      pair.mend();
      const sent = sentOf(pair, "tendies.say");
      const heldBack = await leapedUntil(
        pair.clock,
        waiting,
        () => sentOf(pair, "tendies.say") >= sent + 3,
      );
      const during = await starts();
      letGo();
      const far = await starting;
      const emptied = await leapedUntil(
        pair.clock,
        waiting,
        (left) => left.length === 0,
      );
      const rows = await until(
        () => rowsOf(far, tendy),
        (seen) => personWords(seen).length >= said.length,
      );
      const after = await starts();
      await pair.stop();
      expect([kept.length, heldBack, emptied]).toEqual([2, kept, []]);
      expect([during, after]).toEqual([
        [["connected", "starting"]],
        [["connected", "steady"]],
      ]);
      expect(personWords(rows)).toEqual(said);
    });
  });

  test("settings.list on devbox's socket shows the root's values as Home lists them and this machine's secrets, given here or not, with no secret's value; neither lists machines.linked, which each machine lists as its own", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    const given = await rpc(pair.far(), "settings.secret", pair.far().app, {
      id: "vault.key",
      value: "s3cret-on-devbox",
    });
    const onDevbox = await leapedUntil(
      pair.clock,
      async () =>
        await rpcAnswer(pair.far(), "settings.list", pair.far().app, {}),
      (seen) => seen.some((one) => one.setting.id === "gate.safety"),
    );
    const atHome = await rpcAnswer(
      pair.home,
      "settings.list",
      pair.home.app,
      {},
    );
    await pair.stop();
    const shown = (listed: readonly ListedSetting[]) =>
      listed.map((one) => [one.setting.id, one.setting.value, one.from]);
    expect(kindOfBody(given.body)).toBe("done");
    expect(shown(onDevbox).find(([id]) => id === "gate.safety")).toEqual([
      "gate.safety",
      "yolo",
      { kind: "chosen", at: root },
    ]);
    expect([
      shown(onDevbox).find(([id]) => id === "vault.key"),
      shown(atHome).find(([id]) => id === "vault.key"),
    ]).toEqual([
      ["vault.key", null, { kind: "chosen", at: root }],
      ["vault.key", null, { kind: "default" }],
    ]);
    expect([
      onDevbox.some((one) => one.setting.id === "machines.linked"),
      atHome.some((one) => one.setting.id === "machines.linked"),
    ]).toEqual([false, false]);
    expect(JSON.stringify(onDevbox)).not.toContain("s3cret-on-devbox");
    expect(shown(onDevbox).filter(([id]) => id !== "vault.key")).toEqual(
      shown(atHome).filter(([id]) => id !== "vault.key"),
    );
  });

  test("a linked daemon that has not heard from Home holds no Tendy in its data, refuses Home's board in words, and reports nothing", async () => {
    const under = await scratch();
    const reports: string[] = [];
    const alone = await daemonOf(
      await composedWith(
        await rootCode(),
        BUILT,
        FAKE_REPO,
        linkedAs(mintLinkCredential(realWorld()), () => {}),
        under,
        reports,
        restingLeaps(),
      ),
      under,
    );
    const data = (await firstData(alone)).data;
    const locked = await rpc(alone, "boards.lock", alone.app, {
      board: { kind: "home" },
    });
    const listed = await rpc(alone, "settings.list", alone.app, {});
    await alone.stop();
    expect([
      data.tendies,
      data.asks,
      data.drawn,
      data.pages,
      data.threads,
    ]).toEqual([[], [], [], [], []]);
    expect([locked.status, locked.body]).toEqual([
      404,
      {
        error: {
          kind: "unknown",
          why: "boards.lock is about Home's board, and no Home is known to this daemon yet: start Home, or ask again once the machine it runs on has listed it",
        },
      },
    ]);
    expect([listed.body, reports]).toEqual([[], []]);
  });

  test("a linked daemon loads what Home handed to the place --own names and says it was handed, under the path named at Home; with nothing handed there it runs Tend's own code alone and says so; code.own is not among its settings, and a write of it is refused", async () => {
    const under = await scratch();
    const yours = await scratch();
    const nothing = await scratch();
    await mkdir(`${yours}/Hx7Qa2Lm9P/roles`, { recursive: true });
    await writeFile(
      `${yours}/handed`,
      `Hx7Qa2Lm9P\n${"a".repeat(64)}\n/named at home\n`,
    );
    await writeFile(
      `${yours}/Hx7Qa2Lm9P/roles/lighter.ts`,
      `import { defineRole } from ${JSON.stringify(resolve(ROOT, "packages/tend/src/index.ts"))}\nexport default defineRole({ id: "lighter", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })\n`,
    );
    const seenOn = async (own: string | null) => {
      const daemon = await socketOf(
        await composedAs(
          {
            kind: "linked",
            machine: DEVBOX,
            credential: mintLinkCredential(realWorld()),
            askToStop: () => {},
            own,
          },
          under,
          [],
        ),
        under,
      );
      const written = await rpc(daemon, "settings.writeHere", daemon.app, {
        id: "code.own",
        path: [],
        value: yours,
      });
      const listed = listedOf(
        (await rpc(daemon, "settings.listHere", daemon.app, {})).body,
      ).map(([id]) => id);
      const words = await rpc(daemon, "roles.words", daemon.app, {
        role: "lighter",
      });
      const folder = await until(
        async () =>
          await rpcAnswer(daemon, "code.yours", daemon.app, {
            machine: DEVBOX,
          }),
        (seen) => seen.kind !== "loading",
      );
      await daemon.stop();
      return {
        written: written.body,
        listed: listed.includes("code.own"),
        lighter: words.status,
        folder,
      };
    };
    const refusal = {
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: "your folder is named on the machine you sit at, and handed to devbox: ask a Tendy there, such as Home's, to propose it",
      },
    };
    const alone = {
      written: refusal,
      listed: false,
      lighter: 404,
      folder: { kind: "unnamed", from: "handed" },
    };
    expect([
      await seenOn(null),
      await seenOn(nothing),
      await seenOn(`${nothing}/not-there`),
      await seenOn(yours),
    ]).toEqual([
      alone,
      alone,
      alone,
      {
        written: refusal,
        listed: false,
        lighter: 200,
        folder: {
          kind: "current",
          plugins: [],
          from: "handed",
          notes: [],
          refused: [],
          folder: "/named at home",
          roles: ["lighter"],
          toolkits: [],
        },
      },
    ] as never);
  });

  test("a fresh dialing daemon is rootless: its data holds no Tendy and it lists no Home settings; machines.linked is this machine's own, written and listed with no root known; opened again on that state it hosts none", async () => {
    const under = await scratch();
    const fresh = await socketOf(await composedAs(UNTOLD, under, []), under);
    const { data } = await firstData(fresh);
    const homeSettings = (await rpc(fresh, "settings.list", fresh.app, {}))
      .body;
    const written = await rpc(fresh, "settings.writeHere", fresh.app, {
      id: "machines.linked",
      path: [],
      value: {},
    });
    const inHome = await rpc(fresh, "settings.write", fresh.app, {
      tendy: "t-nobody",
      id: "machines.linked",
      path: [],
      value: {},
    });
    const here = listedOf(
      (await rpc(fresh, "settings.listHere", fresh.app, {})).body,
    );
    await fresh.stop();
    const again = await socketOf(await composedAs(UNTOLD, under, []), under);
    const after = await linesOf(again);
    await again.stop();
    expect([
      data.tendies,
      data.machines,
      homeSettings,
      kindOfBody(written.body),
      kindOfBody(inHome.body),
      here,
      after,
    ]).toEqual([
      [],
      [
        {
          kind: "here",
          machine: "local",
          newHome: { kind: "offered" },
          unreached: null,
        },
      ],
      [],
      "done",
      "refused unknown",
      [
        ["machines.linked", {}, true],
        ["appearance", "system", false],
        ["mcpProxy.servers", [], false],
        ["mcpProxy.offInPrograms", [], false],
        ["code.own", "", false],
        ["phone.on", "off", false],
        ["phone.relay", "", false],
        ["phone.relay-here", "off", false],
        ["overlay.on", "off", false],
        ["overlay.keys", "Control+Option+Space", false],
        ["overlay.watch", false, false],
        ["overlay.listen", false, false],
        ["overlay.wakeWords", "hey Tendy, Tendy", false],
        ["overlay.excluded", "", false],
        ["overlay.allowed", [], false],
        ["overlay.watchFor", 1_800_000, false],
      ],
      [],
    ]);
  });

  test("Home started on devbox from the dialing daemon's socket runs there, and the dialing daemon's data shows the tree; asked again on either socket for either machine it is refused naming devbox", async () => {
    const pair = await devboxPair();
    const root = await homeOf(pair.home);
    const { data } = await firstData(pair.home);
    const layout = await rpc(pair.home, "boards.layout", pair.home.app, {
      tendy: root,
      choice: null,
    });
    const asked: readonly (readonly [Daemon, string])[] = [
      [pair.home, "local"],
      [pair.home, "devbox"],
      [pair.far(), "devbox"],
      [pair.far(), "local"],
    ];
    const again = await Promise.all(
      asked.map(([daemon, machine]) =>
        rpc(daemon, "tendies.startHome", daemon.app, { machine }),
      ),
    );
    const kept = [await partsOf(pair.home), await partsOf(pair.far())].map(
      (parts) => parts.includes(partKey(["roster", "tendies", root])),
    );
    const nowhere = await rpc(pair.home, "tendies.startHome", pair.home.app, {
      machine: "elsewhere",
    });
    await pair.stop();
    expect(layout.body).toEqual({ kind: "current", component: "board.home" });
    expect([
      data.tendies.map((one) => [one.id, one.parent, one.machine]),
      kept,
    ]).toEqual([[[root, null, "devbox"]], [false, true]]);
    expect(again.map((one) => kindOfBody(one.body))).toEqual(
      asked.map(() => "refused invalid"),
    );
    expect(kindOfBody(nowhere.body)).toBe("refused invalid");
    expect(pair.reports).toEqual([]);
  });

  test("activity reaches the daemon with the phone from the other machine and expires without a further heartbeat", async () => {
    const pair = await devboxPair();
    const far = pair.far();
    const read = () =>
      rpcAnswer(far, "person.activity", far.app, { kind: "check" });
    try {
      expect(await read()).toEqual({ active: false });
      await rpcAnswer(pair.home, "person.activity", pair.home.app, {
        kind: "window",
      });
      expect(await read()).toEqual({ active: true });
      expect(
        await rpcAnswer(pair.home, "person.activity", pair.home.app, {
          kind: "check",
        }),
      ).toEqual({ active: false });
      pair.clock.leap(26_000);
      expect(await read()).toEqual({ active: false });
    } finally {
      await pair.stop();
    }
  });

  test("devbox holding Home, opened again while the machine that dials it is stopped, shows Home on its own socket, as a page or a phone reaches it, and Home takes words", async () => {
    const pair = await devboxPair();
    const root = await homeOf(pair.home);
    await pair.home.stop();
    const far = await pair.restartFar();
    const { data } = await firstData(far);
    const words = "hello Home, alone on devbox";
    const said = await rpc(far, "tendies.say", far.app, {
      tendy: root,
      words,
      id: sayOf(words),
      goes: "now",
      files: [],
      pointed: [],
    });
    const heard = await until(
      async () =>
        far.program
          .deliveries()
          .map((one) => one.text)
          .join("\n"),
      (texts) => texts.includes(words),
    );
    await pair.stopFar();
    expect([
      homeKnownOf(data).kind,
      data.tendies.find((one) => one.parent === null)?.id,
      kindOfBody(said.body),
      heard.includes(words),
    ]).toEqual(["home", root, "done", true]);
  });

  test("with Home on devbox and devbox silent, the window's first reads on the dialing daemon answer at once and list Home on devbox, and a read of Home's board answers a refusal once the link gives devbox up", async () => {
    const pair = await devboxPair();
    const root = await homeOf(pair.home);
    pair.stall();
    let given = false;
    const asked = await arrived(pair.home, "boards.page", pair.home.app, {
      tendy: root,
      page: PageId.spelled("plan"),
    });
    const board = asked.answer.then((answer) => {
      given = true;
      return answer;
    });
    const { data } = await firstData(pair.home);
    const here = await rpc(pair.home, "settings.listHere", pair.home.app, {});
    const homeSettings = await rpc(
      pair.home,
      "settings.list",
      pair.home.app,
      {},
    );
    const answeredBeforeLeaps = given;
    await leapedUntil(
      pair.clock,
      async () => given,
      (seen) => seen,
    );
    const page = await board;
    pair.mend();
    await pair.stop();
    expect([
      data.tendies.map((one) => [one.id, one.machine]),
      here.status,
      homeSettings.status,
      answeredBeforeLeaps,
      given,
      page.status,
      page.body,
    ]).toEqual([
      [[root, "devbox"]],
      200,
      200,
      false,
      true,
      503,
      {
        error: {
          kind: "machine",
          why: "the link to devbox is down, so it got no answer",
        },
      },
    ]);
  });

  test("devbox's phone is turned on and paired from the dialing daemon's socket across the link: devbox claims the route and keeps the phone, and the dialing daemon keeps no phone of its own", async () => {
    const pair = await devboxPair();
    const real = realWorld();
    const relay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      clock: real.clock,
      random: real.random,
      crypto: real.crypto,
      publicUrl: null,
      report: () => {},
    });
    const written = [
      await rpc(pair.home, "settings.writeOn", pair.home.app, {
        machine: "devbox",
        id: "phone.relay",
        path: [],
        value: relay.url,
      }),
      await rpc(pair.home, "settings.writeOn", pair.home.app, {
        machine: "devbox",
        id: "phone.on",
        path: [],
        value: "on",
      }),
    ];
    const up = await until(
      async () =>
        (
          await rpc(pair.home, "phone.state", pair.home.app, {
            machine: "devbox",
          })
        ).body as { on: boolean; relay: string; line: { kind: string } },
      (shown) => shown.line.kind === "up",
    );
    const started = await rpc(pair.home, "phone.pair", pair.home.app, {
      machine: "devbox",
    });
    const link = new URL((started.body as { link: string }).link);
    const client = await sealedClient(
      real.lines,
      real.crypto,
      `${relay.url}/r/${link.searchParams.get("route")}`,
      link.searchParams.get("seal")!,
    );
    const verdict = await client.pair(
      link.searchParams.get("code")!,
      await real.crypto.mint("sign"),
      "the far phone",
      link.searchParams.get("seal")!,
    );
    const listed = await client.request("POST", "/v1/rpc/tendies.list", {});
    const there = (
      await rpc(pair.home, "phone.devices", pair.home.app, {
        machine: "devbox",
      })
    ).body as { name: string }[];
    const here = (
      await rpc(pair.home, "phone.state", pair.home.app, { machine: "local" })
    ).body as { line: { kind: string }; devices: unknown[] };
    client.close();
    await pair.stop();
    await relay.stop();
    expect([
      written.map((one) => kindOfBody(one.body)),
      up.on,
      up.relay,
      verdict.kind,
      listed.status,
      there.map((one) => one.name),
      here.line.kind,
      here.devices,
    ]).toEqual([
      ["done", "done"],
      true,
      relay.url,
      "admitted",
      200,
      ["the far phone"],
      "off",
      [],
    ]);
    expect(pair.reports).toEqual([]);
  });

  test("the phone paired with devbox, which holds Home, reconnects through the relay with the dialing daemon stopped and devbox started again without it, sees Home and talks to it", async () => {
    const pair = await devboxPair();
    const root = await homeOf(pair.home);
    const real = realWorld();
    const relay = startRelay({
      hostname: "127.0.0.1",
      port: 0,
      clock: real.clock,
      random: real.random,
      crypto: real.crypto,
      publicUrl: null,
      report: () => {},
    });
    await rpc(pair.home, "settings.writeOn", pair.home.app, {
      machine: "devbox",
      id: "phone.relay",
      path: [],
      value: relay.url,
    });
    await rpc(pair.home, "settings.writeOn", pair.home.app, {
      machine: "devbox",
      id: "phone.on",
      path: [],
      value: "on",
    });
    await until(
      async () =>
        (
          await rpc(pair.home, "phone.state", pair.home.app, {
            machine: "devbox",
          })
        ).body as { line: { kind: string } },
      (shown) => shown.line.kind === "up",
    );
    const link = new URL(
      (
        (
          await rpc(pair.home, "phone.pair", pair.home.app, {
            machine: "devbox",
          })
        ).body as { link: string }
      ).link,
    );
    const route = `${relay.url}/r/${link.searchParams.get("route")}`;
    const seal = link.searchParams.get("seal")!;
    const device = await real.crypto.mint("sign");
    const first = await sealedClient(real.lines, real.crypto, route, seal);
    const paired = await first.pair(
      link.searchParams.get("code")!,
      device,
      "the far phone",
      seal,
    );
    first.close();
    await pair.home.stop();
    const far = await pair.restartFar();
    await until(
      async () =>
        (await rpc(far, "phone.state", far.app, { machine: "devbox" }))
          .body as { line: { kind: string } },
      (shown) => shown.line.kind === "up",
    );
    const phone = await sealedClient(real.lines, real.crypto, route, seal);
    const proved = await phone.prove(device, seal);
    const listed = JSON.parse(
      new TextDecoder().decode(
        (await phone.request("POST", "/v1/rpc/tendies.list", {})).body,
      ),
    ) as readonly TendyLine[];
    const share = {
      id: "one-mobile-share",
      text: "The CSV importer dropped a row.",
    };
    const received = await phone.request(
      "POST",
      "/v1/rpc/shares.receive",
      share,
    );
    expect(received.status).toBe(200);
    const shared = await until(
      async () =>
        far.program.deliveries().filter((one) => one.text.includes(share.text)),
      (texts) => texts.length === 1,
    );
    expect(shared[0]!.text).toContain(
      "The person shared this from their phone.",
    );
    await phone.request("POST", "/v1/rpc/shares.receive", share);
    const answerOf = (reply: { readonly body: Uint8Array }) =>
      JSON.parse(new TextDecoder().decode(reply.body)) as {
        kind: string;
        file: { id: string };
      };
    const upload = async (name: string, bytes: string) => {
      const upload = crypto.randomUUID();
      await phone.request("POST", "/v1/rpc/shares.begin", {
        upload,
        name,
        mimeType: "image/jpeg",
        sizeBytes: bytes.length,
      });
      await phone.request("POST", "/v1/rpc/shares.append", {
        upload,
        offset: 0,
        data: Buffer.from(bytes).toString("base64"),
      });
      return answerOf(
        await phone.request("POST", "/v1/rpc/shares.complete", {
          upload,
        }),
      ).file.id;
    };
    const media = { id: "one-mobile-photo", text: "The receipt from Tuesday." };
    const sent = answerOf(
      await phone.request("POST", "/v1/rpc/shares.media", {
        ...media,
        files: [await upload("receipt.jpg", "jpeg bytes")],
      }),
    );
    const photo = await until(
      async () =>
        far.program.deliveries().filter((one) => one.text.includes(media.text)),
      (found) => found.length === 1,
    );
    const again = answerOf(
      await phone.request("POST", "/v1/rpc/shares.media", {
        ...media,
        files: [await upload("receipt.jpg", "jpeg bytes")],
      }),
    );
    const changed = answerOf(
      await phone.request("POST", "/v1/rpc/shares.media", {
        ...media,
        files: [await upload("receipt.jpg", "other bytes")],
      }),
    );
    const outside = await phone.request("POST", "/v1/rpc/files.begin", {
      tendy: root,
      upload: "one-upload",
      name: "a.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 1,
    });
    expect([sent.kind, again.kind, changed.kind, outside.status]).toEqual([
      "done",
      "done",
      "refused",
      403,
    ]);
    expect([
      photo[0]!.text.startsWith("The person shared this from their phone."),
      photo[0]!.attachments.map((one) => [one.name, one.sizeBytes]),
    ]).toEqual([true, [["receipt.jpg", 10]]]);
    const captions = (await rowsOf(far, root)).flatMap((row) =>
      row.kind === "person" && row.id === media.id ? [row.words] : [],
    );
    expect(captions).toEqual([]);
    const receivedShares = (await rowsOf(far, root)).filter(
      (row) => row.kind === "mail" && row.words.includes(media.text),
    );
    expect(receivedShares).toMatchObject([
      {
        from: { kind: "tend" },
        about: {
          kind: "shared",
          files: [{ name: "receipt.jpg", sizeBytes: 10 }],
        },
      },
    ]);
    const words = "hello Home, from the phone alone";
    const said = await phone.request("POST", "/v1/rpc/tendies.say", {
      tendy: root,
      words,
      id: sayOf(words),
      goes: "now",
      files: [],
      pointed: [],
    });
    const heard = await until(
      async () =>
        far.program
          .deliveries()
          .map((one) => one.text)
          .join("\n"),
      (texts) => texts.includes(words),
    );
    expect(
      far.program.deliveries().filter((one) => one.text.includes(share.text)),
    ).toHaveLength(1);
    expect(
      far.program.deliveries().filter((one) => one.text.includes(media.text)),
    ).toHaveLength(1);
    phone.close();
    await pair.stopFar();
    await relay.stop();
    expect([
      paired.kind,
      proved.kind,
      listed.find((one) => one.parent === null)?.id,
      said.status,
      heard.includes(words),
    ]).toEqual(["admitted", "admitted", root, 200, true]);
  });

  test("with Home on devbox, Home's settings written from the dialing daemon's socket are kept on devbox and read up the chain by a garden on the dialing machine; a secret is never written across and given on one machine is not given on the other", async () => {
    const pair = await devboxPair();
    const root = await homeOf(pair.home);
    const near = await startOn(pair.home, root, "local", "yolo");
    const written = await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: root,
      id: "automations",
      path: [],
      value: "on",
    });
    const read = await leapedUntil(
      pair.clock,
      async () =>
        listedOf(
          (
            await rpc(pair.home, "tendies.settings", pair.home.app, {
              tendy: near,
            })
          ).body,
        ).find(([id]) => id === "automations"),
      (seen) => seen?.[1] === "on",
    );
    const across = await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: root,
      id: "vault.key",
      path: [],
      value: "s3cret-across",
    });
    const given = await rpc(pair.home, "settings.secret", pair.home.app, {
      id: "vault.key",
      value: "s3cret-at-local",
    });
    const vault = async (daemon: Daemon) =>
      (await rpcAnswer(daemon, "settings.list", daemon.app, {})).find(
        (one) => one.setting.id === "vault.key",
      )?.from;
    const shown = [await vault(pair.home), await vault(pair.far())];
    const kept = [await partsOf(pair.home), await partsOf(pair.far())].map(
      (parts) => parts.includes(partKey(["settings", "home"])),
    );
    const stateFiles = await readdir(join(pair.far().under, "state"), {
      recursive: true,
      withFileTypes: true,
    });
    const farState = (
      await Promise.all(
        stateFiles
          .filter((one) => one.isFile())
          .map((one) => readFile(join(one.parentPath, one.name), "utf8")),
      )
    ).join("\n");
    await pair.stop();
    expect([kindOfBody(written.body), read, kept]).toEqual([
      "done",
      ["automations", "on", false],
      [false, true],
    ]);
    expect([
      kindOfBody(across.body),
      whyOfBody(across.body),
      kindOfBody(given.body),
    ]).toEqual([
      "refused invalid",
      "vault.key is a secret: keep it through keepSecret, never as a setting's value",
      "done",
    ]);
    expect(shown).toEqual([{ kind: "chosen", at: root }, { kind: "default" }]);
    expect(farState).not.toContain("s3cret");
  });

  test("with Home on devbox, a Builder starts under it on each machine from the dialing socket, each takes one turn, and the dialing daemon stopped and started again shows the tree whole", async () => {
    const pair = await devboxPair();
    const root = await homeOf(pair.home);
    const near = await startOn(pair.home, root, "local", "yolo");
    const far = await startOn(pair.home, root, "devbox", "yolo");
    pair.home.program.play([{ kind: "say", text: "heard you here" }]);
    pair.far().program.play([{ kind: "say", text: "heard you on devbox" }]);
    const said = [
      await rpc(pair.home, "tendies.say", pair.home.app, {
        tendy: near,
        words: "hello here",
        id: sayOf("hello here"),
        goes: "now",
        files: [],
        pointed: [],
      }),
      await rpc(pair.home, "tendies.say", pair.home.app, {
        tendy: far,
        words: "hello devbox",
        id: sayOf("hello devbox"),
        goes: "now",
        files: [],
        pointed: [],
      }),
    ];
    const answered = async (tendy: TendyId) =>
      (
        await until(
          () => rowsOf(pair.home, tendy),
          (seen) => seen.some((row) => row.kind === "agent"),
        )
      ).filter((row) => row.kind === "agent").length;
    const turns = [await answered(near), await answered(far)];
    const home = await pair.restartHome();
    const whole = await leapedUntil(
      pair.clock,
      () => linesOf(home),
      (lines) =>
        [root, near, far].every((id) => lines.some((one) => one.id === id)),
    );
    const { data } = await firstData(home);
    await pair.stop();
    expect([said.map((one) => kindOfBody(one.body)), turns]).toEqual([
      ["done", "done"],
      [1, 1],
    ]);
    expect(
      whole.map((one) => [one.id, one.parent, one.machine]).sort(),
    ).toEqual(
      [
        [root, null, "devbox"],
        [near, root, "local"],
        [far, root, "devbox"],
      ].sort(),
    );
    expect(data.tendies.map((one) => one.id).sort()).toEqual(
      [root, near, far].sort(),
    );
  });

  test("two daemons that each keep a root each report the other's and drop it, and each shows its own root alone", async () => {
    const pair = await linkedPairOn(
      await rootCode(),
      BUILT,
      FAKE_REPO,
      "yolo",
      "both",
    );
    const reported = await leapedUntil(
      pair.clock,
      async () =>
        pair.reports.filter((one) =>
          one.includes("which stands under nothing"),
        ),
      (seen) => seen.length >= 2,
    );
    const roots = [
      (await linesOf(pair.home))
        .filter((one) => one.parent === null)
        .map((one) => one.machine),
      (await linesOf(pair.far()))
        .filter((one) => one.parent === null)
        .map((one) => one.machine),
    ];
    await pair.stop();
    expect(roots).toEqual([["local"], ["devbox"]]);
    expect(reported.map((one) => one.split(" listed ")[0]).sort()).toEqual([
      "devbox",
      "local",
    ]);
  });

  test("Home, with a garden on each machine, moves to devbox by the person's press and back: the same id with its settings whole, its board, its ask and its conversation's text arrive and leave the first machine, the gardens stay where they run under Home, each daemon lists one Home, and a word said to Home reaches it on devbox with the history", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    const rootToken = await rootSpoken(pair, root);
    const near = await startOn(pair.home, root, "local", "yolo");
    const far = await startOn(pair.home, root, "devbox", "yolo");
    await rpc(pair.home, "boards.propose", pair.home.app, {
      board: { kind: "home" },
      edit: { kind: "remove", region: "asks" },
    });
    const ask = await raised(pair.home, rootToken);
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: root,
      id: "automations",
      path: [],
      value: "on",
    });
    await homeIdle(pair.home, root);
    const writing = partKey(["written-messages", root]);
    const before = {
      parts: homePartsOf(await partsOf(pair.home), root, ask),
      settings: await homeSettingsOf(pair.home),
      board: boardOn((await firstData(pair.home)).data, root),
      words: personWords(await rowsOf(pair.home, root)),
    };
    const answer = await movedTo(pair.home, "devbox");
    const roots = await leapedUntil(
      pair.clock,
      async () => [await rootsOn(pair.home), await rootsOn(pair.far())],
      (seen) =>
        seen.every((one) => one.length === 1 && one[0]![1] === "devbox"),
    );
    const onDevbox = await dataUntil(pair.far(), (data) =>
      data.asks.some((one) => one.id === ask),
    );
    const there = {
      parts: homePartsOf(await partsOf(pair.far()), root, ask),
      settings: await homeSettingsOf(pair.far()),
      board: boardOn(onDevbox, root),
      words: personWords(await rowsOf(pair.far(), root)),
    };
    const left = {
      parts: homePartsOf(await partsOf(pair.home), root, ask),
      conversation: existsSync(join(pair.home.under, "conversations", root)),
    };
    const nearReads = await leapedUntil(
      pair.clock,
      async () =>
        listedOf(
          (
            await rpc(pair.home, "tendies.settings", pair.home.app, {
              tendy: near,
            })
          ).body,
        ).find(([id]) => id === "automations"),
      (seen) => seen?.[1] === "on",
    );
    const tree = (await linesOf(pair.home))
      .filter((one) => one.id !== root)
      .map((one) => [one.id, one.parent, one.machine])
      .sort();
    const launched = pair.far().program.launches().length;
    const said = await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: root,
      words: "hello Home, now on devbox",
      id: sayOf("hello Home, now on devbox"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      async () =>
        pair
          .far()
          .program.deliveries()
          .map((one) => one.text)
          .join("\n"),
      (texts) => texts.includes("hello Home, now on devbox"),
    );
    const heard = pair
      .far()
      .program.deliveries()
      .map((one) => one.text)
      .join("\n");
    await homeIdle(pair.far(), root);
    const back = await movedTo(pair.home, "local");
    const rootsBack = await leapedUntil(
      pair.clock,
      async () => [await rootsOn(pair.home), await rootsOn(pair.far())],
      (seen) => seen.every((one) => one.length === 1 && one[0]![1] === "local"),
    );
    const home = {
      parts: homePartsOf(await partsOf(pair.home), root, ask),
      settings: await homeSettingsOf(pair.home),
      farParts: homePartsOf(await partsOf(pair.far()), root, ask),
      words: personWords(await rowsOf(pair.home, root)),
    };
    // Each machine keeps the IDs entered there, even when Home moves.
    const writingHere = (await stateValuesOf(pair.home)).get(writing);
    const writingThere = (await stateValuesOf(pair.far())).get(writing);
    await pair.stop();
    expect([answer.kind, roots]).toEqual([
      "done",
      [[[root, "devbox"]], [[root, "devbox"]]],
    ]);
    expect(writingHere).toEqual([sayOf("hello Home, now on devbox")]);
    expect(writingThere).toEqual([sayOf("hello Home, from devbox")]);
    const parts = [...before.parts, writing].sort();
    expect(there).toEqual({ ...before, parts });
    expect(left).toEqual({ parts: [], conversation: false });
    expect([nearReads, tree]).toEqual([
      ["automations", "on", false],
      [
        [near, root, "local"],
        [far, root, "devbox"],
      ].sort(),
    ]);
    expect([
      kindOfBody(said.body),
      pair.far().program.launches().length > launched,
      heard.includes("hello Home, from devbox"),
      heard.includes("This conversation moved here from another machine"),
    ]).toEqual(["done", true, true, true]);
    expect([back.kind, rootsBack]).toEqual([
      "done",
      [[[root, "local"]], [[root, "local"]]],
    ]);
    expect(home).toEqual({
      parts,
      settings: before.settings,
      farParts: [writing],
      words: [...before.words, "hello Home, now on devbox"],
    });
    expect(pair.reports).toEqual([]);
  });

  test("once Home has moved to devbox, the first machine's data says where it went, and opened again with devbox cut off it still says so", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await homeIdle(pair.home, root);
    const answer = await movedTo(pair.home, "devbox");
    await leapedUntil(
      pair.clock,
      async () => [await rootsOn(pair.home), await rootsOn(pair.far())],
      (seen) =>
        seen.every((one) => one.length === 1 && one[0]![1] === "devbox"),
    );
    const away = (await firstData(pair.home)).data.homesAway;
    await pair.cut();
    const home = await pair.restartHome();
    const { data } = await firstData(home);
    await home.stop();
    await pair.stopFar();
    await pair.clock.rest();
    const reopened = await openWriter(
      realWorld(),
      `${pair.far().under}/state`,
      "next devbox session",
    );
    if (reopened.kind === "opened") await reopened.writer.close();
    expect(reopened.kind).toBe("opened");
    const gone = [{ home: root, to: { kind: "machine", machine: "devbox" } }];
    expect([answer.kind, away, data.homesAway]).toEqual([
      "done",
      gone,
      gone,
    ] as never);
  });

  test("once Home is started on devbox from the first machine, the first machine's data says where it runs, and opened again with devbox cut off it says Home is unreached there, with no copy to move", async () => {
    const pair = await devboxPair();
    const root = await homeOf(pair.home);
    const placed = (await firstData(pair.home)).data;
    await pair.cut();
    const home = await pair.restartHome();
    const { data } = await firstData(home);
    await home.stop();
    await pair.stopFar();
    const there = [{ home: root, to: { kind: "machine", machine: "devbox" } }];
    expect([
      placed.homesAway,
      data.homesAway,
      placed.machines[0],
      data.machines[0],
    ]).toEqual([
      there,
      there,
      {
        kind: "here",
        machine: "local",
        newHome: { kind: "runs", machine: "devbox" },
        unreached: null,
      },
      {
        kind: "here",
        machine: "local",
        newHome: { kind: "runs", machine: "devbox" },
        unreached: { on: "devbox", gardens: [], movable: false },
      },
    ] as never);
  });

  test("Home's machine keeps a copy of Home and its board on devbox, sends a change within one cycle, and sends nothing while Home is quiet", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await homeIdle(pair.home, root);
    await cycled(pair);
    const first = await until(
      () => keptCopyOn(pair.far()),
      (copy) => copy !== null,
    );
    const sentFirst = sentOf(pair, FAR_HOME_COPY);
    await cycled(pair);
    await cycled(pair);
    const quiet = sentOf(pair, FAR_HOME_COPY) - sentFirst;
    await rpc(pair.home, "boards.propose", pair.home.app, {
      board: { kind: "home" },
      edit: { kind: "remove", region: "asks" },
    });
    await cycled(pair);
    const changed = await until(
      () => keptCopyOn(pair.far()),
      (copy) => copy?.revision !== first?.revision,
    );
    const board = (copy: Copy | null): Json | null =>
      copy?.home.parts.find((part) => part.key === `boards/${root}`)?.value ??
      null;
    const record = first?.home.record ?? null;
    await pair.stop();
    expect([first?.home.from, isRecord(record) ? record.id : null]).toEqual([
      "local",
      root,
    ]);
    expect([
      quiet,
      sentOf(pair, FAR_HOME_COPY) - sentFirst,
      board(changed) !== null,
      JSON.stringify(board(changed)) !== JSON.stringify(board(first)),
    ]).toEqual([0, 1, true, true]);
  });

  test("with the first machine cut off, Move Home here on devbox claims Home from its copy; once the link is back the first machine holds none, what Home said there since is set aside, and an ask on devbox's Home names the folder", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await homeIdle(pair.home, root);
    await cycled(pair);
    await until(
      () => keptCopyOn(pair.far()),
      (copy) => copy !== null,
    );
    await pair.cut();
    pair.home.program.play([{ kind: "say", text: "heard while cut off" }]);
    await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: root,
      words: "said while cut off",
      id: sayOf("said while cut off"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(pair.home, root),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    await homeIdle(pair.home, root);
    await rpc(pair.home, "settings.write", pair.home.app, {
      tendy: root,
      id: "automations",
      path: [],
      value: "on",
    });
    const byTendy = await rpc(
      pair.home,
      "tendies.claimHome",
      tendyToken(pair.home, pair.home.program.launches().length - 1),
      {},
    );
    const claimed = kindOfBody(
      (await rpc(pair.far(), "tendies.claimHome", pair.far().app, {})).body,
    );
    const onDevbox = await rootsOn(pair.far());
    pair.mend();
    const roots = await pair.clock.until(
      LEAP_BUDGET * LEAP_MS,
      () => rootsOn(pair.home),
      (seen) => seen.length === 1 && seen[0]![1] === "devbox",
    );
    const folder = asideFolderOf({ epoch: 0, by: "", generation: 0 });
    const aside = await pair.clock.until(
      LEAP_BUDGET * LEAP_MS,
      () => textUnder(join(pair.home.under, "state", folder)),
      (seen) =>
        seen.includes("said while cut off") && seen.includes("automations"),
    );
    const asked = await dataUntil(pair.far(), (data) =>
      data.asks.some((one) => one.from === root),
    );
    await pair.stop();
    expect([byTendy.status, claimed, onDevbox, roots]).toEqual([
      401,
      "done",
      [[root, "devbox"]],
      [[root, "devbox"]],
    ]);
    const context = asked.asks.find((one) => one.from === root)?.context ?? "";
    expect([
      aside.includes("said while cut off") && aside.includes("automations"),
      context.includes(folder),
      context.includes(placeWordsOf("local")),
    ]).toEqual([true, true, false]);
  });

  test("devbox started again while the first machine, which holds Home, is stopped says Home is unreached once a ping's wait passes, and not before", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await homeIdle(pair.home, root);
    await pair.home.stop();
    const far = await pair.restartFar();
    const knownOn = async (): Promise<string> =>
      homeKnownOf((await firstData(far)).data).kind;
    const started = await knownOn();
    pair.clock.leap(PING_WAIT_MS - 1_000);
    const almost = await knownOn();
    pair.clock.leap(1_000);
    const passed = await until(knownOn, (kind) => kind === "unreached");
    await pair.stopFar();
    expect([started, almost, passed]).toEqual(["home", "home", "unreached"]);
  });

  test("with the first machine cut off, devbox shows Home unreached: the garden on devbox is here and takes words, the garden on the first machine is faint, and Move Home here is offered", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    const near = await startOn(pair.home, root, "local", "yolo");
    const there = await startOn(pair.home, root, "devbox", "yolo");
    await homeIdle(pair.home, root);
    await cycled(pair);
    await until(
      () => keptCopyOn(pair.far()),
      (copy) => copy !== null,
    );
    const reached = homeKnownOf(
      await dataUntil(pair.far(), (data) =>
        data.tendies.some((one) => one.id === near),
      ),
    ).kind;
    await pair.cut();
    const known = homeKnownOf(
      await leapedUntil(
        pair.clock,
        async () => (await firstData(pair.far())).data,
        (data) => homeKnownOf(data).kind === "unreached",
      ),
    );
    const words = "hello Moss, with Home out of reach";
    const said = await rpc(pair.far(), "tendies.say", pair.far().app, {
      tendy: there,
      words,
      id: sayOf(words),
      goes: "now",
      files: [],
      pointed: [],
    });
    const heard = await until(
      async () =>
        pair
          .far()
          .program.deliveries()
          .map((one) => one.text)
          .join("\n"),
      (texts) => texts.includes(words),
    );
    await pair.stop();
    const unreached =
      known.kind === "unreached"
        ? {
            on: known.on,
            gardens: known.gardens.map((one) => [one.id, one.stands]),
            movable: known.movable,
          }
        : known.kind;
    expect([
      reached,
      unreached,
      kindOfBody(said.body),
      heard.includes(words),
    ]).toEqual([
      "home",
      {
        on: "local",
        gardens: [
          [there, "here"],
          [near, "faint"],
        ],
        movable: true,
      },
      "done",
      true,
    ]);
  });

  test("with the first machine cut off, devbox does not say what Home's draft is from its older copy of Home", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await homeIdle(pair.home, root);
    const kept = async () => {
      const far = pair.far();
      const read = await rpc(far, "tendies.draft", far.app, { tendy: root });
      return [read.status, read.body];
    };
    const keep = (draft: string) =>
      rpc(pair.far(), "tendies.keepDraft", pair.far().app, {
        tendy: root,
        draft,
      });
    await keep("buy milk");
    await cycled(pair);
    await until(
      () => keptCopyOn(pair.far()),
      (copy) =>
        copy?.home.files.some((file) =>
          Buffer.from(file.bytes, "base64").toString().includes("buy milk"),
        ) ?? false,
    );
    await keep("");
    const linked = await kept();
    await pair.cut();
    await leapedUntil(
      pair.clock,
      async () => (await firstData(pair.far())).data,
      (data) => homeKnownOf(data).kind === "unreached",
    );
    const cut = await leaping(pair.clock, kept());
    await pair.stop();
    expect([linked, cut]).toEqual([
      [200, ""],
      [503, { error: { kind: "machine", why: expect.any(String) } }],
    ]);
  });

  test("with the first machine cut off, devbox reads Home's conversation from its copy of Home, and words said to Home there wait for the link", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    pair.home.program.play([{ kind: "say", text: "the beans are planted" }]);
    await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: root,
      words: "plant the beans",
      id: sayOf("plant the beans"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(pair.home, root),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    await homeIdle(pair.home, root);
    await cycled(pair);
    const holds = (copy: Copy | null): boolean =>
      copy?.home.files.some((file) =>
        Buffer.from(file.bytes, "base64")
          .toString()
          .includes("the beans are planted"),
      ) ?? false;
    await until(() => keptCopyOn(pair.far()), holds);
    await pair.cut();
    await leapedUntil(
      pair.clock,
      async () => (await firstData(pair.far())).data,
      (data) => homeKnownOf(data).kind === "unreached",
    );
    const read = (await rowsOf(pair.far(), root)).flatMap((row) =>
      row.kind === "person" || row.kind === "agent" ? [row.kind] : [],
    );
    const words = "water them at dusk";
    const later = await rpc(pair.far(), "tendies.say", pair.far().app, {
      tendy: root,
      words,
      id: sayOf(words),
      goes: "now",
      files: [],
      pointed: [],
    });
    await pair.stop();
    expect([
      read,
      later.status,
      JSON.stringify(later.body).includes("waits"),
    ]).toEqual([["person", "agent"], 202, true]);
  });

  test("a machine on an older Tend that serves no copy of Home is sent one once, not on every cycle, until its link connects again", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await homeIdle(pair.home, root);
    const kept = await until(
      () => keptCopyOn(pair.far()),
      (copy) => copy !== null,
    );
    pair.older(true);
    const before = sentOf(pair, FAR_HOME_COPY);
    await rpc(pair.home, "boards.propose", pair.home.app, {
      board: { kind: "home" },
      edit: { kind: "remove", region: "asks" },
    });
    // A heartbeat can finish before the board copy has been sent.
    await cycled(pair);
    await until(
      async () => sentOf(pair, FAR_HOME_COPY),
      (count) => count > before,
    );
    await cycled(pair);
    await cycled(pair);
    const whileOlder = sentOf(pair, FAR_HOME_COPY) - before;
    expect(
      pair.reports.filter((line) =>
        line.includes("backup on devbox is out of date"),
      ),
    ).toHaveLength(1);
    pair.older(false);
    await cutOff(pair);
    pair.mend();
    await leapedUntil(
      pair.clock,
      () => linkKind(pair.home),
      (kind) => kind === "connected",
    );
    const again = await until(
      () => keptCopyOn(pair.far()),
      (copy) => copy !== null && copy.revision !== kept?.revision,
    );
    await pair.stop();
    expect([whileOlder, again !== null]).toEqual([1, true]);
  });

  test("a copy of Home that devbox never answers does not hold up the person's move of Home", async () => {
    const pair = await rootPair();
    const root = await homeOf(pair.home);
    await homeIdle(pair.home, root);
    pair.holdCopiesOut();
    await rpc(pair.home, "boards.propose", pair.home.app, {
      board: { kind: "home" },
      edit: { kind: "remove", region: "asks" },
    });
    await cycled(pair);
    const held = await until(
      async () => pair.copiesOutHeld(),
      (seen) => seen > 0,
    );
    try {
      const answer = await movedTo(pair.home, "devbox");
      expect([held, answer.kind]).toEqual([1, "done"]);
    } finally {
      await pair.stop();
    }
  }, 1_500);
});
