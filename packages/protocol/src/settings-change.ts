import {
  eitherShape,
  flag,
  isRecord,
  json,
  list,
  nullable,
  struct,
  text,
  words,
  type Json,
  type Schemed,
  type Shaped,
  said,
} from "./decode";
import { SIGN_IN_OPENS, type SignInOpens } from "./ask";
import { SettingId, TendyId } from "./ids";
import { choiceFields, settingChoice, type SettingChoice } from "./settings";

export type SettingChange = {
  readonly id: SettingId;
  readonly value: Json;
  readonly was: Json;
};

// A change of the gate that lets every call through holds the words the person typed for it.
export type TypedChange = SettingChange & { readonly typed: string };

export type SecretChange = { readonly id: SettingId; readonly secret: string };

export type ProposedChange = SettingChange | TypedChange | SecretChange;

export const isSecretChange = (
  change: ProposedChange,
): change is SecretChange => "secret" in change;

export const typedIn = (change: SettingChange | TypedChange): string =>
  "typed" in change ? change.typed : "";

export type SettingsChange = {
  readonly garden: TendyId;
  readonly changes: readonly ProposedChange[];
};

export type SettingsAsked = {
  readonly garden: TendyId;
  readonly find: string | null;
};

export type SecretsAsked = {
  readonly garden: TendyId;
  readonly ids: readonly SettingId[];
};

export type SignInKind = "program" | "mcpServer";

export const SIGN_IN_KINDS: readonly SignInKind[] = ["program", "mcpServer"];

export type SignInAsked = {
  readonly kind: SignInKind;
  readonly name: string;
  readonly why: string;
  readonly opens: SignInOpens;
};

const anyValue = (description: string): Schemed<Json> => ({
  ...json,
  schema: { description },
});

const GARDEN =
  "The garden, by its id or its name, as Home: your own, or one inside it.";

const settingFields = {
  id: said(SettingId, "The setting's id, as settings.read gives it."),
  value: anyValue(
    "Its new value, of the shape settings.read says it takes; null to take what the garden above holds again. A list is the whole list this garden holds itself.",
  ),
  was: anyValue(
    "What settings.read gave as here for it: what this garden holds itself, null when it takes the garden above's. For a role's models or accounts, the now settings.read gave.",
  ),
};

const settingChange = struct<SettingChange>(settingFields);

const typedChange = struct<TypedChange>({ ...settingFields, typed: text });

const secretChange = struct<SecretChange>({
  id: said(
    SettingId,
    "The secret's id, as settings.read lists it under secrets.",
  ),
  secret: said(
    text,
    "The handle the person's answer to your secrets.ask gave for it.",
  ),
});

export type SettingChangedHere = SettingChange | TypedChange;

const hasTyped = (value: unknown): boolean =>
  isRecord(value) && Object.hasOwn(value, "typed");

const withTypedWords = <T>(
  plain: Shaped<T>,
  typed: Shaped<T & { readonly typed: string }>,
): Shaped<T | (T & { readonly typed: string })> => ({
  shape: eitherShape([plain, typed]),
  decode: (value, where, refuse) =>
    (hasTyped(value) ? typed : plain).decode(value, where, refuse),
});

const ordinaryWrite = withTypedWords(
  settingChoice,
  struct({ ...choiceFields, typed: text }),
);
const setupWrite = struct<SettingChoice & { readonly firstRun: boolean }>({
  ...choiceFields,
  firstRun: flag,
});
export const settingWrite: Shaped<
  | SettingChoice
  | (SettingChoice & { readonly typed: string })
  | (SettingChoice & { readonly firstRun: boolean })
> = {
  shape: eitherShape([ordinaryWrite, setupWrite]),
  decode: (value, where, refuse) =>
    (isRecord(value) && Object.hasOwn(value, "firstRun")
      ? setupWrite
      : ordinaryWrite
    ).decode(value, where, refuse),
};

export const settingChangedHere = withTypedWords(settingChange, typedChange);
export type SettingChangedOn = SettingChangedHere & {
  readonly machine: string;
};
const onMachine = { machine: text, ...settingFields };
export const settingChangedOn = withTypedWords<
  SettingChange & { readonly machine: string }
>(struct(onMachine), struct({ ...onMachine, typed: text }));

const kindOfChange = (value: unknown): Schemed<ProposedChange> =>
  isRecord(value) && Object.hasOwn(value, "secret")
    ? secretChange
    : hasTyped(value)
      ? typedChange
      : settingChange;

// The typed words are the person's alone, so what a Tendy is shown leaves that kind of change out.
const proposedChange: Schemed<ProposedChange> = {
  shape: eitherShape([secretChange, settingChange, typedChange]),
  decode: (value, where, refuse) =>
    kindOfChange(value).decode(value, where, refuse),
  schema: { anyOf: [settingChange.schema, secretChange.schema] },
};

const changesOf: Schemed<readonly ProposedChange[]> = {
  shape: { list: proposedChange.shape },
  decode: (value, where, refuse) =>
    Array.isArray(value)
      ? value.map((one, at) =>
          proposedChange.decode(one, `${where}[${at}]`, refuse),
        )
      : refuse(`${where} must be a list`),
  schema: {
    type: "array",
    items: proposedChange.schema,
    description: "Every change of the set, each setting named once.",
  },
};

export const settingsChange = struct<SettingsChange>({
  garden: said(TendyId, GARDEN),
  changes: changesOf,
});

const FIND = said(
  nullable(text),
  "Words to search for, as the person said them, such as spent: only what matches comes back, in full. A setting's whole id gives its whole value. null lists every setting by section, by id and label only.",
);

export const settingsAsked = struct<SettingsAsked>({
  garden: said(TendyId, GARDEN),
  find: FIND,
});

const secretIds: Schemed<readonly SettingId[]> = {
  shape: list(SettingId).shape,
  decode: (value, where, refuse) =>
    list(SettingId).decode(value, where, refuse),
  schema: {
    type: "array",
    items: { type: "string" },
    description:
      "The id of each secret to ask for, as settings.read lists it under secrets.",
  },
};

export const secretsAsked = struct<SecretsAsked>({
  garden: said(TendyId, GARDEN),
  ids: secretIds,
});

export const signInAsked = struct<SignInAsked>({
  kind: said(
    {
      ...words(SIGN_IN_KINDS),
      schema: { type: "string", enum: [...SIGN_IN_KINDS] },
    },
    "program for a command-line program, mcpServer for an MCP server of the machine you run on.",
  ),
  name: said(
    text,
    "The program's command, as gcloud, or the MCP server's name, as mcp_proxy.search names it.",
  ),
  why: said(
    text,
    "What you need it signed in for, in one line the person reads on the card.",
  ),
  opens: said(
    {
      ...words(SIGN_IN_OPENS),
      schema: { type: "string", enum: [...SIGN_IN_OPENS] },
    },
    "atOnce when the person asked you to open the sign-in page for them: Tend's app opens it in their browser at once, beside the card. Otherwise fromTheCard: they open it from the card's link.",
  ),
});

export const SECRETS_SIGN_IN_SAYS =
  "Asks the person to sign in, on the machine you run on, to a command-line program, such as gcloud when its sign-in expired, or to an MCP server that is signed out. Tend starts the sign-in here and puts a card on your board with its sign-in link and one hidden field for what the page gives the person; it goes straight to the program or the server, and you never see it. When a program asks yes or no before its page, the card shows its question and only the person answers it. You hear by letter that it is signed in, that the person declined, that the sign-in was refused and why, or that it expired because the person did not answer in time. Never start a sign-in yourself, never send the person to Settings for one, and never make a page or a tunnel for one.";

export const SETTINGS_READ_SAYS = `Reads a garden's settings, to set the garden up as the person asks. Name the garden by its id or its name, as Home. With find null it lists every setting by section, each by its id and label only; Secrets, Roles, Toolkits and Boards are sections too, and the section holding each role's models also lists each machine, by what it offers. With find, such as spent, it answers only what matches a setting's label, id, section or words, or says that nothing here matches: then tell the person so at once, and do not look for it elsewhere. A setting found comes with its label, its section, what it holds now, what this garden holds itself as here (null when it takes the garden above's), what it takes, and critical: why a press on it on a board asks the person first and a move of a garden that changes it is told to them, or null. A long value comes summed up: find with the setting's whole id gives the whole value. A secret comes with its label and whether one is kept, never its value. A toolkit comes with needs, what it needs beside it, such as the role that carries it, other toolkits, a repository or Automations on: read it before you propose the toolkit, and propose all it needs in the same set. Under runs, a role's models and accounts, each by an id to change it with (roles.<role>.models, roles.<role>.accounts), what it is now, its words as the settings page shows them, the garden it comes from and critical. Under machines, what a machine offers: its programs, with the models and accounts each offers, or why nothing is offered from it. Under thisMachine, when you read your own garden and it is hosted on the machine you run on, that machine's name and those of its own settings that match, such as the person's folder of toolkits and roles. To show settings to the person, draw them on your board with board.describe in the parts the Settings page draws with: SettingRow(garden, id) for one, as SettingRow("home", "pr.landNeedsApproval"), GardenSettings(garden, shows) for a garden's, shows "set here" or "all", or JobSection(job) for one job's section, as JobSection("gardens"); what the person presses there is written as theirs.`;

export const SETTINGS_CHANGE_SAYS =
  'Proposes a set of changes to a garden\'s settings, written all or none. Each change names a setting by its id, its new value and was, the here settings.read gave for it. Nothing is written yet: every set waits as one question on your proposals card, drawn as the settings\' own rows, where the person may change any of them and then picks Save to write the set as they left it, or Drop. Their answer reaches you as a letter that says, for each setting they changed, what you proposed and what they set. A newer set from you replaces your waiting one, and settings.withdraw takes it back unwritten. A list\'s value is the whole list this garden holds itself, as [{"role":"gardener","toolkit":"reviewers"}] for each role\'s toolkits here. A role\'s models are changed by roles.<role>.models with the list it runs down, as [{"model":"<a model id settings.read offers>","effort":null}], model null for the program\'s default; its accounts by roles.<role>.accounts, as [{"program":"<program>","account":{"kind":"own"}}]. Fallbacks (models.ladders) are ordered priority pools of accounts and optional default/blocker models: [{"kind":"fallbacks","name":"Default","applies":{"kind":"everything"},"accounts":[{"program":"claude-code","credential":{"kind":"home","name":"work"}}],"models":[]}]; you can define named pools such as API for zero-retention or US-only endpoints. Banned models (models.banned) take [{"model":"glm-*"}] (banned everywhere) or scoped bans [{"model":"opus","on":{"kind":"pool","pool":"API"}}]. A role\'s models and accounts are shown on the question in words the person reads, and its row is Fallbacks as the set would leave them; a set that would leave the role unable to start is refused; was is the now settings.read gave, and no other role\'s changes. A secret is never given by its value: ask the person for it with secrets.ask, and pass the handle their answer gives as {"id":"<the secret\'s id>","secret":"<handle>"}; the question shows it as typed by them, they may leave it out, and Save keeps it for every garden. The settings of the machine your garden is hosted on, as settings.read lists them under thisMachine, are proposed in a set of their own, given your own garden, and the question asks to change them on this machine. A garden\'s repository is chosen with garden.chooseRepository when its machine holds it; one it does not hold yet is proposed here as repository, the address git fetches it from, for a garden with no repository of its own that is not Home.';

export const SETTINGS_WITHDRAW_SAYS =
  "Takes back the set of settings you proposed with settings.change that still waits for the person's answer, when it is no longer wanted: it leaves your proposals card, nothing of it is written, and the secrets the person typed for it are forgotten. Only your own set is taken back; anything else on your card stays.";

export const SECRETS_ASK_SAYS =
  'Asks the person for secrets a garden needs, such as an API key, before you propose using them. Name each by its id, as settings.read lists it under secrets. The person types each one hidden on your board, and you never see it: the letter that answers you says each was typed and gives a handle, held for an hour and until Tend starts again. Pass it in settings.change as {"id":"<the secret\'s id>","secret":"<handle>"} beside the rest of the set; nothing is kept until the person picks Save on your proposals card, and then it is kept for every garden.';

export const movedSinceRead = (label: string): string =>
  `${label} changed since it was read, so nothing was changed`;
