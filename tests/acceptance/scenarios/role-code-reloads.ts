import { expect } from "bun:test";

import { CODE_FOLDER } from "../harness";
import type { Scenario } from "../scenario";
import {
  PERSON,
  agentSaid,
  callAs,
  doneWith,
  eventually,
  homeTendy,
  role,
  start,
  tendyOf,
  transcript,
} from "../steps";

const BUILDER_FILE = `${CODE_FOLDER}/roles/builder.ts`;
const PICKS = `"shelf.put"`;
const PICKS_AFTER = `"shelf.put", "shelf.count"`;

export const roleCodeReloads: Scenario = {
  name: "role-code-reloads",
  proves:
    "A role's code is edited on disk. The running daemon serves the new code without restarting and without losing a Tendy.",
  needs: [
    "state/state",
    "state/boot",
    "link/serve",
    "runtime/runtime",
    "runtime/registry",
    "runtime/loader",
    "runtime/admission",
    "runtime/gate",
    "tendies/tendies",
    "tendies/runs",
    "tendies/worktrees",
    "conversations/turns",
    "gardens/gardens",
  ],
  waitsFor: [],
  daemons: "one",
  listenerSwitch: "off",
  run: async (daemons) => {
    const home = daemons.daemon(0);
    const files = daemons.world(0).files;
    daemons
      .program(0)
      .play([{ kind: "say", text: "Building before the edit." }]);
    const parent = await homeTendy(home);
    const builder = await start(
      home,
      parent,
      "builder",
      "Make the checkout page load faster.",
      daemons.machine(0),
      PERSON,
    );
    await eventually(
      daemons,
      () => transcript(home, builder),
      (rows) => agentSaid(rows, "Building before the edit."),
    );
    expect(
      (await home.call("roles.words", { role: role("builder") }, PERSON)).tools,
    ).not.toContain("shelf.count");
    expect((await callAs(home, builder, "shelf.count", {})).kind).toBe(
      "refused",
    );

    const before = new TextDecoder().decode(await files.read(BUILDER_FILE));
    expect(before).toContain(PICKS);
    await files.writeAtomic(
      BUILDER_FILE,
      new TextEncoder().encode(before.replace(PICKS, PICKS_AFTER)),
    );

    const words = await eventually(
      daemons,
      () => home.call("roles.words", { role: role("builder") }, PERSON),
      (now) => now.tools.includes("shelf.count"),
    );
    expect(words.tools).toContain("shelf.count");
    expect(
      doneWith(await callAs(home, builder, "shelf.count", {}), "count"),
    ).toBe(0);

    const kept = await tendyOf(home, builder);
    expect(kept?.parent).toBe(parent);
    expect(kept?.role).toBe(role("builder"));
    expect(
      agentSaid(await transcript(home, builder), "Building before the edit."),
    ).toBe(true);
    expect(
      (await home.call("tendies.hosting", { tendy: builder }, PERSON)).alive,
    ).toBe(true);
  },
};
