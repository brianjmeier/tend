import { afterEach, describe, expect, test } from "bun:test";
import { rename, writeFile } from "node:fs/promises";

import { NONE } from "../../../packages/programs/src/index";
import {
  isListed,
  sameJson,
  SETTINGS_SAVE,
  tendJobId,
  TEND_JOB_IDS,
  SETTINGS_TOPICS,
  startedBy,
  type Answer,
  type Json,
  type KeptGarden,
  type TendJob,
  type RoleInfo,
  type TendyId,
  type TendyLine,
} from "../../../packages/protocol/src/index";
import { done, doneAll, refused } from "../../../packages/tend/src/answers";
import {
  intoKeptWords,
  keptStaysWords,
  TEND_GIVES_WORDS,
  UNPLANTED_WORDS,
} from "./tendies/kept";
import { JOB_SKILLS } from "./settings/job-skills";
import { fakeSecretStore } from "./settings/fake";
import { proposedWords, savedWords } from "./settings/followers";
import { NO_SET_WAITS, SETTINGS_WITHDRAWN } from "./settings/change";
import {
  answerCard,
  buildersAtHome,
  buildersOn,
  callerIn,
  cleanupScratch,
  listedOf,
  settingsCard,
  SETTINGS_PROPOSED,
  toldOf,
  FAKE_REPO,
  heldAtHome,
  homeCallerOn,
  type HeldAtHome,
  homeOf,
  kindOfBody,
  launched,
  leapedUntil,
  linkedPairOn,
  linesOf,
  realRolesCode,
  refusedWhy,
  rpc,
  rowsOf,
  rpcAnswer,
  sayOf,
  tendyToken,
  scratch,
  settingsIn,
  until,
  type Builders,
  type Daemon,
} from "./test-support/compose-harness";
import { BEAT_MS } from "./loader/index";
import {
  BUILT,
  homeIdle,
  homeOnly,
  movedTo,
  rootCode,
} from "./test-support/compose-peer-harness";

afterEach(cleanupScratch);

describe("the settings role", () => {
  test("is offered to nobody, and a person who starts a Tendy in it is told Tend alone gives it", async () => {
    const daemon = await buildersAtHome();
    const roles = (await rpcAnswer(
      daemon,
      "roles.list",
      daemon.app,
      {},
    )) as readonly RoleInfo[];
    const started = await rpc(daemon, "tendies.start", daemon.app, {
      name: null,
      role: "settings-keeper",
      parent: daemon.home,
      brief: "",
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    await daemon.stop();
    expect([
      roles.find((one) => one.id === "settings-keeper")?.pickable,
      refusedWhy(started.body),
    ]).toEqual([
      false,
      `settings-keeper ${TEND_GIVES_WORDS}: a Tendy or the person never starts it`,
    ]);
  });
});

type Shape = readonly [string, string | null, string, number];

const shapeOf = (lines: readonly TendyLine[]): readonly Shape[] => {
  const named = new Map(lines.map((one) => [one.id, one.name]));
  return lines
    .filter((one) => one.role === "settings-keeper")
    .map((one) => [
      one.name,
      one.parent === null ? null : (named.get(one.parent) ?? one.parent),
      one.role,
      one.turns,
    ]);
};

const PLANTED: readonly Shape[] = [
  ["Settings", "Home", "settings-keeper", 0],
  ...TEND_JOB_IDS.map((job): Shape => [
    SETTINGS_TOPICS[job],
    "Settings",
    "settings-keeper",
    0,
  ]),
];

const homeNamed = (lines: readonly TendyLine[]): readonly TendyLine[] =>
  lines.map((one) => (one.parent === null ? { ...one, name: "Home" } : one));

describe("the gardens Tend keeps for Settings", () => {
  test("are planted under Home when Home is first made, with no program started, and a restart plants nothing more", async () => {
    const daemon = await buildersAtHome();
    const first = await linesOf(daemon);
    const kept = first.filter((one) => one.role === "settings-keeper");
    const launches = daemon.program
      .launches()
      .filter((plan) => kept.some((one) => plan.cwd.includes(one.id)));
    const again = await daemon.restart();
    const after = await linesOf(again);
    await again.stop();
    expect([
      shapeOf(homeNamed(first)),
      first.find((one) => one.name === "Settings")?.parent,
      launches.length,
      after
        .filter((one) => one.role === "settings-keeper")
        .map((one) => one.id)
        .sort(),
    ]).toEqual([PLANTED, daemon.home, 0, kept.map((one) => one.id).sort()]);
  });

  test("are planted at start in an install whose Home was made before them", async () => {
    const code = await realRolesCode();
    const aside = `${await scratch()}/settings-keeper`;
    await rename(`${code}/roles/settings-keeper`, aside);
    const daemon = await buildersOn(await scratch(), NONE, code);
    const before = shapeOf(await linesOf(daemon));
    await daemon.stop();
    await rename(aside, `${code}/roles/settings-keeper`);
    const again = await daemon.restart();
    const after = shapeOf(homeNamed(await linesOf(again)));
    await again.stop();
    expect([before, after]).toEqual([[], PLANTED]);
  });

  test("wake their Tendy on its first message, as any Tendy no program has started yet", async () => {
    const daemon = await buildersAtHome();
    const safety = (await linesOf(daemon)).find(
      (one) => one.name === "Safety and permissions",
    )!;
    const was = daemon.program.launches().length;
    daemon.program.play([{ kind: "say", text: "here" }]);
    const said = await rpc(daemon, "tendies.say", daemon.app, {
      tendy: safety.id,
      words: "what does Safety do?",
      id: sayOf("safety asks"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await launched(daemon, was + 1);
    await daemon.stop();
    expect(kindOfBody(said.body)).toBe("done");
  });
});

const SETTINGS_ROLE_FILE = `import { defineRole } from "tend"

export default defineRole({
  id: "settings-keeper",
  tools: [],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "reading" },
  programTools: "all",
  palette: "home",
  offeredFirst: false,
})
`;

describe("the gardens Tend keeps for Settings, when Home moves", () => {
  test("keep their identities on the machine Home moves to", async () => {
    const code = await rootCode();
    await writeFile(`${code}/roles/settings-keeper.ts`, SETTINGS_ROLE_FILE);
    const pair = await linkedPairOn(code, BUILT, FAKE_REPO, "yolo", "dialing");
    const root = await homeOf(pair.home);
    await homeIdle(pair.home, root);
    const before = (await linesOf(pair.home)).filter(
      (one) => one.role === "settings-keeper",
    );
    const moved = await movedTo(pair.home, "devbox");
    await homeOnly(pair, pair.home, "devbox");
    const after = await leapedUntil(
      pair.clock,
      async () =>
        (await linesOf(pair.home)).filter(
          (one) => one.role === "settings-keeper",
        ),
      (seen) =>
        seen.length === PLANTED.length &&
        seen.every((one) => one.machine === "devbox"),
    );
    const settings = after.find((one) => one.name === "Settings");
    await pair.stop();
    expect([
      moved.kind,
      before.map((one) => one.machine),
      after.map((one) => one.name),
      settings?.parent,
      after.find((one) => one.name === "Safety and permissions")?.parent,
      after.map((one) => one.id),
    ]).toEqual([
      "done",
      PLANTED.map(() => "local"),
      PLANTED.map(([name]) => name),
      root,
      settings?.id,
      before.map((one) => one.id),
    ]);
  });
});

describe("what the gardens Tend keeps for Settings refuse", () => {
  test("none is ended, snoozed, moved, ordered, renamed or given another role, nothing starts inside one or moves into one, and each refusal says what the garden is", async () => {
    const daemon = await buildersAtHome();
    const lines = await linesOf(daemon);
    const kept = lines.filter((one) => one.kept.kind !== "none");
    const builder = lines.find((one) => one.id === daemon.builder)!;
    const why = async (procedure: string, input: Json): Promise<string> =>
      refusedWhy((await rpc(daemon, procedure, daemon.app, input)).body);
    const refusals = async (garden: TendyLine): Promise<readonly string[]> => [
      await why("tendies.end", { tendy: garden.id, why: "tidy" }),
      await why("tendies.snooze", {
        of: garden.id,
        until: { kind: "preset", preset: "laterToday" },
        why: "",
      }),
      await why("tendies.move", {
        tendy: garden.id,
        parent: daemon.builder,
        why: "tidy",
      }),
      await why("tendies.order", { tendy: garden.id, after: "first" }),
      await why("tendies.rename", { tendy: garden.id, name: "Elsewhere" }),
      await why("tendies.takeRole", { tendy: garden.id, role: "builder" }),
      await why("tendies.start", {
        name: null,
        role: "builder",
        parent: garden.id,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
      await why("tendies.move", {
        tendy: daemon.builder,
        parent: garden.id,
        why: "tidy",
      }),
    ];
    const seen = [];
    for (const garden of kept) seen.push(await refusals(garden));
    await daemon.stop();
    const expected = (garden: TendyLine, kept: KeptGarden) => [
      keptStaysWords(garden.name, kept, "ended"),
      keptStaysWords(garden.name, kept, "snoozed"),
      keptStaysWords(garden.name, kept, "moved"),
      keptStaysWords(garden.name, kept, "ordered"),
      keptStaysWords(garden.name, kept, "renamed"),
      keptStaysWords(garden.name, kept, "given another role"),
      `${intoKeptWords(garden.name, kept)}: start it in a garden`,
      `${intoKeptWords(garden.name, kept)}: give ${builder.name} another garden`,
    ];
    expect([kept.length, seen]).toEqual([
      PLANTED.length,
      kept.map((garden) => expected(garden, garden.kept as KeptGarden)),
    ]);
  });
});

describe("who sees the gardens Tend keeps for Settings", () => {
  test("Home's Tendy finds none among its peers, though the roster holds them all, and none is listed", async () => {
    const { daemon, call } = await homeCallerOn(
      await realRolesCode(),
      fakeSecretStore(),
    );
    const peers = await call("garden.peers", {});
    const lines = await linesOf(daemon);
    await daemon.stop();
    expect([
      peers.kind === "done"
        ? (peers.done.peers as readonly { readonly id: string }[]).map(
            (one) => one.id,
          )
        : peers,
      lines.filter((one) => one.kept.kind !== "none").map((one) => one.kept),
      lines.filter((one) => one.kept.kind !== "none").some(isListed),
    ]).toEqual([
      [daemon.home, daemon.builder],
      [
        { kind: "settings" },
        ...TEND_JOB_IDS.map((job): KeptGarden => ({
          kind: "job",
          job: tendJobId(job),
        })),
      ],
      false,
    ]);
  });
});

type Sections = readonly {
  readonly section: string;
  readonly items: readonly { readonly id: string }[];
}[];

const keptCallers = async () => {
  const home = await homeCallerOn(await realRolesCode(), fakeSecretStore());
  const lines = await linesOf(home.daemon);
  const keptNamed = (name: string): TendyId =>
    lines.find((one) => one.name === name && one.kept.kind !== "none")!.id;
  const safety = keptNamed("Safety and permissions");
  const settings = keptNamed("Settings");
  return {
    ...home,
    safety,
    settings,
    safetyCall: await callerIn(home.daemon, safety),
  };
};

const homeHolds = async (
  daemon: Builders,
  id: string,
): Promise<readonly [Json, boolean] | null> => {
  const found = listedOf(
    (await rpcAnswer(daemon, "tendies.settings", daemon.app, {
      tendy: daemon.home,
    })) as unknown as Json,
  ).find(([one]) => one === id);
  return found === undefined ? null : [found[1], found[2]];
};

type GateChange = {
  readonly id: "gate.safety";
  readonly value: "yolo" | "reviewing";
  readonly was: Json;
};

const gateFlipped = async (daemon: Builders): Promise<GateChange> => {
  const now = await homeHolds(daemon, "gate.safety");
  return {
    id: "gate.safety",
    value: now?.[0] === "yolo" ? "reviewing" : "yolo",
    was: now?.[1] === true ? now[0] : null,
  };
};
const LANDING = { id: "pr.landNeedsApproval", value: false, was: null };

const reachesNamed = (role: string, job: string): Answer =>
  refused(
    "denied",
    `Model defaults: the change reaches what ${role} runs on, and ${job} keeps that role's models and accounts, not this garden. Change only the pools that serve the roles this garden keeps. Nothing was changed.`,
  );

const reachesGeneral = (role: string, job: string): Answer =>
  refused(
    "denied",
    `Model defaults: the change reaches what ${role} runs on, through a pool that serves every role with none of its own, and ${job} keeps that role's models and accounts, not this garden. Give ${role} its own pool first, which the Tendy keeping ${job} or the person does, then change this one. Nothing was changed.`,
  );

const notThisGardens = (label: string): string =>
  `${label} is not this garden's to change: it keeps only Home's settings for Safety and permissions, and the Settings page or Home's Tendy changes this one, so nothing was changed`;

describe("who hears of a proposal beside the Tendy that made it", () => {
  const lettersOf = async (
    daemon: Builders,
    tendy: TendyId,
  ): Promise<readonly string[]> =>
    (await rowsOf(daemon, tendy)).flatMap((row) =>
      // Tend also reminds a Tendy whose turn left no result, whenever that turn ends.
      row.kind === "mail" &&
      row.from.kind === "tend" &&
      !row.words.startsWith("Your turn ended")
        ? [row.words]
        : [],
    );

  const mails = (daemon: Builders, body: string): Promise<Answer> =>
    rpcAnswer(daemon, "tools.call", tendyToken(daemon, 0), {
      call: "messages.mail",
      input: { to: "Safety and permissions", body },
    });

  test("a Tendy mails a keeper by its name, and it and Home's Tendy are each told once that the set waits and where, and once that the person saved it", async () => {
    const { daemon, safety, safetyCall } = await keptCallers();
    // Tend may remind the Builder of its result first, and that takes a turn too.
    for (const _ of [daemon.builder, safety])
      daemon.program.play([{ kind: "say", text: "on it" }, { kind: "pause" }]);
    const mailed = await mails(daemon, "Please propose gate.safety.");
    await toldOf(daemon, safety, "on it");
    const set = { garden: "home", changes: [await gateFlipped(daemon)] };
    await safetyCall("settings.change", set);
    const followers = [daemon.builder, daemon.home];
    await answerCard(daemon, safety, [SETTINGS_SAVE]);
    const letters = await until(
      async () => {
        daemon.program.carryOn();
        return Promise.all(followers.map((one) => lettersOf(daemon, one)));
      },
      (seen) =>
        seen.every((each) =>
          each.some((one) => one.startsWith("The person saved")),
        ),
    );
    await daemon.stop();
    const expected = [
      proposedWords(
        "Safety and permissions",
        "Change 1 setting in Home: Safety",
        "Home",
        false,
      ),
      savedWords("Safety and permissions", "Change 1 setting in Home: Safety", {
        altered: false,
        unkept: [],
      }),
    ];
    expect([mailed, letters]).toEqual([
      done("mailed", safety),
      [expected, expected],
    ]);
  });

  test("a keeper whose turn ends with nothing proposed leaves the Tendy that asked told so, once", async () => {
    const { daemon } = await keptCallers();
    for (const _ of [daemon.builder, "Safety and permissions"])
      daemon.program.play([{ kind: "say", text: "I will not" }]);
    await mails(daemon, "Propose the gate.");
    await toldOf(
      daemon,
      daemon.builder,
      "Safety and permissions ended its turn",
    );
    const letters = await lettersOf(daemon, daemon.builder);
    const builder = (await linesOf(daemon)).find(
      (one) => one.id === daemon.builder,
    );
    await daemon.stop();
    expect(letters).toEqual([
      `Safety and permissions ended its turn and proposed no settings for ${builder?.name}, so no card waits for the person.`,
    ]);
  });
});

describe("what a keeper is launched with", () => {
  test("each job's Tendy holds the opening and its own job's skill and no other job's, and the Settings garden's Tendy holds the opening alone", async () => {
    const { daemon } = await homeCallerOn(
      await realRolesCode(),
      fakeSecretStore(),
    );
    try {
      const kept = (await linesOf(daemon)).filter(
        (one) => one.kept.kind !== "none",
      );
      const seen: (readonly [KeptGarden, readonly string[]])[] = [];
      for (const garden of kept) {
        await callerIn(daemon, garden.id);
        seen.push([
          garden.kept as KeptGarden,
          daemon.program
            .launches()
            .at(-1)!
            .skills.map((skill) => String(skill.name)),
        ]);
      }
      const opening = seen[0]![1];
      expect([opening.includes("role"), seen]).toEqual([
        true,
        [
          [{ kind: "settings" }, opening],
          ...TEND_JOB_IDS.map(
            (job): readonly [KeptGarden, readonly string[]] => [
              { kind: "job", job: tendJobId(job) },
              [...opening, JOB_SKILLS[job].name],
            ],
          ),
        ],
      ]);
    } finally {
      await daemon.stop();
    }
  });
});

describe("what each job's garden reaches at Home", () => {
  test("each job's Tendy reads exactly the settings of its job and is refused another job's in words; Safety holds the reviewer's picks and reads Fallbacks, and Programs and models every other role's", async () => {
    const { daemon } = await homeCallerOn(
      await realRolesCode(),
      fakeSecretStore(),
    );
    try {
      const listed = settingsIn(
        (await rpc(daemon, "settings.list", daemon.app, {})).body,
      );
      const lines = await linesOf(daemon);
      const gardenOf = (job: TendJob): TendyId =>
        lines.find(
          (one) => one.kept.kind === "job" && one.kept.job === tendJobId(job),
        )!.id;
      const settings = lines.find((one) => one.kept.kind === "settings")!;
      const every = await heldAtHome(
        await callerIn(daemon, settings.id),
        listed,
      );
      const seen: (readonly [HeldAtHome, Answer])[] = [];
      const refusals: Answer[] = [];
      for (const job of TEND_JOB_IDS) {
        const keeper = await callerIn(daemon, gardenOf(job));
        const other = listed.find(
          (one) =>
            one.job.id !== tendJobId(job) &&
            one.setting.control.kind !== "secret" &&
            every.settings.includes(String(one.setting.id)),
        )!;
        seen.push([
          await heldAtHome(keeper, listed),
          await keeper("settings.change", {
            garden: "home",
            changes: [{ id: other.setting.id, value: true, was: null }],
          }),
        ]);
        refusals.push(
          refused(
            "denied",
            `${other.setting.label} is not this garden's to change: it keeps only Home's settings for ${SETTINGS_TOPICS[job]}, and the Settings page or Home's Tendy changes this one, so nothing was changed`,
          ),
        );
      }
      const ofJob = (job: TendJob): readonly string[] =>
        every.settings.filter(
          (id) =>
            listed.find((one) => String(one.setting.id) === id)?.job.id ===
            tendJobId(job),
        );
      const picks = (job: TendJob): readonly string[] =>
        job === "safety"
          ? ["safety-reviewer"]
          : job === "models"
            ? every.picks.filter((role) => role !== "safety-reviewer")
            : [];
      const settingsOf = (job: TendJob): readonly string[] =>
        job === "safety"
          ? [...ofJob(job), "models.ladders"].sort()
          : ofJob(job);
      expect(seen).toEqual(
        TEND_JOB_IDS.map((job, at) => [
          { settings: settingsOf(job), picks: picks(job) },
          refusals[at]!,
        ]),
      );
      expect(every.picks).toContain("safety-reviewer");
      expect(every.picks.length).toBeGreaterThan(1);
    } finally {
      await daemon.stop();
    }
  });
});

describe("what a garden Tend keeps for Settings reaches at Home", () => {
  test("Safety's Tendy reads Home's Safety and what Safety's reviewer runs on, and a read with no search lists only those and what each machine offers", async () => {
    const { daemon, safetyCall } = await keptCallers();
    const [whole, gate, rules, reviewer, landing] = await Promise.all([
      safetyCall("settings.read", { garden: "home", find: null }),
      safetyCall("settings.read", { garden: "home", find: "gate.safety" }),
      safetyCall("settings.read", {
        garden: "home",
        find: "safety-rules.rules",
      }),
      safetyCall("settings.read", {
        garden: "home",
        find: "roles.safety-reviewer.models",
      }),
      safetyCall("settings.read", {
        garden: "home",
        find: "pr.landNeedsApproval",
      }),
    ]);
    await daemon.stop();
    const sections =
      whole.kind === "done" ? (whole.done.sections as Sections) : [];
    const idsIn = (section: string): readonly string[] =>
      sections
        .filter((one) => one.section === section)
        .flatMap((one) => one.items.map((item) => item.id));
    const firstOf = (answer: Answer, under: string): Json =>
      answer.kind === "done"
        ? ((answer.done[under] as readonly { readonly id?: Json }[])[0]?.id ??
          null)
        : answer;
    expect([
      sections.map((one) => one.section),
      idsIn("Safety and permissions").filter(
        (id) => id !== "gate.safety" && !id.startsWith("safety-rules."),
      ),
      idsIn("Safety and permissions").includes("safety-rules.rules"),
      idsIn("Programs and models").filter((id) => id.startsWith("roles.")),
      firstOf(gate, "settings"),
      firstOf(rules, "settings"),
      reviewer.kind === "done"
        ? JSON.stringify(reviewer.done.runs).includes("safety-reviewer")
        : reviewer,
      landing,
    ]).toEqual([
      ["Safety and permissions", "Programs and models"],
      [],
      true,
      ["roles.safety-reviewer.models", "roles.safety-reviewer.accounts"],
      "gate.safety",
      "safety-rules.rules",
      true,
      doneAll({
        garden: "Home",
        find: "pr.landNeedsApproval",
        none: 'no setting of Home matches "pr.landNeedsApproval": nothing here is about it',
      }),
    ]);
  });

  test("Safety's Tendy proposes Home's Safety as a set that waits for the person: Drop writes nothing, and Save writes it at Home and answers the Tendy", async () => {
    const { daemon, safety, safetyCall } = await keptCallers();
    const before = await homeHolds(daemon, "gate.safety");
    const gate = await gateFlipped(daemon);
    const set = { garden: "home", changes: [gate] };
    const proposed = await safetyCall("settings.change", set);
    const card = await settingsCard(daemon, safety);
    const waiting = await homeHolds(daemon, "gate.safety");
    await answerCard(daemon, safety, ["Drop"]);
    const dropped = await homeHolds(daemon, "gate.safety");
    await safetyCall("settings.change", set);
    const saved = await answerCard(daemon, safety, [SETTINGS_SAVE]);
    const written = await until(
      () => homeHolds(daemon, "gate.safety"),
      (seen) => seen?.[1] === true,
    );
    const told = await toldOf(
      daemon,
      safety,
      "Change 1 setting in Home → Save",
    );
    await daemon.stop();
    expect([
      proposed,
      card.words[0],
      card.presses.map((one) => one.label),
      waiting,
      dropped,
      saved.kind,
      written,
      told.length > 0,
    ]).toEqual([
      done("proposed", SETTINGS_PROPOSED),
      "Change 1 setting in Home",
      [SETTINGS_SAVE, "Drop"],
      before,
      before,
      "done",
      [gate.value, true],
      true,
    ]);
  });

  test("Safety's Tendy is refused, in words, a setting of another job at Home, a set that mixes one in, a secret of Home's, and any setting of a project garden, and nothing waits", async () => {
    const { daemon, call, safety, safetyCall } = await keptCallers();
    const shed = startedBy(
      await call("garden.start", {
        role: "gardener",
        parent: daemon.home,
        name: "Shed",
        brief: "Keep the shed.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
      }),
    )!;
    const other = await safetyCall("settings.change", {
      garden: "home",
      changes: [LANDING],
    });
    const mixed = await safetyCall("settings.change", {
      garden: "home",
      changes: [await gateFlipped(daemon), LANDING],
    });
    const project = await safetyCall("settings.change", {
      garden: shed,
      changes: [await gateFlipped(daemon)],
    });
    const projectRead = await safetyCall("settings.read", {
      garden: shed,
      find: null,
    });
    const secret = await safetyCall("secrets.ask", {
      garden: "home",
      ids: ["meetings.fireflies.key"],
    });
    const card = await settingsCard(daemon, safety);
    await daemon.stop();
    const label = "A pull request lands only with an approval at its head";
    expect([other, mixed, secret, project, projectRead, card.words]).toEqual([
      refused("denied", notThisGardens(label)),
      refused("denied", notThisGardens(label)),
      refused(
        "denied",
        "Fireflies API key is not this garden's to ask for: it keeps only Home's settings for Safety and permissions, and the Settings page or Home's Tendy changes this one, so nothing was asked",
      ),
      refused(
        "denied",
        "You keep settings for Home. Nothing was changed in Shed. Use garden home.",
      ),
      refused(
        "denied",
        "You keep settings for Home. Nothing was read in Shed. Use garden home.",
      ),
      [],
    ]);
  });

  test("a keeper cannot widen its reach by naming its own garden instead of Home", async () => {
    const { daemon, settings, safety, safetyCall } = await keptCallers();
    try {
      const settingsCall = await callerIn(daemon, settings);
      const answers = [
        await safetyCall("settings.read", { garden: safety, find: null }),
        await safetyCall("settings.change", {
          garden: safety,
          changes: [LANDING],
        }),
        await safetyCall("secrets.ask", {
          garden: safety,
          ids: ["meetings.fireflies.key"],
        }),
        await settingsCall("settings.read", { garden: settings, find: null }),
        await settingsCall("settings.read", { garden: safety, find: null }),
      ];
      expect(
        answers.map((a) =>
          a.kind === "refused" ? a.refusal.kind.kind : a.kind,
        ),
      ).toEqual(Array(answers.length).fill("denied"));
      expect((await settingsCard(daemon, safety)).words).toEqual([]);
    } finally {
      await daemon.stop();
    }
  });

  test("the Settings garden's Tendy proposes a setting of any job at Home, and it waits for the person", async () => {
    const { daemon, settings } = await keptCallers();
    const settingsCall = await callerIn(daemon, settings);
    const proposed = await settingsCall("settings.change", {
      garden: "home",
      changes: [LANDING, await gateFlipped(daemon)],
    });
    const card = await settingsCard(daemon, settings);
    await daemon.stop();
    expect([proposed, card.words[0]]).toEqual([
      done("proposed", SETTINGS_PROPOSED),
      "Change 2 settings in Home",
    ]);
  });

  test("Safety's Tendy is refused another role's run part, emptying Fallbacks other roles run on and a setting nothing declares, and a search that finds only other jobs' settings, or one of a toolkit no role carries, says nothing here matches", async () => {
    const { daemon, safety, safetyCall } = await keptCallers();
    const propose = (id: string, value: Json) =>
      safetyCall("settings.change", {
        garden: "home",
        changes: [{ id, value, was: null }],
      });
    const gardener = await propose("roles.gardener.models", [
      { model: null, effort: null },
    ]);
    const fallbacks = await propose("models.ladders", []);
    const undeclared = await propose("no.such", true);
    const [pull, uncarried] = await Promise.all([
      safetyCall("settings.read", { garden: "home", find: "pull request" }),
      safetyCall("settings.read", {
        garden: "home",
        find: "databases.checkout",
      }),
    ]);
    const card = await settingsCard(daemon, safety);
    await daemon.stop();
    const none = (find: string) =>
      doneAll({
        garden: "Home",
        find,
        none: `no setting of Home matches "${find}": nothing here is about it`,
      });
    expect([
      gardener,
      fallbacks,
      undeclared,
      pull,
      uncarried,
      card.words,
    ]).toEqual([
      refused("denied", notThisGardens("roles.gardener.models")),
      reachesGeneral("Agent", "Programs and models"),
      refused("denied", notThisGardens("no.such")),
      none("pull request"),
      none("databases.checkout"),
      [],
    ]);
  });

  test("Safety's Tendy withdraws only its own waiting set: Home's Tendy's set still waits", async () => {
    const { daemon, call, safety, safetyCall } = await keptCallers();
    await safetyCall("settings.change", {
      garden: "home",
      changes: [await gateFlipped(daemon)],
    });
    await call("settings.change", { garden: "home", changes: [LANDING] });
    const withdrawn = await safetyCall("settings.withdraw", {});
    const again = await safetyCall("settings.withdraw", {});
    const [own, home] = [
      await settingsCard(daemon, safety),
      await settingsCard(daemon, daemon.home),
    ];
    await daemon.stop();
    expect([withdrawn, again, own.words, home.words[0]]).toEqual([
      done("withdrawn", SETTINGS_WITHDRAWN("Home")),
      refused("gone", NO_SET_WAITS),
      [],
      "Change 1 setting in Home",
    ]);
  });

  test("Safety's Tendy proposes what Safety's reviewer runs on: after Save the reviewer runs on it at Home, and every other role runs as before", async () => {
    const { daemon, call, safety, safetyCall } = await keptCallers();
    const accountsOf = async (role: string): Promise<Json> => {
      const read = await call("settings.read", {
        garden: "home",
        find: `roles.${role}.accounts`,
      });
      return read.kind === "done"
        ? (
            read.done.runs as readonly {
              readonly accounts: { readonly now: Json };
            }[]
          )[0]!.accounts.now
        : read;
    };
    const roles = ["safety-reviewer", "builder", "gardener", "reviewer"];
    const before = await Promise.all(roles.map(accountsOf));
    const only = [{ program: "stand-in", account: { kind: "own" } }];
    const proposed = await safetyCall("settings.change", {
      garden: "home",
      changes: [
        { id: "roles.safety-reviewer.accounts", value: only, was: before[0]! },
      ],
    });
    const saved = await answerCard(daemon, safety, [SETTINGS_SAVE]);
    const after = await Promise.all(roles.map(accountsOf));
    await daemon.stop();
    expect([proposed, saved.kind, after]).toEqual([
      done("proposed", SETTINGS_PROPOSED),
      "done",
      [only, ...before.slice(1)],
    ]);
    expect(before[0]).not.toEqual(only);
  });

  test("a job's Tendy changes in Fallbacks only what serves the roles its job keeps: the rest is refused whole, in words naming the role and the job keeping it", async () => {
    const { daemon, safety, safetyCall } = await keptCallers();
    const lines = await linesOf(daemon);
    const models = lines.find(
      (one) => one.kept.kind === "job" && one.kept.job === tendJobId("models"),
    )!.id;
    const modelsCall = await callerIn(daemon, models);
    const stored = settingsIn(
      (await rpc(daemon, "settings.list", daemon.app, {})).body,
    ).find((one) => String(one.setting.id) === "models.ladders")!.setting
      .value as readonly Json[];
    const general = stored.find(
      (one) => (one as { readonly kind: string }).kind === "models",
    )! as { readonly [key: string]: Json };
    const servingOnly = (role: string): Json => ({
      ...general,
      name: role,
      applies: { kind: "roles", roles: [role] },
    });
    const propose = (
      call: typeof safetyCall,
      value: readonly Json[],
    ): Promise<Answer> =>
      call("settings.change", {
        garden: "home",
        changes: [{ id: "models.ladders", value, was: stored }],
      });
    const answers = [
      await propose(modelsCall, [...stored, servingOnly("safety-reviewer")]),
      await propose(
        modelsCall,
        stored.filter((one) => one !== general),
      ),
      await propose(safetyCall, [...stored, servingOnly("builder")]),
      await propose(modelsCall, [...stored, servingOnly("builder")]),
      await propose(safetyCall, [...stored, servingOnly("safety-reviewer")]),
    ];
    const cards = [
      (await settingsCard(daemon, models)).words[0],
      (await settingsCard(daemon, safety)).words[0],
    ];
    await daemon.stop();
    expect([answers, cards]).toEqual([
      [
        reachesNamed("Safety reviewer", "Safety and permissions"),
        reachesGeneral("Safety reviewer", "Safety and permissions"),
        reachesNamed("Builder", "Programs and models"),
        done("proposed", SETTINGS_PROPOSED),
        done("proposed", SETTINGS_PROPOSED),
      ],
      ["Change 1 setting in Home", "Change 1 setting in Home"],
    ]);
  });

  test("in Fallbacks a job's Tendy changes freely what names only its own roles, and a general pool only for the part each other job's role has its own pool for", async () => {
    const { daemon, safetyCall } = await keptCallers();
    const lines = await linesOf(daemon);
    const modelsCall = await callerIn(
      daemon,
      lines.find(
        (one) =>
          one.kept.kind === "job" && one.kept.job === tendJobId("models"),
      )!.id,
    );
    const listedLadders = async (): Promise<readonly Json[]> =>
      settingsIn(
        (await rpc(daemon, "settings.list", daemon.app, {})).body,
      ).find((one) => String(one.setting.id) === "models.ladders")!.setting
        .value as readonly Json[];
    type Map = { readonly [key: string]: Json };
    const first = await listedLadders();
    const generalOf = (kind: string): Map =>
      first.find((one) => (one as Map).kind === kind)! as Map;
    const servingOnly = (role: string): Map => ({
      ...generalOf("models"),
      name: role,
      applies: { kind: "roles", roles: [role] },
    });
    const moved = (map: Map): Map => ({
      ...map,
      name: `${String(map.name)} 2`,
    });
    const builder = servingOnly("builder");
    const reviewer = servingOnly("safety-reviewer");
    const written = await rpcAnswer(daemon, "settings.change", daemon.app, {
      garden: "home",
      changes: [
        {
          id: "models.ladders",
          value: [...first, builder, reviewer],
          was: first,
        },
      ],
    });
    const stored = await listedLadders();
    const swapped = (from: Map, to: Map): readonly Json[] =>
      stored.map((one) => (sameJson(one, from) ? to : one));
    const propose = async (
      call: typeof safetyCall,
      value: readonly Json[],
    ): Promise<Answer> => {
      const answer = await call("settings.change", {
        garden: "home",
        changes: [{ id: "models.ladders", value, was: stored }],
      });
      return answer.kind === "done" ? done("proposed", "") : answer;
    };
    const accounts = generalOf("accounts");
    const models = generalOf("models");
    const proposed = done("proposed", "");
    const cases: readonly (readonly [string, Answer, Answer])[] = [
      [
        "Programs and models changes a map naming only Builder",
        await propose(modelsCall, swapped(builder, moved(builder))),
        proposed,
      ],
      [
        "Programs and models adds a map naming only Gardener",
        await propose(modelsCall, [...stored, servingOnly("gardener")]),
        proposed,
      ],
      [
        "Programs and models changes the general models map, the reviewer having models of its own",
        await propose(modelsCall, swapped(models, moved(models))),
        proposed,
      ],
      [
        "Programs and models changes the general accounts map, the reviewer having no accounts of its own",
        await propose(modelsCall, swapped(accounts, moved(accounts))),
        reachesGeneral("Safety reviewer", "Safety and permissions"),
      ],
      [
        "Programs and models removes the general accounts map",
        await propose(
          modelsCall,
          stored.filter((one) => !sameJson(one, accounts)),
        ),
        reachesGeneral("Safety reviewer", "Safety and permissions"),
      ],
      [
        "Programs and models changes the reviewer's own map",
        await propose(modelsCall, swapped(reviewer, moved(reviewer))),
        reachesNamed("Safety reviewer", "Safety and permissions"),
      ],
      [
        "Safety changes the reviewer's own map",
        await propose(safetyCall, swapped(reviewer, moved(reviewer))),
        proposed,
      ],
      [
        "Safety changes a map naming only Builder",
        await propose(safetyCall, swapped(builder, moved(builder))),
        reachesNamed("Builder", "Programs and models"),
      ],
    ];
    await daemon.stop();
    expect([written.kind, stored.length]).toEqual(["done", first.length + 2]);
    expect(cases.map(([what, answer]) => [what, answer])).toEqual(
      cases.map(([what, , want]) => [what, want]),
    );
  });

  test("a project Gardener is still refused at Home, and Home's Tendy still reads and proposes every job there", async () => {
    const { daemon, call } = await keptCallers();
    const shed = startedBy(
      await call("garden.start", {
        role: "gardener",
        parent: daemon.home,
        name: "Shed",
        brief: "Keep the shed.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
      }),
    )!;
    const shedCall = await callerIn(daemon, shed);
    const gardener = await shedCall("settings.change", {
      garden: "home",
      changes: [await gateFlipped(daemon)],
    });
    const [gate, landing] = await Promise.all([
      call("settings.read", { garden: "home", find: "gate.safety" }),
      call("settings.read", { garden: "home", find: "pr.landNeedsApproval" }),
    ]);
    const proposed = await call("settings.change", {
      garden: "home",
      changes: [LANDING, await gateFlipped(daemon)],
    });
    await daemon.stop();
    expect([
      gardener,
      gate.kind === "done" ? "settings" in gate.done : gate,
      landing.kind === "done" ? "settings" in landing.done : landing,
      proposed,
    ]).toEqual([
      refused(
        "denied",
        "Home is not your garden nor one inside it: its settings are changed by the Tendy heading it or one above, so nothing was changed",
      ),
      true,
      true,
      done("proposed", SETTINGS_PROPOSED),
    ]);
  });
});

const troubleWords = async (daemon: Daemon): Promise<readonly string[]> =>
  (
    (await rpc(daemon, "daemon.report", daemon.app, { machine: "local" }))
      .body as { readonly groups: readonly { readonly words: string }[] }
  ).groups.map((group) => group.words);

describe("when Tend cannot plant the gardens it keeps for Settings", () => {
  test("a code folder without their role is reported in Health in words, and once the folder holds it again they are planted without a restart", async () => {
    const code = await realRolesCode();
    const aside = `${await scratch()}/settings-keeper`;
    await rename(`${code}/roles/settings-keeper`, aside);
    const daemon = await buildersOn(await scratch(), NONE, code);
    const said = await troubleWords(daemon);
    await rename(aside, `${code}/roles/settings-keeper`);
    daemon.clock.advance(BEAT_MS);
    const planted = await until(
      async () => shapeOf(homeNamed(await linesOf(daemon))),
      (seen) => seen.length === PLANTED.length,
    );
    await daemon.stop();
    expect([said.includes(UNPLANTED_WORDS), planted]).toEqual([true, PLANTED]);
  });
});
