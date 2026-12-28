import { expect, test } from "bun:test";
import {
  checkProtection,
  requireCut,
  requiredEnvironments,
} from "./protection";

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
test("signing needs protected main and tags, an environment for main alone, and a reviewer who is somebody else where one is asked for", () => {
  expect(() => checkProtection(config)).not.toThrow();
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
    {
      policies: {
        total_count: 1,
        branch_policies: [{ name: "other", type: "branch" }],
      },
    },
    { policies: { ...config.policies, total_count: 2 } },
  ])
    expect(() => checkProtection({ ...config, ...patch })).toThrow();
});

test("a reviewed environment requires explicit evidence that administrators cannot bypass approval", () => {
  const { can_admins_bypass, ...omitted } = config.environment;
  expect(can_admins_bypass).toBe(false);
  expect(() => checkProtection({ ...config, environment: omitted })).toThrow(
    "bypass",
  );
  expect(() =>
    checkProtection({
      ...config,
      environment: { ...omitted, can_admins_bypass: true },
    }),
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
  for (const expected of [...wanted, "deliver-ios", "phone-ios"])
    expect(requiredEnvironments("release", "signed")).toContain(expected);
  for (const mode of ["", "adhoc", "unknown", "false"])
    expect(() => requiredEnvironments("release", mode)).toThrow();
  for (const mode of ["unsigned", "both", ""])
    expect(() => requiredEnvironments("phones", mode)).toThrow();
});

test("an environment without a reviewer signs what landed, behind the same protections", () => {
  const environment = { ...config.environment, protection_rules: [] };
  for (const bypass of [false, true])
    expect(() =>
      checkProtection({
        ...config,
        environment: { ...environment, can_admins_bypass: bypass },
      }),
    ).not.toThrow();
  for (const patch of [
    { main: { protected: false } },
    { rules: [] },
    { policies: { ...config.policies, total_count: 2 } },
  ])
    expect(() =>
      checkProtection({ ...config, environment, ...patch }),
    ).toThrow();
});

test("only a landing or a person on main starts signing", () => {
  for (const event of ["push", "workflow_dispatch"])
    expect(() => requireCut(event)).not.toThrow();
  for (const event of ["pull_request", "workflow_run", "schedule", ""])
    expect(() => requireCut(event)).toThrow();
});
