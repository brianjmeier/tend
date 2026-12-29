import {
  callerOf,
  getTendy,
  githubProjectAt,
  doneAll,
  isListed,
  isRecord,
  json,
  list,
  refused,
  tendyAbove,
  text,
  valueOf,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
  type RosterEntry,
} from "tend";

import {
  alreadyWorksWords,
  endedWhy,
  NOT_FROM_A_TENDY,
  nothingToTakeDownWords,
  setUpBrief,
  setUpWords,
  waitsOnCardWords,
} from "./words";

import { ownerOf } from "./ownership";

export type Choice = { readonly value: string; readonly words: string };

export type SetUp = {
  readonly machine: string;
  readonly repository: string;
  readonly guardians: string;
};

type Fields = { readonly [field: string]: Json };

type Read<T> =
  | { readonly kind: "read"; readonly value: T }
  | { readonly kind: "refused"; readonly answer: Answer };

type Setting = { readonly id: string; readonly now: Json; readonly here: Json };

export const REVIEW_CARRIES = [
  { role: "reviewer", toolkit: "review-approval", name: "Review approval" },
] as const;

const CARRIED = [
  ...["reviewers", "pr", "github"].map((toolkit) => ({
    role: "gardener",
    toolkit,
  })),
  ...REVIEW_CARRIES.map(({ role, toolkit }) => ({ role, toolkit })),
];

const BOARD = [
  { role: "gardener", component: "reviewers.desk" },
  { role: "reviewer", component: "reviewers.review" },
];

export const gardenOf = (repository: string): string =>
  `${repository
    .replace(/\/+$/, "")
    .split("/")
    .at(-1)!
    .replace(/\.git$/, "")} reviews`;

const recordsIn = (answer: Answer, field: string): Read<readonly Fields[]> => {
  const read = valueOf(answer, field, list(json));
  return read.kind === "value"
    ? {
        kind: "read",
        value: read.value.filter((one): one is Fields => isRecord(one)),
      }
    : { kind: "refused", answer: read };
};

const heldOf = (machine: Fields) =>
  machine.kind === "answers" && Array.isArray(machine.held)
    ? machine.held.filter((held): held is string => typeof held === "string")
    : [];

const existingOwner = async (tend: Tend, machine: Json, address: string) => {
  if (machine !== tend.machine) return null;
  const project = await githubProjectAt(tend.world, address, tend.signal);
  if (!project || project === "delayed") return null;
  const owner = await ownerOf(tend, `${project.owner}/${project.name}`);
  return owner ? getTendy(tend.roster(), owner.id) : null;
};

export const choicesOf = async (
  tend: Tend,
  guardians: readonly Choice[],
): Promise<Answer> => {
  const machines = recordsIn(
    await tend.call("garden.machines", {}),
    "machines",
  );
  if (machines.kind === "refused") return machines.answer;
  const repositories = await Promise.all(
    machines.value.flatMap((machine) =>
      heldOf(machine).map(async (repository) => ({
        machine: machine.machine ?? null,
        machineName: machine.name ?? null,
        repository,
        garden:
          (await existingOwner(tend, machine.machine ?? null, repository))
            ?.name ?? gardenOf(repository),
      })),
    ),
  );
  return doneAll({ repositories, guardians });
};

const gardenIdOf = (tend: Tend, me: TendyId, name: string): TendyId | null =>
  tend
    .roster()
    .entries.find(
      (one) => isListed(one) && one.name === name && tendyAbove(one) === me,
    )?.id ?? null;

const gardenFor = async (
  tend: Tend,
  me: TendyId,
  asked: SetUp,
): Promise<Read<string>> => {
  const name = gardenOf(asked.repository);
  const found = gardenIdOf(tend, me, name);
  if (found !== null) {
    if (getTendy(tend.roster(), found)?.machine !== asked.machine)
      return {
        kind: "refused",
        answer: refused(
          "invalid",
          `${name} is on a different machine. Its settings were not changed.`,
        ),
      };
    return { kind: "read", value: found };
  }
  const started = valueOf(
    await tend.call("garden.start", {
      role: "gardener",
      parent: me,
      name,
      brief: setUpBrief(asked.repository),
      machine: asked.machine,
      route: null,
      works: { kind: "repository", repository: asked.repository },
      once: null,
    }),
    "started",
    text,
  );
  return started.kind === "value"
    ? { kind: "read", value: started.value }
    : { kind: "refused", answer: started };
};

const READ = [
  "repository",
  "roles.carry",
  "roles.board",
  "listeners",
  "reviewers.watch",
  "reviewers.guardians",
];

export const settingIn = async (
  tend: Tend,
  garden: string,
  id: string,
): Promise<Read<readonly Setting[]>> => {
  const answer = await tend.call("settings.read", { garden, find: id });
  if (answer.kind === "done" && !("settings" in answer.done))
    return { kind: "read", value: [] };
  const read = recordsIn(answer, "settings");
  return read.kind === "refused"
    ? read
    : {
        kind: "read",
        value: read.value
          .filter((one) => one.id === id)
          .map((one) => ({ id, now: one.now ?? null, here: one.here ?? null })),
      };
};

export const watchSetting = async (
  tend: Tend,
  garden: string,
  id: string,
): Promise<Setting> => {
  const read = await settingIn(tend, garden, id);
  if (read.kind === "refused")
    throw new Error(
      read.answer.kind === "refused"
        ? read.answer.refusal.why
        : `Could not read ${id} in this garden`,
    );
  const setting = read.value.find((one) => one.id === id);
  if (setting === undefined)
    throw new Error(`No setting named ${id} in this garden`);
  return setting;
};

const settingsIn = async (
  tend: Tend,
  garden: string,
): Promise<Read<readonly Setting[]>> => {
  const settings: Setting[] = [];
  for (const id of READ) {
    const read = await settingIn(tend, garden, id);
    if (read.kind === "refused") return read;
    settings.push(...read.value);
  }
  return { kind: "read", value: settings };
};

const same = (one: Json, other: Json): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

const rowsOf = (held: Json): readonly Json[] =>
  Array.isArray(held) ? held : [];

const changesOf = (
  settings: readonly Setting[],
  guardians: string,
  existing: RosterEntry | null,
): readonly Json[] => {
  const at = (id: string): Setting =>
    settings.find((one) => one.id === id) ?? { id, now: null, here: null };
  const lists = [
    { id: "roles.carry", wanted: CARRIED },
    { id: "roles.board", wanted: BOARD },
  ].flatMap(({ id, wanted }) => {
    const setting = at(id);
    const missing = wanted.flatMap((one) => {
      const row =
        existing && one.role === "gardener"
          ? { ...one, role: existing.role }
          : one;
      if (
        existing &&
        "component" in row &&
        ((existing.parent === null && one.role === "gardener") ||
          rowsOf(setting.now).some(
            (kept) => isRecord(kept) && kept.role === row.role,
          ))
      )
        return [];
      return rowsOf(setting.now).some((kept) => same(kept, row)) ? [] : [row];
    });
    return missing.length === 0
      ? []
      : [
          {
            id,
            value: [...rowsOf(setting.here), ...missing],
            was: setting.here,
          },
        ];
  });
  if (existing) return lists;
  const values = [
    { id: "listeners", value: "on" },
    { id: "reviewers.watch", value: true },
    { id: "reviewers.guardians", value: guardians },
  ].flatMap(({ id, value }) => {
    const setting = at(id);
    return same(id === "reviewers.watch" ? setting.here : setting.now, value)
      ? []
      : [{ id, value, was: setting.here }];
  });
  return [...lists, ...values];
};

const repositoryChosen = async (
  tend: Tend,
  garden: string,
  settings: readonly Setting[],
  repository: string,
): Promise<Answer | null> => {
  const here = settings.find((one) => one.id === "repository")?.here ?? null;
  if (here === repository) return null;
  if (here !== null)
    return refused(
      "invalid",
      alreadyWorksWords(gardenOf(repository), String(here), repository),
    );
  const chosen = await tend.call("garden.chooseRepository", {
    garden,
    repository,
  });
  return chosen.kind === "done" ? null : chosen;
};

export const setUpOf = async (tend: Tend, asked: SetUp): Promise<Answer> => {
  const me = callerOf(tend);
  if (me === null) return refused("denied", NOT_FROM_A_TENDY);
  if (asked.repository.startsWith("/") && asked.machine === tend.machine) {
    const machines = recordsIn(
      await tend.call("garden.machines", {}),
      "machines",
    );
    if (machines.kind === "refused") return machines.answer;
    if (
      !machines.value.some(
        (one) =>
          one.machine === asked.machine &&
          heldOf(one).includes(asked.repository),
      )
    )
      return refused("invalid", "Choose a repository this machine holds.");
  }
  const existing = await existingOwner(tend, asked.machine, asked.repository);
  const name = existing?.name ?? gardenOf(asked.repository);
  const garden = existing
    ? { kind: "read" as const, value: existing.id }
    : await gardenFor(tend, me, asked);
  if (garden.kind === "refused") return garden.answer;
  const settings = await settingsIn(tend, garden.value);
  if (settings.kind === "refused") return settings.answer;
  if (!existing) {
    const chose = await repositoryChosen(
      tend,
      garden.value,
      settings.value,
      asked.repository,
    );
    if (chose !== null) return chose;
  }
  const changes = changesOf(settings.value, asked.guardians, existing);
  if (changes.length === 0)
    return doneAll({ setUp: name, says: setUpWords(name) });
  const proposed = await tend.call("settings.change", {
    garden: garden.value,
    changes: [...changes],
  });
  return proposed.kind === "done"
    ? doneAll({
        proposed: name,
        says: existing
          ? `Save the missing review tools and boards in ${name}. The repository and review permissions stay as they are.`
          : waitsOnCardWords(name),
      })
    : proposed;
};

export const tearDownOf = async (
  tend: Tend,
  repository: string,
): Promise<Answer> => {
  const me = callerOf(tend);
  if (me === null) return refused("denied", NOT_FROM_A_TENDY);
  const name = gardenOf(repository);
  const found = gardenIdOf(tend, me, name);
  if (found === null)
    return doneAll({ tornDown: name, says: nothingToTakeDownWords(name) });
  const read = await settingIn(tend, found, "repository");
  if (read.kind === "refused") return read.answer;
  if (read.value[0]?.here !== repository)
    return refused(
      "invalid",
      `${name} has a different repository. Nothing was ended.`,
    );
  return tend.call("garden.end", {
    of: found,
    why: endedWhy(repository),
  });
};
