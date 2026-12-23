import { expect, test } from "bun:test";
import {
  requiredEnvironments,
  checkProtection,
  signingRequest,
} from "./protection";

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

test("a candidate signs desktop and phones without a reviewer, behind the same protections", () => {
  const environment = {
    deployment_branch_policy: config.environment.deployment_branch_policy,
    protection_rules: [],
  };
  for (const purpose of ["release", "phones"]) {
    const tag = signingRequest(purpose, "candidate", "push");
    expect(tag).toEqual({ kind: "candidate" });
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

test("only a landing or a person on main starts signing, and a manual beta stays a phone beta", () => {
  for (const purpose of ["release", "phones"])
    for (const event of ["push", "workflow_dispatch"])
      expect(signingRequest(purpose, "candidate", event)).toEqual({
        kind: "candidate",
      });
  expect(signingRequest("phones", "manual", "workflow_dispatch")).toEqual(
    manual,
  );
  for (const [purpose, asked, event] of [
    ["release", "candidate", "pull_request"],
    ["release", "candidate", "workflow_run"],
    ["release", "manual", "workflow_dispatch"],
    ["phones", "manual", "push"],
    ["phones", "", "push"],
  ] as const)
    expect(() => signingRequest(purpose, asked, event)).toThrow();
});
