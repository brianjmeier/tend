import {
  appendFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

import { Failed, hashOf, needed, Refused, runCheck } from "./gate";
import { repositoryReader, requireMainOnly } from "./protection";

/**
 * A Candidate is a signed release that waits for a person before anyone else gets
 * it. The desktop waits in `stable` before it is published, and the iPhone build in
 * `candidate-ios` before TestFlight. Neither waits for the other.
 */

export const candidateMode = (track: string): boolean => {
  if (track === "" || track === "direct") return false;
  if (track === "candidate") return true;
  throw new Refused("TEND_RELEASE_TRACK must be candidate, direct or unset");
};

const gate = z.enum(["stable", "candidate-ios"]);
export type Gate = z.infer<typeof gate>;

const id = z.number().int().positive();
const user = z.object({ id });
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

type Reviewers = {
  readonly id: number;
  readonly name: Gate;
  readonly users: readonly number[];
};

/** Who may approve at a gate, once it is open to main alone and names people rather than teams. */
export const reviewersOf = (
  found: unknown,
  policies: unknown,
  name: Gate,
): Reviewers => {
  const config = environment.parse(found);
  if (config.name !== name)
    throw new Refused(`expected the ${name} environment, not ${config.name}`);
  requireMainOnly(config.deployment_branch_policy, branches.parse(policies));
  const users =
    config.protection_rules
      .find((rule) => rule.type === "required_reviewers")
      ?.reviewers?.filter((one) => one.type === "User")
      .map((one) => one.reviewer.id) ?? [];
  if (users.length === 0)
    throw new Refused(`the ${name} environment names no person as a reviewer`);
  return { id: config.id, name, users };
};

const numeric = z.string().regex(/^[1-9][0-9]*$/);
const release = z.object({
  distribution: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  tag: z.string().regex(/^v\d+\.\d+\.\d+$/),
  source: z.string().regex(/^[a-f0-9]{40}$/),
});
const desktop = release.extend({
  draft: numeric,
  digest: z.string().regex(/^[a-f0-9]{64}$/),
});
const phone = release.extend({ ipa: numeric });
export type Desktop = z.infer<typeof desktop>;
export type Phone = z.infer<typeof phone>;

/** The line a reviewer pastes to approve one Candidate and no other. */
export const desktopReceipt = (candidate: Desktop): string => {
  const { distribution, tag, source, draft, digest } = desktop.parse(candidate);
  return `Promote ${distribution} ${tag} ${source} draft ${draft} ${digest}`;
};
export const phoneReceipt = (candidate: Phone): string => {
  const { distribution, tag, source, ipa } = phone.parse(candidate);
  return `Allow TestFlight for ${distribution} ${tag} ${source} IPA artifact ${ipa}`;
};

const approval = z.object({
  state: z.string(),
  user,
  environments: z.array(z.object({ id, name: z.string() })),
  comment: z.string().nullish(),
});

/**
 * GitHub promises no order for these reviews. So one rejection ends the run for
 * good, while a mistyped comment can be corrected by approving again.
 */
export const requireApproval = (
  receipt: string,
  allowed: Reviewers,
  reviews: unknown,
): void => {
  const decisions = z.array(approval).parse(reviews);
  const isApproved = decisions.some(
    (review) =>
      review.comment?.trim() === receipt &&
      allowed.users.includes(review.user.id) &&
      review.environments.some(
        (one) => one.id === allowed.id && one.name === allowed.name,
      ),
  );
  if (decisions.some((review) => review.state !== "approved") || !isApproved)
    throw new Failed(
      `no reviewer approved exactly this Candidate at ${allowed.name} in this run`,
    );
};

/** One digest over every file, as the draft and publish jobs work it out with shasum. */
const digestOf = (folder: string): string => {
  const digest = new Bun.CryptoHasher("sha256");
  for (const file of readdirSync(folder, { withFileTypes: true }).sort(
    (one, other) => (one.name < other.name ? -1 : 1),
  )) {
    if (!file.isFile())
      throw new Failed(`unexpected ${file.name} in the draft`);
    digest.update(`${hashOf(join(folder, file.name))}  ./${file.name}\n`);
  }
  return digest.digest("hex");
};

const drafted = z.object({
  databaseId: z.number(),
  tagName: z.string(),
  isDraft: z.boolean(),
  isPrerelease: z.boolean(),
});
const manifest = z.looseObject({ commit: z.string(), version: z.string() });

/** Download a private draft, and keep it only if it holds exactly the tested files. */
export const fetchCandidate = async (
  candidate: Desktop,
  gh: (args: readonly string[]) => Promise<string>,
  parent: string,
): Promise<string> => {
  const { distribution, tag, source, draft, digest } = desktop.parse(candidate);
  const from = [tag, "--repo", distribution];
  const seen = drafted.parse(
    JSON.parse(
      await gh([
        ...["release", "view", ...from],
        ...["--json", "databaseId,tagName,isDraft,isPrerelease"],
      ]),
    ),
  );
  if (
    String(seen.databaseId) !== draft ||
    seen.tagName !== tag ||
    !seen.isDraft ||
    seen.isPrerelease
  )
    throw new Failed(`${tag} is no longer the private draft ${draft}`);
  const folder = mkdtempSync(join(parent, "tend-candidate-"));
  try {
    await gh(["release", "download", ...from, "--dir", folder]);
    if (digestOf(folder) !== digest)
      throw new Failed("the draft no longer holds the files that were tested");
    const { commit, version } = manifest.parse(
      JSON.parse(readFileSync(join(folder, "latest.json"), "utf8")),
    );
    if (commit !== source || `v${version}` !== tag)
      throw new Failed(`the draft was not built from ${source} as ${tag}`);
    return folder;
  } catch (error) {
    rmSync(folder, { recursive: true, force: true });
    throw error;
  }
};

const gh = async (args: readonly string[]): Promise<string> => {
  const child = Bun.spawn(["gh", ...args], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "inherit",
  });
  const said = await new Response(child.stdout).text();
  if ((await child.exited) !== 0)
    throw new Failed(`gh ${args.slice(0, 2).join(" ")} did not succeed`);
  return said;
};

const releaseHere = () => ({
  distribution: needed("DISTRIBUTION"),
  tag: needed("RELEASE_TAG"),
  source: needed("SOURCE"),
});
const desktopHere = (): Desktop =>
  desktop.parse({
    ...releaseHere(),
    draft: needed("ID"),
    digest: needed("DIGEST"),
  });
const phoneHere = (): Phone =>
  phone.parse({ ...releaseHere(), ipa: needed("IPA_ID") });

const summaryOf = (at: Gate): string => {
  if (at === "candidate-ios")
    return [
      `## iPhone Candidate ${needed("RELEASE_TAG")}`,
      "",
      "Nothing has gone to TestFlight. Check who its groups let in, then open **Review deployments**, choose **candidate-ios** and approve with this comment:",
      "",
      "```text",
      phoneReceipt(phoneHere()),
      "```",
      "",
      "Approve within 7 days, while the signed build is kept. Reject to stop it. The desktop and Android are separate.",
      "",
    ].join("\n");
  const { distribution, tag, source, draft, digest } = desktopHere();
  return [
    `## Candidate ${tag}`,
    "",
    "Nothing is published. In a trusted checkout, signed in to a GitHub account that can push to the downloads repository, run:",
    "",
    "```sh",
    `bun tooling/release/candidate.ts fetch ${distribution} ${tag} ${source} ${draft} ${digest}`,
    "```",
    "",
    "It checks and downloads the private draft, and prints the comment to approve it with. Test those files, then open **Review deployments**, choose **stable** and paste that comment. Reject to stop the release. Its tag is spent either way.",
    "",
  ].join("\n");
};

const reviewersAt = async (name: Gate): Promise<Reviewers> => {
  const get = repositoryReader(needed("GITHUB_REPOSITORY"));
  const path = `environments/${name}`;
  return reviewersOf(
    await get(path),
    await get(`${path}/deployment-branch-policies`),
    name,
  );
};

const USAGE =
  "usage: bun tooling/release/candidate.ts fetch <repository> <tag> <commit> <draft> <digest>, or plan, summary or approve <gate>";

const main = async ([verb, ...rest]: readonly string[]): Promise<void> => {
  if (verb === "fetch" && rest.length === 5) {
    const [distribution, tag, source, draft, digest] = rest;
    const candidate = desktop.parse({
      distribution,
      tag,
      source,
      draft,
      digest,
    });
    const folder = await fetchCandidate(candidate, gh, tmpdir());
    console.log(`The tested files are in ${folder}`);
    console.log("Once they pass QA, approve stable with this comment:");
    console.log(desktopReceipt(candidate));
    return;
  }
  const at = gate.safeParse(rest[0]);
  if (!at.success || rest.length !== 1) throw new Refused(USAGE);
  if (
    process.env["GITHUB_REF"] !== "refs/heads/main" ||
    process.env["GITHUB_EVENT_NAME"] !== "workflow_run"
  )
    throw new Refused("a Candidate comes only from a tag's delivery on main");
  if (verb === "plan") {
    const isCandidate = candidateMode(process.env["TEND_RELEASE_TRACK"] ?? "");
    if (isCandidate) await reviewersAt(at.data);
    appendFileSync(needed("GITHUB_OUTPUT"), `candidate=${isCandidate}\n`);
    return;
  }
  if (verb === "summary") {
    appendFileSync(needed("GITHUB_STEP_SUMMARY"), summaryOf(at.data));
    return;
  }
  if (verb !== "approve") throw new Refused(USAGE);
  const receipt =
    at.data === "stable"
      ? desktopReceipt(desktopHere())
      : phoneReceipt(phoneHere());
  const run = numeric.parse(needed("GITHUB_RUN_ID"));
  requireApproval(
    receipt,
    await reviewersAt(at.data),
    await repositoryReader(needed("GITHUB_REPOSITORY"))(
      `actions/runs/${run}/approvals`,
    ),
  );
};

if (import.meta.main)
  await runCheck("candidate", () => main(process.argv.slice(2)));
