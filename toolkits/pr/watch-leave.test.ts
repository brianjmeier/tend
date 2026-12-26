import { describe, expect, test } from "bun:test";
import {
  defineRole,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { garden, type Garden } from "tend/testing";

import fixerRole from "../../roles/fixer/index";
import github from "../github/index";
import {
  answer,
  detailIn,
  detailOf,
  head,
  ok,
  pull,
  onGitHub,
  SQUASH_ONLY,
  startOf,
  status,
  submittedOf,
  TEND,
  type Answered,
  type Pull,
} from "../github/fixtures";
import {
  allSent,
  graphqlOk,
  ONE,
  writesSent,
  plantAccepted,
  keeping,
} from "./fixtures";
import pr from "./index";
import { WATCH_LOOK_MS } from "./watch";

const GRAPHQL = "https://api.github.com/graphql";
const REQUESTED =
  "https://api.github.com/repos/o/r/pulls/1/requested_reviewers";
const LEAVE = { ...ONE, why: "the person will finish it by hand" };

type Resolvers = ReturnType<typeof Promise.withResolvers<void>>;

type Gate = { readonly arrived: Resolvers; readonly resume: Resolvers };

const newGate = (): Gate => ({
  arrived: Promise.withResolvers<void>(),
  resume: Promise.withResolvers<void>(),
});

const bodyOf = (body: unknown): string =>
  typeof body === "string"
    ? body
    : body instanceof Uint8Array
      ? new TextDecoder().decode(body)
      : "";

const gatedTool = (
  name: keyof typeof pr.tools,
  gate: Gate,
  when: (url: string, body: string) => boolean,
): typeof pr => {
  const tool = pr.tools[name] as {
    call: (tend: Tend, input: Json) => Promise<Answer>;
  };
  const call = async (tend: Tend, input: Json): Promise<Answer> => {
    const http: typeof tend.world.http = {
      ...tend.world.http,
      send: async (request, signal) => {
        const response = await tend.world.http.send(request, signal);
        if (when(request.url, bodyOf(request.body))) {
          gate.arrived.resolve();
          await gate.resume.promise;
        }
        return response;
      },
    };
    return tool.call({ ...tend, world: { ...tend.world, http } }, input);
  };
  return {
    ...pr,
    tools: { ...keeping.tools, [name]: { ...tool, call } },
  } as typeof pr;
};

const reached = async (
  gate: Gate,
  running: Promise<unknown>,
): Promise<void> => {
  await Promise.race([
    gate.arrived.promise,
    running.then(() => {
      throw new Error("never reached the paused point");
    }),
  ]);
};

const firstGraphql = (): ((url: string) => boolean) => {
  const seen = { n: 0 };
  return (url) => url === GRAPHQL && ++seen.n === 1;
};

describe("a re-request of reviewers that a leave stopped is not kept as asked", () => {
  const PUSHED = "2026-01-05T08:00:00.000Z";
  const role = defineRole({
    id: "fixer",
    tools: [
      ...Object.keys(pr.tools).map((name) => `pr.${name}`),
      "github.pulls",
    ],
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
  const stale = (): Pull => ({
    ...pull(1, 2),
    author: { __typename: "User", login: TEND },
    isDraft: false,
    state: "OPEN",
    commits: {
      nodes: [
        {
          commit: {
            committedDate: PUSHED,
            statusCheckRollup: { state: "SUCCESS" },
          },
        },
      ],
    },
    reviewRequests: { nodes: [] },
    reviews: {
      pageInfo: { hasPreviousPage: false, startCursor: null },
      nodes: ["fern-dev", "moss-dev"].map((login, at) => ({
        id: `R${at}`,
        author: { __typename: "User", login },
        authorAssociation: "MEMBER",
        state: "COMMENTED",
        body: "",
        commit: { oid: head(1, 1) },
      })),
    },
  });
  const ASKED = [{ reviewers: ["fern-dev", "moss-dev"], team_reviewers: [] }];
  const requests = (g: Garden): readonly Json[] =>
    allSent(g)
      .filter((sent) => sent.method === "POST" && sent.url === REQUESTED)
      .map((sent) => sent.body);
  const shows = (g: Garden, times: number): void =>
    Array.from({ length: times }).forEach(() =>
      answer(g.world.http, detailOf(stale(), { login: TEND })),
    );
  const answering = (g: Garden): void =>
    g.world.http.respond("POST", REQUESTED, ok({}));
  const setup = async (gate: Gate) => {
    const g = garden({
      toolkits: [
        github,
        gatedTool("requestReview", gate, (url) => url === GRAPHQL),
      ],
      roles: [role],
    });
    onGitHub(g.world, "t0ken");
    g.choose("automations", "on");
    const fixer = g.wear("fixer");
    await fixer.call("pr.take", ONE);
    return { g, fixer };
  };

  test("control: the same look with no leave asks both reviewers again", async () => {
    const gate = newGate();
    const { g } = await setup(gate);
    shows(g, 2);
    answering(g);
    const looking = g.advance(WATCH_LOOK_MS);
    await reached(gate, looking);
    gate.resume.resolve();
    await looking;
    await g.acted();
    expect(requests(g)).toEqual(ASKED);
  });

  test("a leave during the re-request's read sends nothing, and the next tender's look asks them", async () => {
    const gate = newGate();
    const { g, fixer } = await setup(gate);
    shows(g, 2);
    const looking = g.advance(WATCH_LOOK_MS);
    await reached(gate, looking);
    await fixer.call("pr.leave", LEAVE);
    gate.resume.resolve();
    await looking;
    await g.acted();
    expect(requests(g)).toEqual([]);
    await g.wear("fixer").call("pr.take", ONE);
    shows(g, 3);
    answering(g);
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    expect(requests(g)).toEqual(ASKED);
  });

  for (const leave of [false, true]) {
    test(`${leave ? "a leave" : "control: no leave"} during the one-by-one asks after GitHub refused the joint one: nobody is told Tend could not ask them`, async () => {
      const gate = newGate();
      const seen = { n: 0 };
      const g = garden({
        toolkits: [
          github,
          gatedTool(
            "requestReview",
            gate,
            (url) => url === GRAPHQL && ++seen.n === 2,
          ),
        ],
        roles: [role],
      });
      onGitHub(g.world, "t0ken");
      g.choose("automations", "on");
      const fixer = g.wear("fixer");
      await fixer.call("pr.take", ONE);
      const me = (
        fixer.caller.who.kind === "tendy" ? fixer.caller.who.tendy : g.home
      ) as TendyId;
      shows(g, 6);
      g.world.http.respond("POST", REQUESTED, status(422, [], ""));
      g.world.http.respond("POST", REQUESTED, status(500, [], ""));
      g.world.http.respond("POST", REQUESTED, status(500, [], ""));
      const looking = g.advance(WATCH_LOOK_MS);
      await reached(
        gate,
        looking.then(() => g.acted()),
      );
      if (leave) await fixer.call("pr.leave", LEAVE);
      gate.resume.resolve();
      await looking;
      await g.acted();
      const letters = g
        .record()
        .mails.filter(
          (mail) => mail.to === me && mail.body.includes("could not ask"),
        );
      expect([requests(g).length, letters.length]).toEqual([leave ? 1 : 3, 0]);
    });
  }

  test("control: a leave and a take with no race, and the next tender's look asks them", async () => {
    const gate = newGate();
    gate.resume.resolve();
    const { g, fixer } = await setup(gate);
    await fixer.call("pr.leave", LEAVE);
    await g.wear("fixer").call("pr.take", ONE);
    shows(g, 3);
    answering(g);
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    expect(requests(g)).toEqual(ASKED);
  });
});

describe("the outvoted dismissal and a leave during it", () => {
  const AT = head(1, 1);
  const STALE = head(1, 0);
  const role = defineRole({
    id: "fixer",
    tools: fixerRole.tools.filter((call) => String(call).startsWith("pr.")),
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
  const review = (
    id: string,
    login: string,
    state: string,
    at: string,
  ): Json => ({
    id,
    author: { __typename: "User", login },
    authorAssociation: "MEMBER",
    state,
    submittedAt: submittedOf(id),
    body: "",
    commit: { oid: at },
  });
  const APPROVALS = [
    review("R1", "ana", "APPROVED", AT),
    review("R2", "lee", "APPROVED", AT),
  ];
  const BY_TEND = startOf([
    {
      actor: { __typename: "User", login: TEND },
      previousReviewState: "CHANGES_REQUESTED",
      review: { id: "R0" },
    },
  ]);
  const shown = (dismissed: boolean): Answered =>
    detailIn(
      SQUASH_ONLY,
      {
        ...pull(1, 1),
        id: "PR_kettle_1",
        isMergeQueueEnabled: true,
        reviewThreads: { nodes: [] },
        comments: { nodes: [] },
        reviewDecision: dismissed ? "APPROVED" : "CHANGES_REQUESTED",
        reviews: startOf([
          review(
            "R0",
            "wren",
            dismissed ? "DISMISSED" : "CHANGES_REQUESTED",
            STALE,
          ),
          ...APPROVALS,
        ]),
        timelineItems: dismissed ? BY_TEND : startOf([]),
      },
      { login: TEND },
    );
  const DISMISSED = graphqlOk({
    dismissPullRequestReview: {
      pullRequestReview: { id: "R0", state: "DISMISSED" },
    },
  });
  const FORBIDDEN = ok({
    data: null,
    errors: [
      {
        type: "FORBIDDEN",
        path: ["dismissPullRequestReview"],
        message: "Can not dismiss this review",
      },
    ],
  });
  const ENQUEUED = graphqlOk({
    enqueuePullRequest: { mergeQueueEntry: { position: 1 } },
  });
  const lettersTo = (g: Garden, tendy: TendyId): readonly string[] =>
    g
      .record()
      .mails.filter((mail) => mail.to === tendy)
      .map((mail) => mail.body);
  const setup = async (kit: typeof pr) => {
    const g = garden({ toolkits: [github, kit], roles: [role] });
    onGitHub(g.world, "t0ken");
    g.choose("automations", "on");
    const tend = g.wear("fixer");
    await tend.call("pr.take", ONE);
    await plantAccepted(g, AT, "robin/pr-1");
    return {
      g,
      tend,
      me: (tend.caller.who.kind === "tendy"
        ? tend.caller.who.tendy
        : g.home) as TendyId,
    };
  };

  for (const leave of [false, true]) {
    test(`${leave ? "a leave" : "control: no leave"} during the dismissal's own read ${leave ? "sends nothing" : "dismisses and queues"}`, async () => {
      const gate = newGate();
      const { g, tend } = await setup(
        gatedTool("dismiss", gate, firstGraphql()),
      );
      [
        shown(false),
        shown(false),
        shown(false),
        DISMISSED,
        shown(true),
        shown(true),
        ENQUEUED,
      ].forEach((one) => answer(g.world.http, one));
      const looking = g.advance(WATCH_LOOK_MS);
      await reached(
        gate,
        looking.then(() => g.acted()),
      );
      if (leave) await tend.call("pr.leave", LEAVE);
      gate.resume.resolve();
      await looking;
      await g.acted();
      expect(writesSent(g).length).toBe(leave ? 0 : 2);
    });
  }

  for (const leave of [false, true]) {
    test(`${leave ? "a leave" : "control: no leave"} while GitHub answers no to the dismissal: the old tender is ${leave ? "not " : ""}told`, async () => {
      const gate = newGate();
      const { g, tend, me } = await setup(
        gatedTool(
          "dismiss",
          gate,
          (url, body) => url === GRAPHQL && body.includes("Outvoted:"),
        ),
      );
      [
        shown(false),
        shown(false),
        shown(false),
        FORBIDDEN,
        shown(false),
      ].forEach((one) => answer(g.world.http, one));
      const looking = g.advance(WATCH_LOOK_MS);
      await reached(
        gate,
        looking.then(() => g.acted()),
      );
      if (leave) await tend.call("pr.leave", LEAVE);
      gate.resume.resolve();
      await looking;
      await g.acted();
      expect(
        lettersTo(g, me).filter((one) => one.includes("could not dismiss"))
          .length,
      ).toBe(leave ? 0 : 1);
    });
  }
});
