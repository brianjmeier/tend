import {
  CARD_STEP_X,
  credentialWords,
  isFallbackPool,
  isMapOfAKind,
  isRecord,
  LadderName,
  mapNameKey,
  matchModelOffer,
  ModelId,
  modelOfTarget,
  RoleId,
  sameCredential,
  sameJson,
  type Json,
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
  BanLeft,
  FallbackItem,
  NextStart,
  Pool,
  Serving,
  ServingPools,
} from "../models/index";
import type { Critical } from "../../../../packages/tend/src/declare";
import { keepsPools, laddersIn, poolsIn } from "../models/ladders";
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
  readonly runsOn: (garden: TendyId, role: RoleId, kept: Json) => ServingPools;
  readonly bansLeft: (
    garden: TendyId,
    role: RoleId,
    was: Json,
    next: Json,
  ) => readonly BanLeft[];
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
  readonly own: (garden: TendyId) => readonly Json[];
  /** What the garden reads where it keeps these itself: them, then what it takes from above. */
  readonly defaults: (garden: TendyId, own: readonly Json[]) => readonly Json[];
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

const modelPicksIn = ({ models }: ServingPools): readonly ModelPick[] =>
  (models?.models ?? []).map((step) => ({
    model: modelOfTarget(step.target),
    effort: step.effort,
  }));

const accountPicksIn = ({ accounts }: ServingPools): readonly AccountPick[] =>
  (accounts?.accounts ?? []).map((step) => ({
    program: step.program,
    account: step.credential,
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

export const roleRuns = (options: RunsOptions) => {
  const roleNameOf = (role: RoleId): string =>
    options.roles().find((one) => one.id === role)?.name ?? role;

  const labelOf = (role: RoleId, part: RunPart): string =>
    `${roleNameOf(role)}'s ${part}`;

  const fromOf = (
    garden: TendyId,
    part: RunPart,
    serving: Pool | null,
  ): string | null => {
    if (serving === null) return null;
    const at = options
      .around(garden)
      .find((one) =>
        poolsIn(options.own(one)).some(
          (kept) =>
            sameJson(kept.applies as Json, serving.applies as Json) &&
            sameJson(
              kept[part] as unknown as Json,
              serving[part] as unknown as Json,
            ),
        ),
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

  const keptNow = (garden: TendyId): readonly Json[] =>
    options.defaults(garden, options.own(garden));

  const runsNow = (garden: TendyId, role: RoleId): ServingPools =>
    options.runsOn(garden, role, keptNow(garden));

  const picksOf = (runsOn: ServingPools, part: RunPart): Json =>
    part === "models" ? modelPicksIn(runsOn) : accountPicksIn(runsOn);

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
      const runsOn = runsNow(garden, id);
      const partOf = (decl: RunDecl) => {
        const now = picksOf(runsOn, decl.part);
        return {
          id: `roles.${role.id}.${decl.part}`,
          label: labelOf(id, decl.part),
          now,
          words: wordsOf(offered, decl.part, now),
          from: fromOf(garden, decl.part, runsOn[decl.part]),
          critical: decl.critical === null ? null : decl.critical.why,
        };
      };
      return {
        role: role.id,
        name: role.name,
        models: partOf(ROLE_MODELS),
        accounts: partOf(ROLE_ACCOUNTS),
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
    const accounts = accountPicksIn(runsNow(garden, role));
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
      const offers = offersOf(offered, pick.program);
      const runs = keepsPools(keptNow(garden))
        ? offers.length === 0 ||
          models.some(
            (model) => matchModelOffer(targetOf(model), null, offers) !== null,
          )
        : runnableOn(offered, pick.program, models).length > 0;
      if (!runs) {
        return `${label} cannot be ${accountsWords(offered, picks)}: ${found.entry.shown} offers none of ${roleWordsOf(role)}'s models (${modelsWords(offered, models)}), it offers ${offers.length === 0 ? "nothing" : offers.map((offer) => offer.name).join(" and ")}`;
      }
    }
    return null;
  };

  const currentPicks = (
    garden: TendyId,
    role: RoleId,
  ): readonly ModelPick[] => {
    const now = modelPicksIn(runsNow(garden, role));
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
    `the ${roleNameOf(role).toLowerCase()}`;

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
    const before = laddersIn(keptNow(garden));
    const cards = options.served(garden, role, before).accounts?.cards ?? [];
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
    const starts = options.nextStart(garden, role, before);
    const triedWords = (order: readonly Route[]): string =>
      triedIn(order)
        .map((one) => accountWords(offered, one))
        .join(", then ");
    const now = starts.kind === "on" ? triedWords(starts.order) : null;
    const then = triedWords(next.order);
    if (now === then) return { kind: "tries", words: null };
    return {
      kind: "tries",
      words: `${roleWords} would try ${then}, ${now === null ? "where it cannot start now" : `instead of ${now}`}`,
    };
  };

  const uniqueName = (
    wanted: string,
    named: readonly { readonly name: LadderName }[],
  ): LadderName => {
    const taken = named.map((one) => mapNameKey(one.name));
    const free = [
      wanted,
      ...Array.from(
        { length: taken.length + 1 },
        (_, at) => `${wanted} ${at + 2}`,
      ),
    ].find((one) => !taken.includes(mapNameKey(one)));
    return LadderName.spelled(free ?? wanted);
  };

  const mapNameFor = (
    garden: TendyId,
    kind: RunPart,
    role: RoleId,
  ): LadderName =>
    uniqueName(
      roleNameOf(role),
      laddersIn(keptNow(garden)).filter((one) => one.kind === kind),
    );

  const rolesOf = (raw: Json): readonly RoleId[] => {
    const applies = poolsIn([raw])[0]?.applies;
    return applies?.kind === "roles" ? applies.roles : [];
  };

  const withoutRole = (
    stored: readonly Json[],
    role: RoleId,
    from: (raw: Json) => boolean,
  ): {
    readonly kept: readonly Json[];
    readonly held: readonly Json[];
    readonly name: LadderName | null;
  } => {
    const held = stored.filter(
      (raw) => from(raw) && rolesOf(raw).includes(role),
    );
    const only = held.find((raw) => rolesOf(raw).length === 1);
    return {
      held,
      name: only === undefined ? null : (poolsIn([only])[0]?.name ?? null),
      kept: stored.flatMap((raw): readonly Json[] => {
        if (!held.includes(raw) || !isRecord(raw)) return [raw];
        const roles = rolesOf(raw).filter((each) => each !== role);
        return roles.length === 0
          ? []
          : [{ ...raw, applies: { kind: "roles", roles: roles.map(String) } }];
      }),
    };
  };

  const ofKind =
    (kind: RunPart) =>
    (raw: Json): boolean =>
      isRecord(raw) && raw.kind === kind;

  const stepOf = (pick: ModelPick): ModelStep => ({
    target: targetOf(pick),
    effort: pick.effort as ModelStep["effort"],
  });

  const accountOf = (pick: AccountPick): Pool["accounts"][number] => ({
    program: pick.program,
    credential: pick.account as Pool["accounts"][number]["credential"],
  });

  /** These defaults with the role's own pool changed. What the garden's pools gave the role beside that goes along. */
  const withPool = (
    garden: TendyId,
    stored: readonly Json[],
    change: RunChange,
    changed: Partial<Pick<Pool, RunPart>>,
  ): readonly Json[] => {
    const { role, decl } = change;
    const { kept, held } = withoutRole(
      stored,
      role,
      (raw) => isFallbackPool(raw) || ofKind(decl.part)(raw),
    );
    const pools = poolsIn(held.filter(isFallbackPool));
    const own = pools.find(
      (one) => rolesOf(one as unknown as Json).length === 1,
    );
    const pool: Pool = {
      kind: "fallbacks",
      name:
        own?.name ??
        uniqueName(roleNameOf(role), poolsIn(options.defaults(garden, kept))),
      applies: { kind: "roles", roles: [role] },
      accounts: pools.find((one) => one.accounts.length > 0)?.accounts ?? [],
      models: pools.find((one) => one.models.length > 0)?.models ?? [],
      ...changed,
    };
    return [...kept, pool as unknown as Json];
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
    const served = options.served(garden, role, laddersIn(keptNow(garden)));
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

  const bansLeftBy = (
    offered: readonly Offered[],
    garden: TendyId,
    role: RoleId,
    was: readonly Json[],
    next: readonly Json[],
  ): readonly string[] =>
    options
      .bansLeft(
        garden,
        role,
        options.defaults(garden, was),
        options.defaults(garden, next),
      )
      .map(
        ({ set, model }) =>
          `${modelName(offered, model)} is banned on ${set}; ${roleNameOf(role)} leaves ${set} and may run it`,
      );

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
    const kept = keptNow(garden);
    const readsMaps = kept.length > 0 && !keepsPools(kept);
    let maps = own;
    const lines: Worded[] = [];
    for (const change of changes) {
      const part = change.decl.part;
      const label = labelOf(change.role, part);
      const was = picksOf(runsNow(garden, change.role), part);
      if (JSON.stringify(was) !== JSON.stringify(change.was))
        return { kind: "refused", why: moved(label) };
      const before = maps;
      const withBans = (tries: string | null): string | null => {
        const said = [
          ...(tries === null ? [] : [tries]),
          ...bansLeftBy(offered, garden, change.role, before, maps),
        ];
        return said.length === 0 ? null : said.join("; ");
      };
      const line: Worded = {
        label,
        now: wordsOf(offered, part, change.value),
        was: wordsOf(offered, part, was),
        tries: null,
      };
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
        if (!readsMaps) {
          maps = withPool(garden, maps, change, { models: picks.map(stepOf) });
          lines.push({ ...line, tries: withBans(null) });
        } else {
          const without = withoutRole(maps, change.role, ofKind(part));
          maps = [
            ...without.kept,
            modelsMapOf(
              without.name ?? mapNameFor(garden, part, change.role),
              change.role,
              picks,
            ),
          ];
          const trying = triesOf(
            offered,
            garden,
            change.role,
            laddersIn(options.defaults(garden, maps)),
            picks,
          );
          if (trying.kind === "refused")
            return {
              kind: "refused",
              why: `${label} cannot be ${wordsOf(offered, part, change.value)}: ${trying.why}${NOTHING_CHANGED}`,
            };
          lines.push({ ...line, tries: withBans(trying.words) });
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
        if (!readsMaps) {
          maps = withPool(garden, maps, change, {
            accounts: picks.map(accountOf),
          });
          lines.push({ ...line, tries: withBans(null) });
        } else {
          const without = withoutRole(maps, change.role, ofKind(part));
          const map = accountsMapOf(
            offered,
            garden,
            without.name ?? mapNameFor(garden, part, change.role),
            change.role,
            picks,
          );
          maps = [...without.kept, map];
          lines.push({
            ...line,
            now: runningWords(offered, garden, change.role, map),
            tries: withBans(null),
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
    const kept = options.defaults(garden, Array.isArray(own) ? own : []);
    return options.roles().flatMap((role) => {
      const id = RoleId.spelled(role.id);
      const runsOn = options.runsOn(garden, id, kept);
      return [
        {
          label: labelOf(id, "models"),
          words: modelsWords(offered, modelPicksIn(runsOn)),
        },
        {
          label: labelOf(id, "accounts"),
          words: accountsWords(offered, accountPicksIn(runsOn)),
        },
      ];
    });
  };

  const bansLeft = async (
    garden: TendyId,
    was: Json,
    next: Json,
  ): Promise<readonly string[]> => {
    const offered = await offeredIn(garden);
    const listed = (own: Json): readonly Json[] =>
      Array.isArray(own) ? own : [];
    return options
      .roles()
      .flatMap((role) =>
        bansLeftBy(
          offered,
          garden,
          RoleId.spelled(role.id),
          listed(was),
          listed(next),
        ),
      );
  };

  return { read, compose, worded, under, bansLeft, labelOf };
};

export type RoleRuns = ReturnType<typeof roleRuns>;
