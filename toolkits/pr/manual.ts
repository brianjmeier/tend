import {
  doneAll,
  refused,
  stampOf,
  titled,
  type Answer,
  type Json,
  type Outcome,
  type Tend,
} from "tend";
import { thePerson } from "./acting";
import {
  branchKey,
  decodeAgreement,
  MANUAL,
  type Agreement,
  type Manual,
} from "./agreement";
import { draftKey, draftMark, manualKey } from "./drafts";
import { readRecord } from "./record";
import { SETTLED, type PrRef } from "./reads";
import { linkOf, tenderOf } from "./tender";

const UNASSIGNED: Manual = {
  ...MANUAL,
  kind: "unassigned",
  line: "Manual: no Reviewer assigned. Use Build and land in the change's garden, or mark it ready and merge it yourself.",
};

export const manualOf = (
  agreement: Agreement,
  takeover: Json | null,
  byHand: boolean,
): Manual | null => {
  if (
    agreement.terms === null ||
    agreement.pressed !== null ||
    takeover !== null ||
    byHand
  )
    return MANUAL;
  return agreement.review === null ? UNASSIGNED : null;
};

export const manualNow = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
  agreement: Agreement,
): Promise<Manual | null> =>
  manualOf(
    agreement,
    await tend.store.get(manualKey(ref)),
    draftMark(await tend.store.get(draftKey(ref)))?.by === "person",
  );

type Repository = Pick<PrRef, "owner" | "repo">;
type Listed = {
  readonly number: number;
  readonly title: string;
  readonly headRef: string;
};

export const requestAgreement = async (
  tend: Tend,
  input: Repository & { readonly numbers: readonly number[] },
): Promise<Answer> => {
  if (!thePerson(tend))
    return refused(
      "denied",
      "Only the person requests agreements for manual changes.",
    );
  const asked: number[] = [];
  const unassigned: number[] = [];
  for (const number of new Set(input.numbers)) {
    const ref = { owner: input.owner, repo: input.repo, number };
    const read = await readRecord(tend, ref);
    if (read.kind === "refused") return refused(read.refusing, read.why);
    const holder = tenderOf(tend, read.record.tending);
    if (holder === null) {
      unassigned.push(number);
      continue;
    }
    const sent = await tend.mail(
      holder,
      `The person asked for verification of ${linkOf(ref)}. If no proof is agreed, name it with pr.agree, then record what you show at the head with pr.proved.`,
    );
    if (sent.kind === "refused") return sent;
    asked.push(number);
  }
  return doneAll({ asked, unassigned });
};

export const manualCard = async (
  tend: Tend,
  repo: Repository,
  pulls: readonly Listed[],
  more: number,
): Promise<Outcome> => {
  const key = `manual-list:${repo.owner}/${repo.repo}`.toLowerCase();
  if ((await tend.store.get(key)) !== null) return SETTLED;
  const manual: Listed[] = [];
  for (const pull of pulls) {
    const id = branchKey(repo.owner, repo.repo, pull.headRef);
    const read = decodeAgreement(id, await tend.store.get(id));
    if (read.kind === "kept" && read.agreement.terms === null)
      manual.push(pull);
  }
  if (manual.length > 0) {
    const answer = await tend.gardenTrouble({
      key,
      holdsUp: `Manual pull requests in ${repo.owner}/${repo.repo}`,
      context: [
        "No verification was agreed for these changes. Only you can mark them ready and merge them in Tend. GitHub bots keep working independently.",
        ...manual.map(
          (one) =>
            `- ${titled(one.title, linkOf({ ...repo, number: one.number }))}`,
        ),
        ...(more > 0
          ? [`GitHub has ${more} more open pull requests not shown here.`]
          : []),
      ].join("\n"),
      questions: [
        {
          question:
            "Ask the Tendies working on these changes to agree how to verify them?",
          options: [
            {
              label: "Keep manual",
              consequence: "No request is sent.",
              call: null,
              lean: true,
              whole: null,
            },
            {
              label: "Ask for proof",
              consequence:
                "Each change with a Tendy gets a request. Build and land must assign a Reviewer in the change’s garden. Otherwise the change stays manual, as it does if you took over.",
              call: {
                tool: "pr.requestAgreement",
                input: { ...repo, numbers: manual.map((one) => one.number) },
              },
              lean: false,
              whole: null,
            },
          ],
          several: false,
        },
      ],
      wait: { kind: "nothing" },
      answerBy: stampOf(tend.world.clock.now() + 24 * 60 * 60_000),
    });
    if (answer.kind === "refused")
      return { kind: "failed", refusal: answer.refusal };
  }
  await tend.store.put(key, true);
  return SETTLED;
};
