import { expect, test } from "bun:test";
import {
  requiredEnvironments,
  checkProtection,
  requestedVersion,
  signingRequest,
} from "./protection";

const sha = "a".repeat(40);
const source = "team/tend";
const request = {
  head_repository: { full_name: source },
  event: "push",
  path: ".github/workflows/request-release.yml",
  head_sha: sha,
  conclusion: "success",
  display_title: "v0.1.78",
};

test("only this repository's successful tag push requests delivery", () => {
  expect(requestedVersion(request, source)).toBe("v0.1.78");
  for (const change of [
    { head_repository: { full_name: "fork/tend" } },
    { event: "pull_request" },
    { path: "other.yml" },
    { conclusion: "skipped" },
    { display_title: "v0.1.78-alpha" },
  ]) {
    expect(() => requestedVersion({ ...request, ...change }, source)).toThrow();
  }
});

const manual = { kind: "manual" } as const;
const config = {
  main: { protected: true },
  rules: [
    {
      target: "tag",
      enforcement: "active",
      conditions: { ref_name: { include: ["refs/tags/v*"], exclude: [] } },
      rules: ["creation", "update", "deletion"].map((type) => ({ type })),
    },
  ],
  environment: {
    can_admins_bypass: false,
    deployment_branch_policy: {
      custom_branch_policies: true,
      protected_branches: false,
    },
    protection_rules: [
      {
        type: "required_reviewers",
        prevent_self_review: true,
        reviewers: [{ type: "User" }],
      },
    ],
  },
  policies: {
    total_count: 1,
    branch_policies: [{ type: "branch", name: "main" }],
  },
};
test("a manually requested phone beta needs a reviewer and the same protected refs as delivery", () => {
  expect(() => checkProtection(config, manual)).not.toThrow();
  for (const patch of [
    { main: { protected: false } },
    { rules: [] },
    { rules: [{ ...config.rules[0]!, rules: [{ type: "creation" }] }] },
    { rules: [{ ...config.rules[0]!, enforcement: "evaluate" }] },
    {
      rules: [
        {
          ...config.rules[0]!,
          conditions: {
            ref_name: { include: ["refs/tags/v*"], exclude: ["refs/tags/v1*"] },
          },
        },
      ],
    },
    { environment: { ...config.environment, protection_rules: [] } },
    {
      environment: {
        ...config.environment,
        protection_rules: [
          { ...config.environment.protection_rules[0]!, reviewers: [] },
        ],
      },
    },
    {
      environment: {
        ...config.environment,
        protection_rules: [
          {
            ...config.environment.protection_rules[0]!,
            prevent_self_review: false,
          },
        ],
      },
    },
    {
      policies: {
        total_count: 1,
        branch_policies: [{ name: "main", type: "tag" }],
      },
    },
    { policies: { ...config.policies, total_count: 2 } },
  ])
    expect(() => checkProtection({ ...config, ...patch }, manual)).toThrow();
});

test("manual beta signing requires explicit evidence that administrators cannot bypass approval", () => {
  const { can_admins_bypass, ...omitted } = config.environment;
  expect(can_admins_bypass).toBe(false);
  expect(() =>
    checkProtection({ ...config, environment: omitted }, manual),
  ).toThrow("bypass");
  expect(() =>
    checkProtection(
      { ...config, environment: { ...omitted, can_admins_bypass: true } },
      manual,
    ),
  ).toThrow("bypass");
});

test("unsigned Apple mode still protects the Android key, updater and every remote target", () => {
  const wanted = [
    "phone-android",
    "release",
    "upgrade-macos-arm64",
    "upgrade-linux-x64",
    "upgrade-linux-arm64",
  ];
  expect(requiredEnvironments("release", "unsigned")).toEqual(wanted);
  expect(requiredEnvironments("phones", "android")).toEqual(["phone-android"]);
  expect(requiredEnvironments("phones", "ios")).toEqual(["phone-ios"]);
  expect(requiredEnvironments("phones", "both")).toEqual([
    "phone-android",
    "phone-ios",
  ]);
  for (const expected of [...wanted, "deliver-ios", "phone-ios"])
    expect(requiredEnvironments("release", "signed")).toContain(expected);
  for (const mode of ["", "adhoc", "unknown", "false"])
    expect(() => requiredEnvironments("release", mode)).toThrow();
  expect(() => requiredEnvironments("phones", "unsigned")).toThrow();
});

test("one authorized tag push approves desktop and phone delivery without a second reviewer", () => {
  const environment = {
    deployment_branch_policy: config.environment.deployment_branch_policy,
    protection_rules: [],
  };
  for (const purpose of ["release", "phones"]) {
    const tag = signingRequest(
      purpose,
      "workflow_run",
      source,
      sha,
      () => request,
    );
    expect(tag).toEqual({ kind: "tag", version: "v0.1.78" });
    expect(() =>
      checkProtection({ ...config, environment }, tag),
    ).not.toThrow();
    expect(() =>
      checkProtection(
        { ...config, environment: { ...environment, can_admins_bypass: true } },
        tag,
      ),
    ).not.toThrow();
    expect(() => checkProtection(config, tag)).not.toThrow();
    expect(() =>
      checkProtection(
        {
          ...config,
          environment: { ...config.environment, can_admins_bypass: true },
        },
        tag,
      ),
    ).toThrow("bypass");
    expect(() =>
      checkProtection(
        {
          ...config,
          environment: {
            ...config.environment,
            protection_rules: [
              {
                type: "required_reviewers",
                prevent_self_review: false,
                reviewers: [{}],
              },
            ],
          },
        },
        tag,
      ),
    ).toThrow("independent");
    expect(() =>
      checkProtection(
        { ...config, environment, main: { ...config.main, protected: false } },
        tag,
      ),
    ).toThrow();
    expect(() =>
      checkProtection({ ...config, environment, rules: [] }, tag),
    ).toThrow();
    expect(() =>
      checkProtection(
        {
          ...config,
          environment,
          policies: {
            total_count: 1,
            branch_policies: [{ name: "main", type: "tag" }],
          },
        },
        tag,
      ),
    ).toThrow();
    expect(() =>
      checkProtection(
        {
          ...config,
          environment,
          policies: {
            total_count: 1,
            branch_policies: [{ name: "other", type: "branch" }],
          },
        },
        tag,
      ),
    ).toThrow();
  }
  expect(() =>
    checkProtection(
      { ...config, environment: { ...environment, can_admins_bypass: false } },
      manual,
    ),
  ).toThrow("independent");
});

test("a dispatch, a fork or a stale request cannot supply tag approval", () => {
  for (const purpose of ["release", "phones"]) {
    for (const update of [
      { event: "pull_request" },
      { head_repository: { full_name: "fork/tend" } },
      { head_sha: "b".repeat(40) },
      { path: ".github/workflows/ci.yml" },
      { conclusion: "failure" },
      { display_title: "local/v0.1.78" },
    ]) {
      expect(() =>
        signingRequest(purpose, "workflow_run", source, sha, () => ({
          ...request,
          ...update,
        })),
      ).toThrow();
    }
    for (const event of ["push", "pull_request", ""])
      expect(() =>
        signingRequest(purpose, event, source, sha, () => request),
      ).toThrow();
  }
  expect(() =>
    signingRequest("release", "workflow_dispatch", source, sha, () => request),
  ).toThrow();
  expect(
    signingRequest("phones", "workflow_dispatch", source, sha, () => {
      throw new Error("unexpected event read");
    }),
  ).toEqual(manual);
});
