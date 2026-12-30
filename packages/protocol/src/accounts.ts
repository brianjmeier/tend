import {
  at,
  droppedSince,
  filledSince,
  flag,
  kindFilledSince,
  json,
  list,
  isRecord,
  shaped,
  nullable,
  struct,
  text,
  union,
  whole,
  words,
  type At,
  type Shaped,
  type Json,
} from "./decode";
import { ProgramName, SettingId } from "./ids";
import { message, variants, type MessageOf } from "./message";
import { pickedCredential, type PickedCredential } from "./picks";

export const keyInfo = message({
  program: ProgramName,
  tag: text,
  label: text,
  endpoint: text,
});
export type KeyInfo = MessageOf<typeof keyInfo>;
const addKeyFields = message({
  machine: text,
  program: ProgramName,
  provider: nullable(text),
  name: text,
  key: text,
  endpoint: text,
});
export type AddKeyOn = MessageOf<typeof addKeyFields>;
export const addKeyOn = filledSince({ provider: null }, addKeyFields);

export type HomeState = "signedIn" | "signedOut" | "unknown";

export type AccountSpent = {
  readonly window: string;
  readonly until: At | null;
  readonly reason: string | null;
};

export type DailyReset = { readonly at: string; readonly zone: string };

export type AccountRow =
  | { readonly kind: "own"; readonly spent: AccountSpent | null }
  | {
      readonly kind: "home";
      readonly name: string;
      readonly home: string;
      readonly state: HomeState;
      readonly spent: AccountSpent | null;
    }
  | {
      readonly kind: "tag";
      readonly name: string;
      readonly reset: DailyReset | null;
      readonly spent: AccountSpent | null;
    };

export type AccountsTaken = "home" | "tag" | "none";

export type SignsIn = "here" | "none" | "afterUpdate";

export type ProgramAccounts = {
  readonly keys?: readonly KeyInfo[];
  readonly program: ProgramName;
  readonly shown: string;
  readonly adapter: string;
  readonly takes: AccountsTaken;
  readonly signsIn: SignsIn;
  readonly underWay: readonly SignInUnderWay[];
  readonly accounts: readonly AccountRow[];
};

export type AccountsOn = { readonly machine: string };

export type AccountOn = {
  readonly machine: string;
  readonly program: ProgramName;
  readonly name: string;
};

export type AccountSchedule = {
  readonly machine: string;
  readonly program: ProgramName;
  readonly name: string;
  readonly reset: DailyReset | null;
};

export type SignInAccount =
  { readonly kind: "own" } | { readonly kind: "home"; readonly name: string };

export type SignInOn = {
  readonly machine: string;
  readonly program: ProgramName;
  readonly account: SignInAccount;
};

export type SignInCode =
  | { readonly kind: "shown"; readonly code: string }
  | { readonly kind: "asked" };

export type SignInPage =
  | { readonly kind: "anywhere"; readonly url: string }
  | {
      readonly kind: "onItsMachine";
      readonly url: string;
      readonly said: readonly string[];
    };

export type SignInStarted = {
  readonly key: string;
  readonly page: SignInPage;
  readonly code: SignInCode;
};

export type SignInKeyOn = { readonly machine: string; readonly key: string };

export type SignInCodeOn = {
  readonly machine: string;
  readonly key: string;
  readonly code: string;
};

export type SignInStatus =
  | { readonly kind: "waiting" }
  | { readonly kind: "checking"; readonly startOver: boolean }
  | { readonly kind: "signedIn" }
  | {
      readonly kind: "failed";
      readonly why: string;
      readonly said: readonly string[];
    };

export type SignInStanding = {
  readonly step: number;
  readonly status: SignInStatus;
};

export type SignInUnderWay = {
  readonly account: SignInAccount;
  readonly started: SignInStarted;
  readonly standing: SignInStanding;
};

export type SettingOn = {
  readonly machine: string;
  readonly id: SettingId;
  readonly path: readonly string[];
  readonly value: Json;
};

const spentFields = {
  window: text,
  until: nullable(at),
  reason: nullable(text),
};
const accountSpent = struct<AccountSpent>(spentFields);
export type QuotaSnapshot = AccountSpent & { readonly occurrence: number };
const quotaSnapshot = struct<QuotaSnapshot>({
  ...spentFields,
  occurrence: whole,
});

export const dailyReset = struct<DailyReset>({ at: text, zone: text });

export const accountRow = droppedSince(
  ["signIn"],
  union<AccountRow>({
    own: { spent: nullable(accountSpent) },
    home: {
      name: text,
      home: text,
      state: words<HomeState>(["signedIn", "signedOut", "unknown"]),
      spent: nullable(accountSpent),
    },
    tag: {
      name: text,
      reset: nullable(dailyReset),
      spent: nullable(accountSpent),
    },
  }),
);

const signInAccount = union<SignInAccount>({ own: {}, home: { name: text } });

export const signInStarted = struct<SignInStarted>({
  key: text,
  page: union<SignInPage>({
    anywhere: { url: text },
    onItsMachine: { url: text, said: list(text) },
  }),
  code: union<SignInCode>({ shown: { code: text }, asked: {} }),
});

const statusFields = union<SignInStatus>({
  waiting: {},
  checking: { startOver: flag },
  signedIn: {},
  failed: { why: text, said: list(text) },
});

export const signInStatus: Shaped<SignInStatus> = kindFilledSince(
  "failed",
  { said: [] },
  statusFields,
);

export const signInStanding = struct<SignInStanding>({
  step: whole,
  status: signInStatus,
});

const signInUnderWay = struct<SignInUnderWay>({
  account: signInAccount,
  started: signInStarted,
  standing: signInStanding,
});

export type SignInOpen = Pick<SignInUnderWay, "started" | "standing">;

export const signInOpen = struct<SignInOpen>({
  started: signInStarted,
  standing: signInStanding,
});

const BEFORE_SIGN_IN: Pick<ProgramAccounts, "signsIn" | "underWay"> = {
  signsIn: "afterUpdate",
  underWay: [],
};

const programFields = {
  program: ProgramName,
  shown: text,
  adapter: text,
  takes: words<AccountsTaken>(["home", "tag", "none"]),
  signsIn: words<SignsIn>(["here", "none", "afterUpdate"]),
  underWay: list(signInUnderWay),
  accounts: list(accountRow),
};
const previous = struct(programFields);
const withKeys = struct({ ...programFields, keys: list(keyInfo) });
export const programAccounts = filledSince(
  BEFORE_SIGN_IN,
  shaped<ProgramAccounts>(
    { either: [previous.shape, withKeys.shape] },
    (value, where, refuse) =>
      (isRecord(value) && "keys" in value ? withKeys : previous).decode(
        value,
        where,
        refuse,
      ),
  ),
);

export const accountsOn = struct<AccountsOn>({ machine: text });

export const accountOn = struct<AccountOn>({
  machine: text,
  program: ProgramName,
  name: text,
});

export const accountSchedule = struct<AccountSchedule>({
  machine: text,
  program: ProgramName,
  name: text,
  reset: nullable(dailyReset),
});

export type RetryOffer = Omit<SignInOn, "machine"> & {
  readonly spent: QuotaSnapshot;
};
const retryFields = {
  program: ProgramName,
  account: signInAccount,
  spent: quotaSnapshot,
};
export const retryOffer = struct<RetryOffer>(retryFields);
export type AccountRetry = AccountsOn &
  Omit<RetryOffer, "account"> & { readonly account: PickedCredential };
export const accountRetry = struct<AccountRetry>({
  machine: text,
  ...retryFields,
  account: pickedCredential,
});

export const programProvider = message({
  id: text,
  how: words(["signIn", "key", "unknown"] as const),
  models: whole,
  spent: nullable(quotaSnapshot),
});
export type ProgramProvider = MessageOf<typeof programProvider>;
export type SignedInHow = ProgramProvider["how"];
export const keysTaken = variants({
  asked: { name: text, address: text },
  known: {},
});
export type KeysTaken = MessageOf<typeof keysTaken>;
export const programProviders = message({
  keys: nullable(keysTaken),
  providers: list(programProvider),
  named: list(
    message({
      tag: text,
      provider: nullable(text),
      spent: nullable(quotaSnapshot),
    }),
  ),
});
export type ProgramProviders = MessageOf<typeof programProviders>;
export const providersAsked = message({ machine: text, program: ProgramName });

export const signInOn = struct<SignInOn>({
  machine: text,
  program: ProgramName,
  account: signInAccount,
});

export const signInKeyOn = struct<SignInKeyOn>({ machine: text, key: text });

export const signInCodeOn = struct<SignInCodeOn>({
  machine: text,
  key: text,
  code: text,
});

export const settingOn = struct<SettingOn>({
  machine: text,
  id: SettingId,
  path: list(text),
  value: json,
});

export const RESET_WINDOW = "budget";
