import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import {
  appendFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { repositoryReader, requireMainOnly } from "./protection";

export const candidateMode = (track: string) => {
  if (track === "" || track === "direct") return false;
  if (track === "candidate") return true;
  throw new Error("TEND_RELEASE_TRACK must be candidate, direct or unset");
};

const id = z.number().int().positive();
const user = z.object({ id });
const gate = z.enum(["stable", "candidate-ios"]);
type Gate = z.infer<typeof gate>;
const environment = z.object({
  id,
  name: gate,
  can_admins_bypass: z.literal(false).optional(),
  deployment_branch_policy: z.object({
    custom_branch_policies: z.boolean(),
    protected_branches: z.boolean(),
  }),
  protection_rules: z.array(
    z.object({
      type: z.string(),
      reviewers: z
        .array(z.object({ type: z.string(), reviewer: user }))
        .optional(),
    }),
  ),
});
const branches = z.object({
  total_count: z.number(),
  branch_policies: z.array(z.object({ type: z.string(), name: z.string() })),
});
export const reviewersOf = (
  env: unknown,
  policies: unknown,
  name: Gate = "stable",
) => {
  const config = environment.parse(env);
  if (config.name !== name)
    throw new Error("Unexpected Candidate review environment");
  requireMainOnly(config.deployment_branch_policy, branches.parse(policies));
  const users =
    config.protection_rules
      .find((rule) => rule.type === "required_reviewers")
      ?.reviewers?.filter((one) => one.type === "User")
      .map((one) => one.reviewer.id) ?? [];
  if (!users.length)
    throw new Error("Configure individual reviewers for " + name);
  return { id: config.id, name, users };
};

const numeric = z.string().regex(/^[1-9][0-9]*$/);
const details = z.object({
  distribution: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  tag: z.string().regex(/^v\d+\.\d+\.\d+$/),
  source: z.string().regex(/^[a-f0-9]{40}$/),
  draft: numeric,
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  ipa: numeric.or(z.literal("")),
});
type Candidate = z.infer<typeof details>;
export function receipt(candidate: Candidate, name: Gate = "stable") {
  const c = details.parse(candidate);
  if (name === "candidate-ios" && !c.ipa)
    throw new Error("TestFlight requires a signed IPA");
  const action =
    name === "candidate-ios" ? "Allow private TestFlight for" : "Promote";
  return `${action} ${c.distribution} ${c.tag} ${c.source} draft ${c.draft} ${c.digest} IPA ${c.ipa || "none"}`;
}

const approval = z.object({
  state: z.string(),
  user,
  environments: z.array(z.object({ id, name: z.string() })),
  comment: z.string().nullish(),
});
export function requireApproval(
  candidate: Candidate,
  allowed: ReturnType<typeof reviewersOf>,
  reviews: unknown,
) {
  const expected = receipt(candidate, allowed.name);
  // The API does not guarantee review order. A rejection is terminal, but
  // a reviewer may correct a typo or approve the same bytes on a rerun.
  const decisions = z.array(approval).parse(reviews);
  if (
    decisions.some((review) => review.state !== "approved") ||
    !decisions.some(
      (review) =>
        review.comment?.trim() === expected &&
        allowed.users.includes(review.user.id) &&
        review.environments.some(
          (env) => env.id === allowed.id && env.name === allowed.name,
        ),
    )
  )
    throw new Error(
      "A reviewer must approve this exact Candidate for " +
        allowed.name +
        " in this run",
    );
}

// Match the byte manifest that the draft and publish jobs check with LC_ALL=C.
async function digestOf(folder: string) {
  const files = readdirSync(folder, { withFileTypes: true });
  const names = files
    .map((file) => {
      if (!file.isFile() || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(file.name))
        throw new Error("Unexpected Candidate entry");
      return file.name;
    })
    .sort();
  const digest = createHash("sha256");
  for (const name of names) {
    const file = createHash("sha256");
    for await (const chunk of Bun.file(join(folder, name)).stream())
      file.update(chunk);
    digest.update(file.digest("hex") + "  ./" + name + "\n");
  }
  return digest.digest("hex");
}

export async function fetchCandidate(
  info: Candidate,
  gh: (args: string[]) => string,
  parent: string,
) {
  const c = details.parse(info);
  const lookup = ["--repo", c.distribution];
  const draft = JSON.parse(
    gh([
      "release",
      "view",
      c.tag,
      ...lookup,
      "--json",
      "databaseId,tagName,isDraft,isPrerelease",
    ]),
  );
  if (
    String(draft.databaseId) !== c.draft ||
    draft.tagName !== c.tag ||
    draft.isDraft !== true ||
    draft.isPrerelease !== false
  )
    throw new Error("The requested Candidate is no longer this private draft");
  const folder = mkdtempSync(join(parent, "tend-candidate-"));
  try {
    gh(["release", "download", c.tag, ...lookup, "--dir", folder]);
    if ((await digestOf(folder)) !== c.digest)
      throw new Error("Candidate files differ from the tested draft");
    const manifest = JSON.parse(
      readFileSync(join(folder, "latest.json"), "utf8"),
    );
    if (manifest.commit !== c.source || "v" + manifest.version !== c.tag)
      throw new Error("Candidate source or version mismatch");
    return { folder, approval: receipt(c) };
  } catch (error) {
    rmSync(folder, { recursive: true, force: true });
    throw error;
  }
}

const required = (key: string) => {
  const value = process.env[key];
  if (!value) throw new Error("Missing " + key);
  return value;
};
const run = async () => {
  const operation = process.argv[2];
  if (operation === "fetch") {
    const [distribution, tag, source, draft, digest, ipa] =
      process.argv.slice(3);
    const c = details.parse({
      distribution,
      tag,
      source,
      draft,
      digest,
      ipa: ipa === "none" ? "" : ipa,
    });
    const result = await fetchCandidate(
      c,
      (args) => execFileSync("gh", args, { encoding: "utf8" }),
      tmpdir(),
    );
    console.log("Verified Candidate files in " + result.folder);
    if (c.ipa) {
      console.log(
        "After reviewing tester access, use this line to approve candidate-ios for private device QA.",
      );
      console.log(receipt(c, "candidate-ios"));
    }
    console.log(
      "After QA, paste this line into the stable deployment review comment.",
    );
    console.log(result.approval);
    return;
  }
  if (
    process.env.GITHUB_REF !== "refs/heads/main" ||
    process.env.GITHUB_EVENT_NAME !== "workflow_run"
  )
    throw new Error("Candidates require trusted delivery from main");
  const reviewers = async (name: Gate) => {
    const get = repositoryReader(required("GITHUB_REPOSITORY"));
    const path = "environments/" + name;
    return reviewersOf(
      await get(path),
      await get(path + "/deployment-branch-policies"),
      name,
    );
  };
  const apple = z.enum(["signed", "unsigned"]).parse(required("APPLE_MODE"));
  if (operation === "plan") {
    const candidate = candidateMode(process.env.TEND_RELEASE_TRACK ?? "");
    if (candidate) {
      await reviewers("stable");
      if (apple === "signed") await reviewers("candidate-ios");
    }
    appendFileSync(required("GITHUB_OUTPUT"), `candidate=${candidate}\n`);
    return;
  }
  const c = details.parse({
    distribution: required("DISTRIBUTION"),
    tag: required("RELEASE_TAG"),
    source: required("SOURCE"),
    draft: required("ID"),
    digest: required("DIGEST"),
    ipa: process.env.IPA_ID ?? "",
  });
  if ((apple === "signed") !== !!c.ipa)
    throw new Error("Incorrect Candidate IPA binding");
  if (operation === "summary") {
    appendFileSync(
      required("GITHUB_STEP_SUMMARY"),
      [
        "## Candidate " + c.tag,
        "",
        "Check the private draft using a trusted checkout of Tend and a GitHub account with push access.",
        "",
        "```sh",
        `bun tooling/release/candidate.ts fetch ${c.distribution} ${c.tag} ${c.source} ${c.draft} ${c.digest} ${c.ipa || "none"}`,
        "```",
        "",
        ...(c.ipa
          ? [
              "Before approving **candidate-ios**, check tester access and disable automatic TestFlight distribution. Use the first verified line for this upload. Test this build on iPhone and iPad before Stable.",
              "",
            ]
          : []),
        "After QA, review the pending **stable** deployment and paste the command’s verified approval text in the comment. Reject to stop delivery. This source tag is already spent.",
        "",
      ].join("\n"),
    );
    return;
  }
  if (operation !== "approve") throw new Error("Unknown Candidate operation");
  const allowed = await reviewers(gate.parse(required("GITHUB_JOB")));
  const get = repositoryReader(required("GITHUB_REPOSITORY"));
  const history = await get(
    "actions/runs/" + numeric.parse(required("GITHUB_RUN_ID")) + "/approvals",
  );
  requireApproval(c, allowed, history);
};

if (import.meta.main) await run();
