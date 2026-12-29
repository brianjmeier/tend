import { afterEach, expect, test } from "bun:test";
import { Glob } from "bun";

import { nameOf } from "../../apps/app/src/settings/setting-names";
import { fakeSecretStore } from "../../apps/daemon/src/settings/fake";
import {
  cleanupScratch,
  homeCallerOn,
  realRolesCode,
  rpcAnswer,
} from "../../apps/daemon/src/test-support/compose-harness";
import { CHECKOUT } from "./real";

afterEach(cleanupScratch);

type Named = { readonly id: string; readonly label: string };

type Declares = {
  readonly settings?: readonly (Named & { readonly shownOn: string })[];
  readonly secrets?: readonly Named[];
};

const byToolkits = async (): Promise<readonly Named[]> => {
  const files = [...new Glob("toolkits/*/index.ts").scanSync(CHECKOUT)];
  const all = await Promise.all(
    files.map(
      async (file) =>
        ((await import(`${CHECKOUT}/${file}`)) as { default?: Declares })
          .default ?? {},
    ),
  );
  return all.flatMap(({ settings = [], secrets = [] }) => [
    ...settings.filter((one) => one.shownOn === "page"),
    ...secrets,
  ]);
};

const byTend = async (): Promise<readonly Named[]> => {
  const { daemon } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  const listed = [
    ...(await rpcAnswer(daemon, "settings.list", daemon.app, {})),
    ...(await rpcAnswer(daemon, "settings.listHere", daemon.app, {})),
  ];
  return listed.map((one) => one.setting);
};

test("every setting Tend ships has a name on the Settings page that is not a paragraph cut short", async () => {
  const all = [...(await byToolkits()), ...(await byTend())];
  const ids = all.map((one) => one.id);
  for (const id of [
    "pr.approvalChecks",
    "resources.queue",
    "resources.commands.maxRunning",
    "resources.databases.idleLimit",
    "resources.agents.idleLimit",
    "oncall.more",
    "reviewers.guardians",
    "rebuildable.folders",
    "overlay.watch",
  ])
    expect(ids).toContain(id);
  expect(
    all.filter((one) => nameOf(one).endsWith("…")).map((one) => one.id),
  ).toEqual([]);
});
