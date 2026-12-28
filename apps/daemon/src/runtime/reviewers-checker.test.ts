import { expect, test } from "bun:test";

import type { TendyId } from "../../../../packages/tend/src/index";
import reader from "../../../../roles/reader/index";
import reviewer from "../../../../roles/reviewer/index";
import {
  answer,
  detailOf,
  listed,
  ok,
  pull,
  signedIn,
  TEND,
} from "../../../../toolkits/github/fixtures";
import github from "../../../../toolkits/github/index";
import memory from "../../../../toolkits/memory/index";
import pr from "../../../../toolkits/pr/index";
import review from "../../../../toolkits/review/index";
import {
  ASKED,
  FILES,
  KETTLE_FILES,
  KIM,
  leadOn,
  localSettings,
  REPOSITORY,
  REVIEWING,
} from "../../../../toolkits/reviewers/fixtures";
import {
  AUTO_REVIEW,
  CHECKED_MS,
  LOOK_MS,
  WATCH,
} from "../../../../toolkits/reviewers/index";
import { readingDaemon } from "./test-support/bench";

const LONGEST_LINK = `https://github.com/${"o".repeat(39)}/${"r".repeat(100)}/pull/123456`;

test("a review with a finding starts its checker on the daemon, however long the pull request's link", async () => {
  const b = await readingDaemon(
    [...REVIEWING, github, pr, review, memory, localSettings],
    [leadOn("board.garden"), reviewer, reader],
  );
  signedIn(b.processes, "t0ken");
  b.choose(AUTO_REVIEW, "o/r");
  b.choose(WATCH, true);
  const lead = await b.stand("lead", REPOSITORY);
  if (lead.caller.who.kind !== "tendy") throw new Error("worn by a Tendy");
  const garden = lead.caller.who.tendy;
  b.choose("repository", REPOSITORY);
  await b.carry(garden, "lead", "reviewers");
  await b.carry(garden, "reviewer", "review-approval");
  const { commit: head } = await b.offer(REPOSITORY);
  const shown = {
    ...(pull(7, 1) as { readonly [field: string]: never }),
    headRefOid: head,
    author: KIM,
    url: LONGEST_LINK,
    ...ASKED,
  };
  const shows = () => answer(b.http, detailOf(shown, { login: TEND }));
  answer(
    b.http,
    ok({
      data: {
        rateLimit: {
          cost: 1,
          remaining: 4000,
          resetAt: "2026-01-05T10:00:00Z",
        },
        repository: {
          pullRequests: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: [
              {
                ...(listed(7, 1) as { readonly [field: string]: never }),
                headRefOid: head,
              },
            ],
          },
        },
      },
    }),
  );
  shows();
  shows();
  await b.advance(LOOK_MS);
  await b.acted();
  const inRole = async (role: string): Promise<readonly TendyId[]> =>
    (await b.tendOf(b.home))
      .roster()
      .entries.filter((one) => one.role === role)
      .map((one) => one.id);
  const as = await b.tendOf((await inRole("reviewer"))[0]!);
  shows();
  b.http.respond("GET", FILES, ok(KETTLE_FILES));
  const left = await as.call("review.post", {
    head,
    verdict: "changes",
    summary: "The kettle boils dry.",
    findings: [
      { path: "src/kettle.ts", line: 1, body: "hot is never cooled." },
    ],
  });
  await b.advance(CHECKED_MS);
  await b.acted();
  expect([left.kind, (await inRole("reader")).length]).toEqual(["done", 1]);
});
