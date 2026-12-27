import {
  CARD_STEP_X,
  credentialWords,
  isFallbackPool,
  isMapOfAKind,
  isRecord,
  LadderName,
  matchModelOffer,
  ModelId,
  modelOfTarget,
  RoleId,
  sameCredential,
  type FallbackPool,
  type Json,
  type ModelsMap,
  type ModelStep,
  type ModelTarget,
  type Pickable,
  type PickedCredential,
  type ProgramName,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { Route } from "../../../../packages/programs/src/index";
import type {
  AccountsMap,
  FallbackItem,
  NextStart,
  Serving,
} from "../models/index";
import type { Critical } from "../../../../packages/tend/src/declare";
import { laddersIn, poolsIn } from "../models/ladders";
import type { Read } from "../serve/index";
import type { Offer } from "./change";

export type RunPart = "models" | "accounts";

export type RunDecl = {
  readonly part: RunPart;
  readonly critical: Critical;
};

export const ROLE_MODELS: RunDecl = {
  part: "models",
  critical: {
    why: "it changes what the role runs on and what it spends",
    runs: "never",
  },
};

export const ROLE_ACCOUNTS: RunDecl = {
  part: "accounts",
  critical: {
    why: "it spends your seats and names your accounts",
    runs: "never",
  },
};

const DECLS: readonly RunDecl[] = [ROLE_MODELS, ROLE_ACCOUNTS];

export type Picks =
  | { readonly kind: "read"; readonly picks: Pickable }
  | { readonly kind: "unanswered"; readonly why: string };

const unansweredWords = (machine: string): string =>
  `${machine} gave no answer: nothing is offered from ${machine} until it answers`;

export const picksRead = (machine: string, read: Read<Pickable>): Picks => {
  if (read.kind === "read") return { kind: "read", picks: read.answer };
  return {
    kind: "unanswered",
    why:
      read.kind === "waits"
        ? unansweredWords(machine)
        : `nothing is offered from ${machine} until it answers: ${read.why}`,
  };
};

export type RunsOptions = {
  readonly roles: () => readonly Offer[];
  readonly served: (
    garden: TendyId,
    role: RoleId,
    items: readonly FallbackItem[],
  ) => Serving;
  readonly nextStart: (
    garden: TendyId,
    role: RoleId,
    items: readonly FallbackItem[],
  ) => NextStart;
  readonly maps: (garden: TendyId) => readonly FallbackItem[];
  readonly own: (garden: TendyId) => readonly Json[];
  readonly around: (garden: TendyId) => readonly TendyId[];
  readonly named: (garden: TendyId) => string;
  readonly programs: (
    garden: TendyId,
  ) => readonly { readonly name: ProgramName; readonly machine: string }[];
  readonly here: string;
  readonly picks: (garden: TendyId, machine: string) => Promise<Picks>;
};

export type Offered = { readonly machine: string; readonly picks: Picks };

export type RunChange = {
  readonly role: RoleId;
  readonly decl: RunDecl;
  readonly value: Json;
  readonly was: Json;
};

type ModelPick = {
  readonly model: string | null;
  readonly effort: string | null;
};

type AccountPick = {
  readonly program: ProgramName;
  readonly account: PickedCredential;
};

const NOTHING_CHANGED = ", so nothing was changed";

export type Composed =
  | {
      readonly kind: "composed";
      readonly own: Json;
      readonly lines: readonly Worded[];
    }
  | { readonly kind: "refused"; readonly why: string };

export type Worded = {
  readonly label: string;
  readonly now: string;
  readonly was: string;
  readonly tries: string | null;
};

export type Said = { readonly label: string; readonly words: string };

type Trying =
  | { readonly kind: "tries"; readonly words: string | null }
  | { readonly kind: "refused"; readonly why: string };

const PATTERN = /^roles\.(.+)\.(models|accounts)$/;

export const runChangeOf = (
  id: string,
  roles: readonly Offer[],
): { readonly role: RoleId; readonly decl: RunDecl } | null => {
  const matched = PATTERN.exec(id);
  if (matched === null) return null;
  const role = roles.find((one) => one.id === matched[1]);
  const decl = DECLS.find((one) => one.part === matched[2]);
  return role === undefined || decl === undefined
    ? null
    : { role: RoleId.spelled(role.id), decl };
};

const ordered = <C extends { readonly id: string }>(
  cards: readonly C[],
  start: string | null,
  lines: readonly { readonly from: string; readonly to: string }[],
): readonly C[] => {
  const order: string[] = start === null ? [] : [start];
  for (let at = 0; at < order.length; at += 1)
    lines
      .filter((line) => line.from === order[at] && !order.includes(line.to))
      .forEach((line) => order.push(line.to));
  return [
    ...order.flatMap((id) => cards.filter((card) => card.id === id)),
    ...cards.filter((card) => !order.includes(card.id)),
  ];
};

const modelPickOf = (card: ModelsMap["cards"][number]): ModelPick => ({
  model: modelOfTarget(card.target),
  effort: card.effort,
});

const modelsNow = (map: ModelsMap | null): readonly ModelPick[] =>
  map === null ? [] : ordered(map.cards, map.start, map.lines).map(modelPickOf);

const accountsNow = (map: AccountsMap | null): readonly AccountPick[] =>
  map === null
    ? []
    : ordered(map.cards, map.start, map.lines).map((card) => ({
        program: card.program,
        account: card.credential as PickedCredential,
      }));

const entriesOf = (offered: readonly Offered[]) =>
  offered.flatMap((one) =>
    one.picks.kind === "read"
      ? one.picks.picks.entries.map((entry) => ({
          machine: one.machine,
          entry,
        }))
      : [],
  );

const offersOf = (offered: readonly Offered[], program: ProgramName) =>
  entriesOf(offered).find((one) => one.entry.name === program)?.entry.models
    ?.listed?.models ?? [];

const modelName = (
  offered: readonly Offered[],
  model: string | null,
): string => {
  if (model === null) return "The program's default";
  return (
    entriesOf(offered)
      .flatMap((one) => one.entry.models?.listed?.models ?? [])
      .find((offer) => offer.id === model)?.name ?? model
  );
};

const shownOf = (offered: readonly Offered[], program: ProgramName): string =>
  entriesOf(offered).find((one) => one.entry.name === program)?.entry.shown ??
  String(program);

const NOTHING = "nothing yet";

const effortWords = (effort: string | null): string =>
  effort === null ? "default effort" : `${effort} effort`;

const modelsWords = (
  offered: readonly Offered[],
  picks: readonly ModelPick[],
): string =>
  picks.length === 0
    ? NOTHING
    : picks
        .map(
          (one) =>
            `${modelName(offered, one.model)} · ${effortWords(one.effort)}`,
        )
        .join(", then ");

const accountsWords = (
  offered: readonly Offered[],
  picks: readonly AccountPick[],
): string =>
  picks.length === 0
    ? NOTHING
    : picks
        .map(
          (one) =>
            `${shownOf(offered, one.program)} · ${credentialWords(one.account)}`,
        )
        .join(", then ");

const sameMap = (a: FallbackItem, b: FallbackItem): boolean =>
  a.kind === b.kind && a.name === b.name;

export const roleRuns = (options: RunsOptions) => {
  const labelOf = (role: RoleId, part: RunPart): string =>
    `${options.roles().find((one) => one.id === role)?.name ?? role}'s ${part}`;

  const fromOf = (garden: TendyId, map: FallbackItem | null): string | null => {
    if (map === null) return null;
    const at = options
      .around(garden)
      .find((one) =>
        laddersIn(options.own(one)).some((kept) => sameMap(kept, map)),
      );
    return at === undefined ? null : options.named(at);
  };

  const machinesOf = (garden: TendyId): readonly string[] => [
    ...new Set([
      options.here,
      ...options.programs(garden).map((entry) => entry.machine),
    ]),
  ];

  const offeredIn = async (garden: TendyId): Promise<readonly Offered[]> =>
    Promise.all(
      machinesOf(garden).map(async (machine) => ({
        machine,
        picks: await options.picks(garden, machine),
      })),
    );

  const unansweredFor = (
    garden: TendyId,
    offered: readonly Offered[],
    programs: readonly ProgramName[],
  ): string | null => {
    const machines = options
      .programs(garden)
      .filter((entry) => programs.includes(entry.name))
      .map((entry) => entry.machine);
    const silent = offered.find(
      (one) =>
        machines.includes(one.machine) && one.picks.kind === "unanswered",
    );
    return silent === undefined || silent.picks.kind !== "unanswered"
      ? null
      : silent.picks.why;
  };

  const servedNow = (garden: TendyId, role: RoleId): Serving =>
    options.served(garden, role, options.maps(garden));

  const poolAccountsFor = (
    garden: TendyId,
    role: RoleId,
  ): readonly AccountPick[] => {
    const pools = poolsIn(options.own(garden)).filter(
      (one) => one.accounts.length > 0,
    );
    const hit =
      pools.find(
        (one) =>
          one.applies.kind === "roles" && one.applies.roles.includes(role),
      ) ?? pools.find((one) => one.applies.kind === "everything");
    return hit === undefined
      ? []
      : hit.accounts.map((step) => ({
          program: step.program,
          account: step.credential as PickedCredential,
        }));
  };

  const poolModelsFor = (
    garden: TendyId,
    role: RoleId,
  ): readonly ModelPick[] => {
    const pools = poolsIn(options.own(garden)).filter(
      (one) => one.models.length > 0,
    );
    const hit =
      pools.find(
        (one) =>
          one.applies.kind === "roles" && one.applies.roles.includes(role),
      ) ?? pools.find((one) => one.applies.kind === "everything");
    return hit === undefined
      ? []
      : hit.models.map((step) => ({
          model: modelOfTarget(step.target),
          effort: step.effort,
        }));
  };

  const accountsFor = (
    garden: TendyId,
    role: RoleId,
  ): readonly AccountPick[] => {
    const legacy = accountsNow(servedNow(garden, role).accounts);
    return legacy.length > 0 ? legacy : poolAccountsFor(garden, role);
  };

  const modelsFor = (garden: TendyId, role: RoleId): readonly ModelPick[] => {
    const legacy = modelsNow(servedNow(garden, role).models);
    return legacy.length > 0 ? legacy : poolModelsFor(garden, role);
  };

  const nowOf = (garden: TendyId, role: RoleId, part: RunPart): Json =>
    part === "models" ? modelsFor(garden, role) : accountsFor(garden, role);

  const wordsOf = (
    offered: readonly Offered[],
    part: RunPart,
    value: Json,
  ): string =>
    part === "models"
      ? modelsWords(offered, value as unknown as readonly ModelPick[])
      : accountsWords(offered, value as unknown as readonly AccountPick[]);

  const read = async (
    garden: TendyId,
  ): Promise<{ readonly runs: Json; readonly machines: Json }> => {
    const offered = await offeredIn(garden);
    const runs = options.roles().map((role) => {
      const id = RoleId.spelled(role.id);
      const served = servedNow(garden, id);
      const partOf = (decl: RunDecl, map: FallbackItem | null) => {
        const now = nowOf(garden, id, decl.part);
        return {
          id: `roles.${role.id}.${decl.part}`,
          label: labelOf(id, decl.part),
          now,
          words: wordsOf(offered, decl.part, now),
          from: fromOf(garden, map),
          critical: decl.critical === null ? null : decl.critical.why,
        };
      };
      return {
        role: role.id,
        name: role.name,
        models: partOf(ROLE_MODELS, served.models),
        accounts: partOf(ROLE_ACCOUNTS, served.accounts),
      };
    });
    const machines = offered.map((one) =>
      one.picks.kind === "unanswered"
        ? { machine: one.machine, unanswered: one.picks.why }
        : {
            machine: one.machine,
            programs: one.picks.picks.entries.map((entry) => ({
              program: entry.name,
              name: entry.shown,
              on: entry.on,
              models: (entry.models?.listed?.models ?? []).map((offer) => ({
                id: offer.id,
                name: offer.name,
                efforts: offer.efforts,
              })),
              accounts: [
                { kind: "own" },
                ...entry.accounts.map((account) => ({
                  kind: account.kind,
                  name: account.name,
                })),
              ],
            })),
          },
    );
    return { runs, machines: machines as unknown as Json };
  };

  const modelPicksOf = (value: Json): readonly ModelPick[] | null => {
    if (!Array.isArray(value) || value.length === 0) return null;
    const picks = value.flatMap((one) =>
      isRecord(one) &&
      Object.keys(one).length === 2 &&
      (typeof one.model === "string" || one.model === null) &&
      (typeof one.effort === "string" || one.effort === null)
        ? [{ model: one.model, effort: one.effort }]
        : [],
    );
    return picks.length === value.length ? picks : null;
  };

  const credentialOf = (value: unknown): PickedCredential | null => {
    if (!isRecord(value)) return null;
    if (value.kind === "own" && Object.keys(value).length === 1)
      return { kind: "own" };
    return (value.kind === "home" || value.kind === "tag") &&
      typeof value.name === "string" &&
      Object.keys(value).length === 2
      ? { kind: value.kind, name: value.name }
      : null;
  };

  const accountPicksOf = (value: Json): readonly AccountPick[] | null => {
    if (!Array.isArray(value) || value.length === 0) return null;
    const picks = value.flatMap((one) => {
      if (
        !isRecord(one) ||
        Object.keys(one).length !== 2 ||
        typeof one.program !== "string"
      )
        return [];
      const account = credentialOf(one.account);
      return account === null
        ? []
        : [{ program: one.program as ProgramName, account }];
    });
    return picks.length === value.length ? picks : null;
  };

  const modelsRefusal = (
    offered: readonly Offered[],
    garden: TendyId,
    role: RoleId,
    picks: readonly ModelPick[],
  ): string | null => {
    const accounts = accountsFor(garden, role);
    const programs = [...new Set(accounts.map((one) => one.program))];
    const label = labelOf(role, "models");
    const silent = unansweredFor(garden, offered, programs);
    if (silent !== null) return `${label} cannot be chosen now: ${silent}`;
    const offers = programs.map((program) => ({
      program,
      offers: offersOf(offered, program),
    }));
    const roleWords = roleWordsOf(role);
    const listWords = offers
      .map(
        (one) =>
          `${shownOf(offered, one.program)}, which offers ${one.offers.length === 0 ? "no model yet" : one.offers.map((offer) => `${offer.name} (${offer.id})`).join(" and ")}`,
      )
      .join(", and on ");
    if (picks.some((one) => one.model === null && one.effort !== null))
      return `${label} name the program's default with effort null, since the default runs at its own default effort`;
    for (const pick of picks.filter((one) => one.model !== null)) {
      const allOffers = offers.flatMap((one) => one.offers);
      const matched = matchModelOffer(
        { kind: "model", model: ModelId.spelled(pick.model!) },
        null,
        allOffers,
      );
      const offer = matched?.offer ?? undefined;
      if (offer === undefined)
        return `${label} cannot run ${pick.model}: ${roleWords} runs on ${listWords}`;
      if (
        pick.effort !== null &&
        !offer.efforts.map(String).includes(pick.effort)
      )
        return `${label} cannot run ${offer.name} at ${pick.effort} effort: ${offer.name} takes ${offer.efforts.join(" or ")}`;
    }
    return null;
  };

  const accountsRefusal = (
    garden: TendyId,
    offered: readonly Offered[],
    role: RoleId,
    picks: readonly AccountPick[],
  ): string | null => {
    const label = labelOf(role, "accounts");
    const silent = unansweredFor(
      garden,
      offered,
      picks.map((pick) => pick.program),
    );
    if (silent !== null) return `${label} cannot be chosen now: ${silent}`;
    for (const pick of picks) {
      const found = entriesOf(offered).find(
        (one) => one.entry.name === pick.program,
      );
      if (found === undefined)
        return `${label} cannot run on ${pick.program}: the programs offered are ${entriesOf(
          offered,
        )
          .map((one) => `${one.entry.shown} (${one.entry.name})`)
          .join(", ")}`;
      const known =
        pick.account.kind === "own" ||
        found.entry.accounts.some(
          (one) =>
            one.kind === pick.account.kind &&
            one.name === (pick.account as { readonly name: string }).name,
        );
      if (!known)
        return `${label} cannot use ${credentialWords(pick.account)} on ${found.entry.shown}: it offers ${[credentialWords({ kind: "own" }), ...found.entry.accounts.map((one) => credentialWords(one))].join(", ")}`;
      const models = currentPicks(garden, role);
      if (runnableOn(offered, pick.program, models).length === 0) {
        const offers = offersOf(offered, pick.program);
        return `${label} cannot be ${accountsWords(offered, picks)}: ${found.entry.shown} offers none of ${roleWordsOf(role)}'s models (${modelsWords(offered, models)}), it offers ${offers.length === 0 ? "nothing" : offers.map((offer) => offer.name).join(" and ")}`;
      }
    }
    return null;
  };

  const currentPicks = (
    garden: TendyId,
    role: RoleId,
  ): readonly ModelPick[] => {
    const now = modelsNow(servedNow(garden, role).models);
    return now.length === 0 ? [{ model: null, effort: null }] : now;
  };

  const runnableOn = (
    offered: readonly Offered[],
    program: ProgramName,
    picks: readonly ModelPick[],
  ): readonly ModelPick[] =>
    picks.filter(
      (pick) =>
        pick.model === null ||
        offersOf(offered, program).some((offer) => offer.id === pick.model),
    );

  const targetOf = (pick: ModelPick): ModelTarget =>
    pick.model === null
      ? { kind: "default" }
      : ({ kind: "model", model: pick.model } as ModelTarget);

  const roleWordsOf = (role: RoleId): string =>
    `the ${
      options
        .roles()
        .find((one) => one.id === role)
        ?.name.toLowerCase() ?? role
    }`;

  const accountWords = (
    offered: readonly Offered[],
    account: {
      readonly program: ProgramName;
      readonly credential: PickedCredential;
    },
  ): string =>
    `${shownOf(offered, account.program)} · ${credentialWords(account.credential)}`;

  const targetWords = (
    offered: readonly Offered[],
    target: ModelTarget,
  ): string => modelName(offered, modelOfTarget(target));

  const routeAccount = (route: Route) => ({
    program: route.program,
    credential: route.credential as PickedCredential,
  });

  const triedIn = (
    order: readonly Route[],
  ): readonly {
    readonly program: ProgramName;
    readonly credential: PickedCredential;
  }[] =>
    order
      .map(routeAccount)
      .filter(
        (one, at, all) =>
          all.findIndex(
            (other) =>
              other.program === one.program &&
              sameCredential(other.credential, one.credential),
          ) === at,
      );

  const triesOf = (
    offered: readonly Offered[],
    garden: TendyId,
    role: RoleId,
    after: readonly FallbackItem[],
    picks: readonly ModelPick[],
  ): Trying => {
    const roleWords = roleWordsOf(role);
    const cards = servedNow(garden, role).accounts?.cards ?? [];
    const wanted = picks.map(targetOf);
    const servesAny = (card: AccountsMap["cards"][number]): boolean =>
      card.serves.some((target) =>
        wanted.some((one) => JSON.stringify(one) === JSON.stringify(target)),
      );
    const servesWords = (card: AccountsMap["cards"][number]): string =>
      `${accountWords(offered, card)} serves ${card.serves.map((target) => targetWords(offered, target)).join(" and ")}`;
    const next = options.nextStart(garden, role, after);
    if (next.kind === "cannot") {
      const why = cards.some(servesAny)
        ? next.why
        : `no account it runs on serves ${wanted.map((target) => targetWords(offered, target)).join(" or ")} (${cards.map(servesWords).join("; ")})`;
      return {
        kind: "refused",
        why: `${roleWords} could not start, since ${why}`,
      };
    }
    const before = options.nextStart(garden, role, options.maps(garden));
    const triedWords = (order: readonly Route[]): string =>
      triedIn(order)
        .map((one) => accountWords(offered, one))
        .join(", then ");
    const now = before.kind === "on" ? triedWords(before.order) : null;
    const then = triedWords(next.order);
    if (now === then) return { kind: "tries", words: null };
    return {
      kind: "tries",
      words: `${roleWords} would try ${then}, ${now === null ? "where it cannot start now" : `instead of ${now}`}`,
    };
  };

  const uniqueName = (
    garden: TendyId,
    kind: FallbackItem["kind"],
    wanted: string,
  ): LadderName => {
    const taken = options
      .maps(garden)
      .filter((one) => one.kind === kind)
      .map((one) => String(one.name));
    const free = [
      wanted,
      ...Array.from(
        { length: taken.length + 1 },
        (_, at) => `${wanted} ${at + 2}`,
      ),
    ].find((one) => !taken.includes(one));
    return LadderName.spelled(free ?? wanted);
  };

  const rolesOf = (
    raw: Json,
    kind: FallbackItem["kind"],
  ): readonly RoleId[] => {
    const map =
      isRecord(raw) && raw.kind === kind
        ? laddersIn([raw]).find((one) => one.kind === kind)
        : undefined;
    return map === undefined || map.applies.kind !== "roles"
      ? []
      : map.applies.roles;
  };

  const withoutRole = (
    stored: readonly Json[],
    kind: FallbackItem["kind"],
    role: RoleId,
  ): { readonly kept: readonly Json[]; readonly name: LadderName | null } => {
    const only = stored.find(
      (raw) =>
        rolesOf(raw, kind).length === 1 && rolesOf(raw, kind)[0] === role,
    );
    const kept = stored.flatMap((raw): readonly Json[] => {
      if (raw === only) return [];
      const roles = rolesOf(raw, kind);
      if (!roles.includes(role) || !isRecord(raw)) return [raw];
      return [
        {
          ...raw,
          applies: {
            kind: "roles",
            roles: roles.filter((each) => each !== role).map(String),
          },
        },
      ];
    });
    const named =
      only === undefined
        ? undefined
        : laddersIn([only]).find((one) => one.kind === kind);
    return { kept, name: named === undefined ? null : named.name };
  };

  const placed = (at: number) => ({ x: at * CARD_STEP_X, y: 0 });

  const modelsMapOf = (
    name: LadderName,
    role: RoleId,
    picks: readonly ModelPick[],
  ): FallbackItem => {
    const ids = picks.map((_, at) => `model-${at + 1}`);
    return {
      kind: "models",
      name,
      applies: { kind: "roles", roles: [role] },
      start: ids[0],
      cards: picks.map((pick, at) => ({
        id: ids[at],
        target:
          pick.model === null
            ? { kind: "default" }
            : { kind: "model", model: pick.model },
        effort: pick.effort,
        at: placed(at),
      })),
      lines: ids
        .slice(1)
        .map((to, at) => ({ from: ids[at], on: "security-blocker", to })),
    } as unknown as FallbackItem;
  };

  const accountsMapOf = (
    offered: readonly Offered[],
    garden: TendyId,
    name: LadderName,
    role: RoleId,
    picks: readonly AccountPick[],
  ): AccountsMap => {
    const served = servedNow(garden, role);
    const ids = picks.map((_, at) => `account-${at + 1}`);
    const targets = (pick: AccountPick) =>
      runnableOn(offered, pick.program, currentPicks(garden, role)).map(
        targetOf,
      );
    const earlier = (pick: AccountPick) =>
      served.accounts?.cards.find(
        (card) =>
          card.program === pick.program &&
          sameCredential(card.credential as PickedCredential, pick.account),
      ) ?? null;
    return {
      kind: "accounts",
      name,
      applies: { kind: "roles", roles: [role] },
      start: ids[0],
      cards: picks.map((pick, at) => ({
        id: ids[at],
        program: pick.program,
        credential: pick.account,
        serves: earlier(pick)?.serves ?? targets(pick),
        restore: earlier(pick)?.restore ?? true,
        at: placed(at),
      })),
      lines: ids
        .slice(1)
        .map((to, at) => ({ from: ids[at], on: "any-refusal", to })),
    } as unknown as AccountsMap;
  };

  const runningWords = (
    offered: readonly Offered[],
    garden: TendyId,
    role: RoleId,
    map: AccountsMap,
  ): string => {
    const models = currentPicks(garden, role);
    return map.cards
      .map(
        (card) =>
          `${accountWords(offered, card as { readonly program: ProgramName; readonly credential: PickedCredential })}, running ${modelsWords(
            offered,
            models.filter((pick) =>
              card.serves.some(
                (target) =>
                  JSON.stringify(target) === JSON.stringify(targetOf(pick)),
              ),
            ),
          )}`,
      )
      .join(", then ");
  };

  const itemsWith = (
    garden: TendyId,
    own: readonly Json[],
  ): readonly FallbackItem[] => {
    const ownMaps = laddersIn(options.own(garden));
    return [
      ...laddersIn(own),
      ...options
        .maps(garden)
        .filter((one) => !ownMaps.some((kept) => sameMap(kept, one))),
    ];
  };

  const poolRolesOf = (raw: Json): readonly RoleId[] => {
    const pool = isFallbackPool(raw) ? poolsIn([raw])[0] : undefined;
    return pool === undefined || pool.applies.kind !== "roles"
      ? []
      : pool.applies.roles;
  };

  const withoutPoolRole = (
    stored: readonly Json[],
    role: RoleId,
  ): {
    readonly kept: readonly Json[];
    readonly existing: FallbackPool<PickedCredential> | null;
  } => {
    const only = stored.find(
      (raw) => poolRolesOf(raw).length === 1 && poolRolesOf(raw)[0] === role,
    );
    const kept = stored.flatMap((raw): readonly Json[] => {
      if (raw === only) return [];
      const roles = poolRolesOf(raw);
      if (!roles.includes(role) || !isRecord(raw)) return [raw];
      return [
        {
          ...raw,
          applies: {
            kind: "roles",
            roles: roles.filter((each) => each !== role).map(String),
          },
        },
      ];
    });
    const existing =
      only === undefined
        ? null
        : ((poolsIn([only])[0] as FallbackPool<PickedCredential> | undefined) ??
          null);
    return { kept, existing };
  };

  const poolForRole = (
    name: LadderName,
    role: RoleId,
    accounts: readonly AccountPick[],
    models: readonly ModelPick[],
  ): Json =>
    ({
      kind: "fallbacks",
      name,
      applies: { kind: "roles", roles: [role] },
      accounts: accounts.map((pick) => ({
        program: pick.program,
        credential: pick.account,
      })),
      models: models.map((pick): ModelStep => ({
        target:
          pick.model === null
            ? { kind: "default" }
            : { kind: "model", model: ModelId.spelled(pick.model) },
        effort:
          pick.effort === null ? null : (pick.effort as ModelStep["effort"]),
      })),
    }) as unknown as Json;

  const compose = async (
    garden: TendyId,
    changes: readonly RunChange[],
    moved: (label: string) => string,
  ): Promise<Composed> => {
    const offered = await offeredIn(garden);
    const own = options.own(garden);
    const stuck = own
      .map((raw, at) => ({
        at: at + 1,
        form: isFallbackPool(raw)
          ? poolsIn([raw]).length === 0
            ? "unread"
            : "pool"
          : isMapOfAKind(raw)
            ? laddersIn([raw]).length === 0
              ? "unread"
              : "map"
            : "older",
      }))
      .find((one) => one.form !== "map" && one.form !== "pool");
    const first = changes[0];
    if (stuck !== undefined && first !== undefined) {
      const which =
        stuck.form === "older"
          ? `fallback map ${stuck.at} in an older form`
          : `fallback map ${stuck.at}, which does not read`;
      return {
        kind: "refused",
        why: `${labelOf(first.role, first.decl.part)} cannot be set by a Tendy in ${options.named(garden)}: its Fallbacks hold ${which}, and a set rewrites Fallbacks whole. Only the person can rewrite that map, on the settings page under Model defaults: ask them to, then set it again${NOTHING_CHANGED}`,
      };
    }
    const usesPoolShape = own.some(isFallbackPool);
    let maps = own;
    const lines: Worded[] = [];
    for (const change of changes) {
      const part = change.decl.part;
      const label = labelOf(change.role, part);
      const now = nowOf(garden, change.role, part);
      if (JSON.stringify(now) !== JSON.stringify(change.was))
        return { kind: "refused", why: moved(label) };
      const roleName =
        options.roles().find((one) => one.id === change.role)?.name ??
        change.role;
      if (part === "models") {
        const picks = modelPicksOf(change.value);
        if (picks === null)
          return {
            kind: "refused",
            why: `${label} takes a list of at least one { model, effort }: a model's id from settings.read, or null for the program's default, and an effort it takes or null${NOTHING_CHANGED}`,
          };
        const refusing = modelsRefusal(offered, garden, change.role, picks);
        if (refusing !== null)
          return { kind: "refused", why: `${refusing}${NOTHING_CHANGED}` };
        if (usesPoolShape) {
          const without = withoutPoolRole(maps, change.role);
          const accounts: readonly AccountPick[] =
            without.existing?.accounts.map((a) => ({
              program: a.program,
              account: a.credential,
            })) ?? [];
          maps = [
            ...without.kept,
            poolForRole(
              without.existing?.name ?? LadderName.spelled(roleName),
              change.role,
              accounts,
              picks,
            ),
          ];
          lines.push({
            label,
            now: wordsOf(offered, part, change.value),
            was: wordsOf(offered, part, now),
            tries: null,
          });
        } else {
          const without = withoutRole(maps, part, change.role);
          maps = [
            ...without.kept,
            modelsMapOf(
              without.name ?? uniqueName(garden, part, roleName),
              change.role,
              picks,
            ),
          ];
          const trying = triesOf(
            offered,
            garden,
            change.role,
            itemsWith(garden, maps),
            picks,
          );
          if (trying.kind === "refused")
            return {
              kind: "refused",
              why: `${label} cannot be ${wordsOf(offered, part, change.value)}: ${trying.why}${NOTHING_CHANGED}`,
            };
          lines.push({
            label,
            now: wordsOf(offered, part, change.value),
            was: wordsOf(offered, part, now),
            tries: trying.words,
          });
        }
      } else {
        const picks = accountPicksOf(change.value);
        if (picks === null)
          return {
            kind: "refused",
            why: `${label} takes a list of at least one { program, account }: a program's name from settings.read, and an account it offers there${NOTHING_CHANGED}`,
          };
        const refusing = accountsRefusal(garden, offered, change.role, picks);
        if (refusing !== null)
          return { kind: "refused", why: `${refusing}${NOTHING_CHANGED}` };
        if (usesPoolShape) {
          const without = withoutPoolRole(maps, change.role);
          const models: readonly ModelPick[] =
            without.existing?.models.map((m) => ({
              model: modelOfTarget(m.target),
              effort: m.effort,
            })) ?? [];
          maps = [
            ...without.kept,
            poolForRole(
              without.existing?.name ?? LadderName.spelled(roleName),
              change.role,
              picks,
              models,
            ),
          ];
          lines.push({
            label,
            now: accountsWords(offered, picks),
            was: wordsOf(offered, part, now),
            tries: null,
          });
        } else {
          const without = withoutRole(maps, part, change.role);
          const map = accountsMapOf(
            offered,
            garden,
            without.name ?? uniqueName(garden, part, roleName),
            change.role,
            picks,
          );
          maps = [...without.kept, map];
          lines.push({
            label,
            now: runningWords(offered, garden, change.role, map),
            was: wordsOf(offered, part, now),
            tries: null,
          });
        }
      }
    }
    return { kind: "composed", own: maps, lines };
  };

  const worded = async (
    garden: TendyId,
    changes: readonly RunChange[],
  ): Promise<readonly Worded[]> => {
    const offered = await offeredIn(garden);
    return changes.map((change) => ({
      label: labelOf(change.role, change.decl.part),
      now: wordsOf(offered, change.decl.part, change.value),
      was: wordsOf(offered, change.decl.part, change.was),
      tries: null,
    }));
  };

  const under = async (
    garden: TendyId,
    own: Json,
  ): Promise<readonly Said[]> => {
    const offered = await offeredIn(garden);
    const items = itemsWith(garden, Array.isArray(own) ? own : []);
    return options.roles().flatMap((role) => {
      const id = RoleId.spelled(role.id);
      const served = options.served(garden, id, items);
      return [
        {
          label: labelOf(id, "models"),
          words: modelsWords(offered, modelsNow(served.models)),
        },
        {
          label: labelOf(id, "accounts"),
          words: accountsWords(offered, accountsNow(served.accounts)),
        },
      ];
    });
  };

  return { read, compose, worded, under, labelOf };
};

export type RoleRuns = ReturnType<typeof roleRuns>;
