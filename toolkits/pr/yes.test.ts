import { describe, expect, test } from "bun:test";

import { defineRole, type Json, type Tend, type TendyId } from "tend";
import { garden } from "tend/testing";

import github from "../github/index";
import {
  answer,
  detailOf,
  GRAPHQL,
  kindOf,
  ok,
  pull,
  signedIn,
  startOf,
  TEND,
  why,
} from "../github/fixtures";
import { allSent, doneOf, ONE, PROOF, REST } from "./fixtures";
import pr from "./index";
import { WATCH_LOOK_MS } from "./watch";
import { NOT_YET, notYetWords, ONLY_THE_PERSON, YES, yesKey } from "./yes";

const REMOTE = "https://github.com/o/r.git";

const LINK = "https://github.com/o/r/pull/1";

const role = defineRole({
  id: "fixer",
  tools: Object.keys(pr.tools).map((name) => `pr.${name}`),
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const READS_A_LOOK = 1;

const LOOK = {
  why: "choice",
  what: "a new look for the shelf",
  look: "the demo at the top of the pull request",
} as const;

type Shows = {
  readonly draft?: boolean;
  readonly approved?: boolean;
  readonly autoMerge?: boolean;
  readonly requested?: readonly string[];
};

const planted = async (needsYou: readonly Json[]) => {
  const g = garden({ toolkits: [github, pr], roles: [role] });
  signedIn(g.world.processes, "t0ken");
  const fixer = g.wear("fixer");
  if (fixer.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  const me: TendyId = fixer.caller.who.tendy;
  g.worktree(me, REMOTE);
  const at = { head: g.commitIn(me) };
  const scripted = { answers: 0 };
  const readsSent = (): number =>
    allSent(g).filter((sent) => sent.url === GRAPHQL).length;
  const shows = (now: Shows = {}, times = 1): void => {
    scripted.answers += times;
    for (let sent = 0; sent < times; sent += 1)
      answer(
        g.world.http,
        detailOf(
          {
            ...pull(1, 1),
            id: "PR1",
            title: "Teach the shelf to sing",
            headRefOid: at.head,
            headRefName: me,
            isDraft: now.draft ?? false,
            ...(now.autoMerge === true
              ? { autoMergeRequest: { mergeMethod: "SQUASH" } }
              : {}),
            reviewRequests: {
              nodes: (now.requested ?? []).map((login) => ({
                requestedReviewer: { __typename: "User", login },
              })),
            },
            reviews: startOf(
              now.approved === false
                ? []
                : [
                    {
                      id: "R9",
                      author: { __typename: "User", login: "ana" },
                      authorAssociation: "MEMBER",
                      state: "APPROVED",
                      body: "",
                      commit: { oid: at.head },
                    },
                  ],
            ),
          },
          { login: TEND },
        ),
      );
  };
  shows();
  doneOf(await fixer.call("pr.take", ONE));
  const proves = async (): Promise<void> => {
    doneOf(
      await fixer.call("pr.agree", {
        proof: [{ kind: "shown", what: PROOF }],
        needsYou: needsYou as Json,
        safe: [],
      }),
    );
    doneOf(
      await fixer.call("pr.proved", {
        what: PROOF,
        head: at.head,
        evidence: "12 pass",
      }),
    );
  };
  await proves();
  const look = async (now: Shows = {}): Promise<void> => {
    shows(now, READS_A_LOOK);
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    // One answer left over would be read as GitHub's word at a later look.
    expect(scripted.answers).toBe(readsSent());
  };
  const answered = new Set<string>();
  const cards = () =>
    g
      .record()
      .asks.filter(
        (one) =>
          one.key === yesKey(ONE) &&
          !answered.has(one.id) &&
          !g.record().closes.some((closed) => closed.ask === one.id),
      );
  const says = async (label: string): Promise<void> => {
    const card = cards()[0]!;
    shows();
    await g.answer(card.id, label);
    answered.add(card.id);
  };
  const merging = async (tend: Tend) => {
    shows();
    return tend.call("pr.merge", {
      ...ONE,
      how: "squash",
      head: at.head,
      adr: false,
      expectedTender: null,
    });
  };
  const pushes = (): void => {
    at.head = g.commitIn(me);
  };
  return { g, fixer, me, at, look, cards, says, merging, pushes, proves };
};

const mutations = (g: Parameters<typeof allSent>[0]): readonly string[] =>
  allSent(g).flatMap((sent) => {
    const query =
      sent.url === GRAPHQL
        ? String((sent.body as { readonly query: Json }).query)
        : "";
    return [
      "convertPullRequestToDraft",
      "markPullRequestReadyForReview",
      "disablePullRequestAutoMerge",
    ].filter((name) => query.includes(name));
  });

describe("a change that needs the person's yes", () => {
  test("stays ready for the people asked to review it while the yes is open: the yes never makes it a draft", async () => {
    const { g, look, cards } = await planted([LOOK]);
    await look({ approved: false, requested: ["kim"] });
    await look({ approved: false, requested: ["kim"] });
    expect([mutations(g), cards().length]).toEqual([[], 1]);
  });

  test("never merges without the yes, whoever but the person asks, and merges after it", async () => {
    const { g, fixer, look, cards, says, merging, at } = await planted([LOOK]);
    const refused = await merging(fixer);
    await look();
    await says(YES);
    g.world.http.respond(
      "PUT",
      `${REST}/pulls/1/merge`,
      ok({ merged: true, sha: at.head }),
    );
    expect([
      why(refused),
      kindOf(await merging(fixer)),
      cards().length,
    ]).toEqual([
      "#1 does not land yet: your yes: a new look for the shelf",
      "done",
      0,
    ]);
  });

  test("its card says what to look at and what proves it, and is raised only once it is no draft", async () => {
    const { look, cards } = await planted([LOOK]);
    await look({ draft: true });
    const early = cards().length;
    await look();
    const [card] = cards();
    expect([
      early,
      card?.wants.kind === "answer" ? card.wants.questions[0]?.question : null,
      card?.context.includes(
        "- a new look for the shelf. Look at the demo at the top of the pull request.",
      ),
      card?.context.includes(`- ${PROOF}: 12 pass`),
    ]).toEqual([0, "May “Teach the shelf to sing” (o/r#1) land?", true, true]);
  });

  test("not yet tells its tender, asks nothing more at that head, and asks again at the next", async () => {
    const { g, me, look, cards, says, pushes, proves } = await planted([LOOK]);
    await look();
    await says(NOT_YET);
    await look();
    const same = cards().length;
    pushes();
    await proves();
    await look();
    expect([
      g
        .record()
        .mails.filter((mail) => mail.to === me)
        .map((mail) => mail.body)
        .includes(notYetWords(LINK, [LOOK.what])),
      same,
      cards().length,
    ]).toEqual([true, 0, 1]);
  });

  test("a Tendy cannot say it for them", async () => {
    const { fixer, at } = await planted([LOOK]);
    const said = await fixer.call("pr.sayYes", {
      ...ONE,
      head: at.head,
      covers: ["choice:a new look for the shelf"],
    });
    expect([kindOf(said), why(said)]).toEqual(["denied", ONLY_THE_PERSON]);
  });

  test("a change whose terms no longer need them closes the card by itself", async () => {
    const { fixer, look, cards } = await planted([LOOK]);
    await look();
    const before = cards().length;
    doneOf(
      await fixer.call("pr.agree", {
        proof: [{ kind: "shown", what: PROOF }],
        needsYou: [],
        safe: [],
      }),
    );
    await look();
    expect([before, cards().length]).toEqual([1, 0]);
  });
});

test("a change that needs nobody's yes asks nothing and merges once it is proved", async () => {
  const { g, fixer, look, cards, merging, at } = await planted([]);
  await look();
  g.world.http.respond(
    "PUT",
    `${REST}/pulls/1/merge`,
    ok({ merged: true, sha: at.head }),
  );
  expect([cards().length, kindOf(await merging(fixer))]).toEqual([0, "done"]);
});
