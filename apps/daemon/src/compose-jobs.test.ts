import { afterEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";

import {
  type Json,
  type TendyLine,
} from "../../../packages/protocol/src/index";
import { refused } from "../../../packages/tend/src/answers";
import { VISUAL_KIT_SKILL } from "../../../toolkits/board/visual-kit";
import { JOB_SKILLS } from "./settings/job-skills";
import { BEAT_MS } from "./loader/index";
import { fakeSecretStore } from "./settings/fake";
import {
  callerIn,
  cleanupScratch,
  heldAtHome,
  homeCallerOn,
  linesOf,
  listedOf,
  proposalsOf,
  realRolesCode,
  rowsOf,
  rpc,
  rpcAnswer,
  scratch,
  settingsIn,
  stateValuesOf,
  until,
  type Builders,
  type Restarting,
} from "./test-support/compose-harness";
import { jobGoneClosedWords } from "./tendies/kept";
import { personWords } from "./test-support/compose-peer-harness";
import { LAMP, POTS, wearing } from "./test-support/job-toolkits";

afterEach(cleanupScratch);

const MISSING =
  "lamp.mode of Lamp names the job pots, which no loaded toolkit declares: it is listed under Gardens and roles until a toolkit that declares pots loads";

type Seen = {
  readonly listed: readonly (readonly [string, Json])[];
  readonly read: readonly (readonly [string, readonly string[]])[];
  readonly notes: readonly string[];
};

const seenOn = async (
  daemon: Builders,
  call: (procedure: string, input: Json) => Promise<Json>,
): Promise<Seen> => {
  const listed = settingsIn(
    (await rpc(daemon, "settings.list", daemon.app, {})).body,
  )
    .filter((one) => ["pots.mode", "lamp.mode"].includes(one.setting.id))
    .map((one) => [one.setting.id, one.job as unknown as Json] as const);
  const read = (await call("settings.read", {
    garden: "home",
    find: null,
  })) as {
    readonly done: {
      readonly sections: readonly {
        readonly section: string;
        readonly items: readonly { readonly id: string }[];
      }[];
    };
  };
  const yours = await rpcAnswer(daemon, "code.yours", daemon.app, {
    machine: "local",
  });
  return {
    listed,
    read: read.done.sections
      .map(
        (one) =>
          [
            one.section,
            one.items
              .map((item) => item.id)
              .filter((id) => id === "pots.mode" || id === "lamp.mode"),
          ] as const,
      )
      .filter(([, ids]) => ids.length > 0),
    notes: yours.kind === "current" ? yours.notes : [],
  };
};

const settled = (
  daemon: Builders,
  call: (procedure: string, input: Json) => Promise<Json>,
  holds: (seen: Seen) => boolean,
) =>
  until(async () => {
    daemon.clock.advance(BEAT_MS);
    return seenOn(daemon, call);
  }, holds);

test("a toolkit's job gets a garden under Settings whose Tendy reads exactly the settings that name its job, another toolkit's included, and is refused a setting of Tend's jobs and any role's picks", async () => {
  const { daemon } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    const folder = await scratch();
    await mkdir(`${folder}/toolkits`);
    await mkdir(`${folder}/roles`);
    await writeFile(`${folder}/toolkits/pots.ts`, POTS);
    await writeFile(`${folder}/toolkits/lamp.ts`, LAMP);
    await writeFile(`${folder}/roles/potter.ts`, wearing("potter", "pots"));
    await writeFile(`${folder}/roles/lighter.ts`, wearing("lighter", "lamp"));
    await rpcAnswer(daemon, "settings.writeHere", daemon.app, {
      id: "code.own",
      path: [],
      value: folder,
    });
    const lines = await until(
      async () => {
        daemon.clock.advance(BEAT_MS);
        return linesOf(daemon);
      },
      (seen) =>
        seen.some((one) => one.kept.kind === "job" && one.kept.job === "pots"),
    );
    const named = new Map(lines.map((one) => [one.id, one.name]));
    const garden = lines.find(
      (one) => one.kept.kind === "job" && one.kept.job === "pots",
    )!;
    const listed = settingsIn(
      (await rpc(daemon, "settings.list", daemon.app, {})).body,
    );
    const keeper = await callerIn(daemon, garden.id);
    const skills = daemon.program
      .launches()
      .at(-1)!
      .skills.map((skill) => String(skill.name));
    const gate = listed.find((one) => one.setting.id === "gate.safety")!;
    const refusing = (label: string) =>
      refused(
        "denied",
        `${label} is not this garden's to change: it keeps only Home's settings for Watering, and the Settings page or Home's Tendy changes this one, so nothing was changed`,
      );
    expect([
      garden.name,
      named.get(garden.parent!),
      garden.role,
      garden.turns,
      skills.includes("watering"),
      skills.some((name) =>
        Object.values(JOB_SKILLS).some((one) => one.name === name),
      ),
      await heldAtHome(keeper, listed),
      await keeper("settings.change", {
        garden: "home",
        changes: [{ id: "gate.safety", value: "yolo", was: null }],
      }),
      await keeper("settings.change", {
        garden: "home",
        changes: [
          {
            id: "roles.gardener.models",
            value: [{ model: null, effort: null }],
            was: null,
          },
        ],
      }),
    ]).toEqual([
      "Watering",
      "Settings",
      "settings-keeper",
      0,
      true,
      false,
      { settings: ["lamp.mode", "pots.mode"], picks: [] },
      refusing(gate.setting.label),
      refusing("roles.gardener.models"),
    ]);
  } finally {
    await daemon.stop();
  }
});

test("a job no loaded toolkit declares has its garden archived and its waiting proposal closed in words, nothing written, and the same garden comes back with its conversation when the job is declared again", async () => {
  const { daemon } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    const folder = await scratch();
    await mkdir(`${folder}/toolkits`);
    await mkdir(`${folder}/roles`);
    await writeFile(`${folder}/toolkits/pots.ts`, POTS);
    await writeFile(`${folder}/roles/potter.ts`, wearing("potter", "pots"));
    await rpcAnswer(daemon, "settings.writeHere", daemon.app, {
      id: "code.own",
      path: [],
      value: folder,
    });
    const isPots = (one: TendyLine) =>
      one.kept.kind === "job" && one.kept.job === "pots";
    const keptLines = (holds: (lines: readonly TendyLine[]) => boolean) =>
      until(async () => {
        daemon.clock.advance(BEAT_MS);
        return (await linesOf(daemon)).filter(
          (one) => one.kept.kind !== "none",
        );
      }, holds);
    const before = await keptLines((lines) => lines.some(isPots));
    const garden = before.find(isPots)!;
    const tends = (lines: readonly TendyLine[]) =>
      lines.filter((one) => !isPots(one)).map((one) => [one.id, one.kept]);
    const keeper = await callerIn(daemon, garden.id);
    expect(
      (
        await keeper("settings.change", {
          garden: "home",
          changes: [{ id: "pots.mode", value: "off", was: null }],
        })
      ).kind,
    ).toBe("done");
    const ask = await until(
      () => proposalsOf(daemon, garden.id),
      (one) => one !== null,
    );
    await rm(`${folder}/toolkits/pots.ts`);
    await rm(`${folder}/roles/potter.ts`);
    const gone = await keptLines((lines) => !lines.some(isPots));
    const archived = (
      await rpcAnswer(daemon, "tendies.archived", daemon.app, {})
    ).find((one) => one.id === garden.id);
    const answered = await rpc(daemon, "asks.answer", daemon.app, {
      ask: ask!.id,
      version: ask!.version,
      replies: [{ kind: "picked", labels: ["Save"], words: "" }],
    });
    await writeFile(`${folder}/toolkits/pots.ts`, POTS);
    await writeFile(`${folder}/roles/potter.ts`, wearing("potter", "pots"));
    const back = await keptLines((lines) => lines.some(isPots));
    const mode = listedOf(
      (
        await rpc(daemon, "tendies.settings", daemon.app, {
          tendy: daemon.home,
        })
      ).body,
    ).find(([id]) => id === "pots.mode");
    expect([
      tends(gone),
      archived?.why,
      answered.body,
      back.find(isPots)?.id,
      tends(back),
      personWords(await rowsOf(daemon, garden.id)),
      mode,
    ]).toEqual([
      tends(before),
      "The toolkit that declares the job Watering is not loaded, so Tend archived its garden. Load that toolkit again and the garden comes back.",
      {
        error: {
          kind: "gone",
          why: "this question is closed: the toolkit that declares the job Watering is not loaded, so nothing Watering proposed was written: load that toolkit again and its garden comes back",
        },
      },
      garden.id,
      tends(before),
      ["hello"],
      ["pots.mode", "on", false],
    ]);
  } finally {
    await daemon.stop();
  }
});

test("a toolkit's job lists its settings and another toolkit's that name it under the job's name; with its toolkit gone they list under Gardens and roles and your folder says which job is missing, and loading it again moves them back", async () => {
  const { daemon, call } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    const folder = await scratch();
    await mkdir(`${folder}/toolkits`);
    await mkdir(`${folder}/roles`);
    await writeFile(`${folder}/toolkits/pots.ts`, POTS);
    await writeFile(`${folder}/toolkits/lamp.ts`, LAMP);
    await writeFile(`${folder}/roles/potter.ts`, wearing("potter", "pots"));
    await writeFile(`${folder}/roles/lighter.ts`, wearing("lighter", "lamp"));
    await rpcAnswer(daemon, "settings.writeHere", daemon.app, {
      id: "code.own",
      path: [],
      value: folder,
    });
    const asked = (procedure: string, input: Json) =>
      call(procedure, input) as Promise<Json>;
    const watering = { id: "pots", name: "Watering" };
    const gardens = { id: "gardens", name: "Gardens and roles" };
    const DECLARED: Seen = {
      listed: [
        ["lamp.mode", watering],
        ["pots.mode", watering],
      ],
      read: [["Watering", ["lamp.mode", "pots.mode"]]],
      notes: [],
    };
    const UNDECLARED: Seen = {
      listed: [["lamp.mode", gardens]],
      read: [["Gardens and roles", ["lamp.mode"]]],
      notes: [MISSING],
    };
    const reached = (want: Seen) => (seen: Seen) =>
      JSON.stringify(seen) === JSON.stringify(want);
    const declared = await settled(daemon, asked, reached(DECLARED));
    await rm(`${folder}/toolkits/pots.ts`);
    await rm(`${folder}/roles/potter.ts`);
    const missing = await settled(daemon, asked, reached(UNDECLARED));
    await writeFile(`${folder}/toolkits/pots.ts`, POTS);
    await writeFile(`${folder}/roles/potter.ts`, wearing("potter", "pots"));
    const back = await settled(daemon, asked, reached(DECLARED));
    expect([declared, missing, back]).toEqual([DECLARED, UNDECLARED, DECLARED]);
  } finally {
    await daemon.stop();
  }
});

test("a job whose toolkit was removed while Tend was off has its waiting proposal closed in words once Tend starts again", async () => {
  const { daemon } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  let running: Restarting = daemon;
  try {
    const folder = await scratch();
    await mkdir(`${folder}/toolkits`);
    await mkdir(`${folder}/roles`);
    await writeFile(`${folder}/toolkits/pots.ts`, POTS);
    await writeFile(`${folder}/roles/potter.ts`, wearing("potter", "pots"));
    await rpcAnswer(daemon, "settings.writeHere", daemon.app, {
      id: "code.own",
      path: [],
      value: folder,
    });
    const isPots = (one: TendyLine) =>
      one.kept.kind === "job" && one.kept.job === "pots";
    const garden = (
      await until(
        async () => {
          daemon.clock.advance(BEAT_MS);
          return linesOf(daemon);
        },
        (lines) => lines.some(isPots),
      )
    ).find(isPots)!;
    const keeper = await callerIn(daemon, garden.id);
    await keeper("settings.change", {
      garden: "home",
      changes: [{ id: "pots.mode", value: "off", was: null }],
    });
    const ask = (await until(
      () => proposalsOf(daemon, garden.id),
      (one) => one !== null,
    ))!;
    const checkout = (
      (await stateValuesOf(daemon)).get(`roster/tendies/${garden.id}`) as {
        readonly worktree: string | null;
      }
    ).worktree;
    await rm(`${folder}/toolkits/pots.ts`);
    await rm(`${folder}/roles/potter.ts`);
    running = await daemon.restart();
    const now = running;
    await until(
      () => proposalsOf(now, garden.id),
      (one) => one === null,
    );
    const given = await until(
      async () => checkout !== null && !existsSync(checkout),
      (gone) => gone,
    );
    const answered = await rpc(now, "asks.answer", now.app, {
      ask: ask.id,
      version: ask.version,
      replies: [{ kind: "picked", labels: ["Save"], words: "" }],
    });
    expect([answered.body, given, now.reports]).toEqual([
      {
        error: {
          kind: "gone",
          why: `this question is closed: ${jobGoneClosedWords("Watering")}`,
        },
      },
      true,
      [],
    ]);
  } finally {
    await running.stop();
  }
});

test("a job whose skill is named like one its keeper already holds from a toolkit it carries launches the keeper with the skill it held, once", async () => {
  const { daemon } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    const folder = await scratch();
    await mkdir(`${folder}/toolkits`);
    await writeFile(
      `${folder}/toolkits/pots.ts`,
      POTS.replace('name: "watering"', 'name: "visual-kit"'),
    );
    await rpcAnswer(daemon, "settings.writeHere", daemon.app, {
      id: "code.own",
      path: [],
      value: folder,
    });
    const garden = (
      await until(
        async () => {
          daemon.clock.advance(BEAT_MS);
          return linesOf(daemon);
        },
        (lines) =>
          lines.some(
            (one) => one.kept.kind === "job" && one.kept.job === "pots",
          ),
      )
    ).find((one) => one.kept.kind === "job" && one.kept.job === "pots")!;
    await callerIn(daemon, garden.id);
    const kits = daemon.program
      .launches()
      .at(-1)!
      .skills.filter((skill) => String(skill.name) === "visual-kit")
      .map((skill) => skill.body.endsWith(VISUAL_KIT_SKILL.body));
    expect(kits).toEqual([true]);
  } finally {
    await daemon.stop();
  }
});
