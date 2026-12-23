type SigningRequest = { kind: "candidate" } | { kind: "manual" };

/** A candidate signs without a reviewer because its run already builds what landed on main. */
export const signingRequest = (
  purpose: string,
  asked: string,
  event: string,
): SigningRequest => {
  if (
    asked === "candidate" &&
    (event === "push" || event === "workflow_dispatch")
  )
    return { kind: "candidate" };
  if (
    asked === "manual" &&
    event === "workflow_dispatch" &&
    purpose === "phones"
  )
    return { kind: "manual" };
  throw new Error("Signing requires a candidate cut or a manual phone beta");
};

type Ruleset = {
  target: string;
  enforcement: string;
  conditions: { ref_name: { include: string[]; exclude: string[] } };
  rules: { type: string }[];
};
type Protection = {
  main: { protected: boolean };
  rules: Ruleset[];
  environment: {
    can_admins_bypass?: boolean;
    deployment_branch_policy: {
      custom_branch_policies: boolean;
      protected_branches: boolean;
    };
    protection_rules: {
      type: string;
      prevent_self_review: boolean;
      reviewers: unknown[];
    }[];
  };
  policies: {
    total_count: number;
    branch_policies: { name: string; type: string }[];
  };
};

/** The environment is open to the main branch alone. */
export const requireMainOnly = (
  policy: Protection["environment"]["deployment_branch_policy"],
  policies: Protection["policies"],
) => {
  const [branch] = policies.branch_policies;
  if (
    !policy ||
    policy.custom_branch_policies !== true ||
    policy.protected_branches !== false ||
    policies.total_count !== 1 ||
    policies.branch_policies.length !== 1 ||
    branch?.type !== "branch" ||
    branch.name !== "main"
  ) {
    throw new Error("Only the main branch may deploy to this environment");
  }
};

export const checkProtection = (
  { main, rules, environment, policies }: Protection,
  request: SigningRequest,
) => {
  if (main.protected !== true)
    throw new Error("Protect main before enabling signing");
  const protectedTags = rules.filter((set) => {
    if (set.enforcement !== "active" || set.target !== "tag") return false;
    const { include, exclude } = set.conditions.ref_name;
    return (
      exclude.length === 0 &&
      include.some((pattern) =>
        ["~ALL", "refs/tags/v*", "refs/tags/*"].includes(pattern),
      )
    );
  });
  for (const required of ["creation", "update", "deletion"]) {
    if (
      !protectedTags.some((set) =>
        set.rules.some((rule) => rule.type === required),
      )
    )
      throw new Error("Missing tag protection for " + required);
  }
  requireMainOnly(environment.deployment_branch_policy, policies);
  if (
    request.kind === "candidate" &&
    !environment.protection_rules.some(
      (rule) => rule.type === "required_reviewers",
    )
  )
    return;
  if (environment.can_admins_bypass !== false)
    throw new Error(
      "GitHub must explicitly report administrator bypass disabled (can_admins_bypass: false).",
    );
  if (
    !environment.protection_rules.some(
      (rule) =>
        rule.type === "required_reviewers" &&
        rule.prevent_self_review === true &&
        rule.reviewers.length > 0,
    )
  ) {
    throw new Error("Require an independent environment reviewer");
  }
};

export const requiredEnvironments = (purpose: string, mode: string) => {
  if (purpose === "phones") {
    if (mode === "both") return ["phone-android", "phone-ios"];
    if (mode === "android" || mode === "ios") return ["phone-" + mode];
  }
  if (purpose === "release") {
    const common = [
      "phone-android",
      "release",
      "upgrade-macos-arm64",
      "upgrade-linux-x64",
      "upgrade-linux-arm64",
    ];
    if (mode === "unsigned") return common;
    if (mode === "signed") return [...common, "phone-ios", "deliver-ios"];
  }
  throw new Error("Unknown delivery mode");
};

export const repositoryReader = (repo: string) => async (path: string) => {
  const response = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
    headers: {
      Authorization: "Bearer " + process.env.CHANNEL_TOKEN,
      Accept: "application/vnd.github+json",
    },
    signal: AbortSignal.timeout(20000),
    redirect: "error",
  });
  if (!response.ok)
    throw new Error(
      `Cannot confirm ${path} (HTTP ${response.status}). Signing disabled.`,
    );
  return response.json();
};

export async function verifyDeployment(
  repo: string,
  sha: string,
  targets: readonly string[],
  request: SigningRequest,
) {
  const get = repositoryReader(repo);
  const main = await get("branches/main");
  const compared: { status: string } = await get(
    `compare/${sha}...${main.commit.sha}`,
  );
  if (compared.status !== "identical" && compared.status !== "ahead")
    throw new Error("The source commit is not on main");
  const sets: { id: number; target: string; enforcement: string }[] = await get(
    "rulesets?per_page=100",
  );
  const rules = await Promise.all(
    sets
      .filter((set) => set.target === "tag" && set.enforcement === "active")
      .map((set) => get("rulesets/" + set.id)),
  );
  for (const name of targets) {
    const path = "environments/" + name;
    console.log("Checking deployment protections for " + name);
    checkProtection(
      {
        main,
        rules,
        environment: await get(path),
        policies: await get(path + "/deployment-branch-policies"),
      },
      request,
    );
  }
}

if (import.meta.main) {
  if (process.env.GITHUB_REF !== "refs/heads/main")
    throw new Error("Signing requires main");
  const purpose = process.argv[2] ?? "";
  const targets = requiredEnvironments(purpose, process.argv[3] ?? "");
  const repo = process.env.GITHUB_REPOSITORY;
  const sha = process.env.SOURCE;
  if (!repo || !sha) throw new Error("Missing repository or source commit");
  const request = signingRequest(
    purpose,
    process.env.REQUEST ?? "",
    process.env.GITHUB_EVENT_NAME ?? "",
  );
  await verifyDeployment(repo, sha, targets, request);
}
