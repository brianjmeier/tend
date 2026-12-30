import { useId, useState, type ReactNode } from "react";

import type {
  Call,
  Refused,
  Waits,
} from "../../../../../../packages/client/src/index";
import {
  type RetryOffer,
  type QuotaSnapshot,
  CREDENTIAL_WORDS,
  limitKindWords,
  OWN_SIGN_IN_WORDS,
  type AccountRow,
  type AccountSpent,
  type Answer,
  type DailyReset,
  type ProgramAccounts,
  type ProgramName,
  type ProgramProvider,
  type ProgramProviders,
  type KeysTaken,
  credentialOf,
  type PickedCredential,
  providerName,
  type SignInAccount,
  type SignInStanding,
  type SignInStarted,
  type SignInUnderWay,
  type SignsIn,
} from "../../../../../../packages/protocol/src/index";
import { Select } from "../../../kit/select";
import { TimeOfDay } from "../../../kit/time-field";
import { SecretEntry } from "../../../kit/secret-entry";
import { FIELD } from "../../../kit/field";
import { cx } from "../../../kit/icons";
import { FOCUS_RING, Press, ROW_PRESS, TYPED } from "../../../kit/primitives";
import { ComboboxFace, type HeldPress } from "./combobox-face";
import { IN_THE_WINDOW, OverlaysIn } from "../../place";
import { savedNoticeOf } from "../../../outcome";
import { instantWords, type ViewerClock } from "../../../transcript/turn-time";
import { LeadLine, Note } from "../../../settings/note";
import { ROW_LINE, SUB } from "../../../settings/row";
import { StatusRow, type RowStatus } from "../../../settings/status-row";
import { RowLabel, subLine } from "../../../settings/row-label";
import { ProgramMark } from "../../../kit/program-mark";
import type { StatusTone } from "../../../kit/status";
import { MenuButton, menuGroups, type MenuItem } from "../../../kit/menu";
import { useAccounts } from "./use-accounts";
import type { ProgramParts } from "../../../settings/accounts-here";
import {
  SignInPanel,
  SignInPress,
  useSignIn,
  type SignInWhere,
} from "../../../settings/sign-in";
import { GlyphPress } from "../../../kit/glyph-press";

export type AccountCalls = {
  readonly addKey: (
    program: ProgramName,
    name: string,
    key: string,
    endpoint: string,
    provider: string | null,
  ) => Promise<Answer | Refused | Waits>;
  readonly providers: (
    program: ProgramName,
  ) => Promise<ProgramProviders | Refused | Waits>;
  readonly list: () => Promise<readonly ProgramAccounts[] | Refused | Waits>;
  readonly add: (
    program: ProgramName,
    name: string,
  ) => Promise<Answer | Refused | Waits>;
  readonly remove: (
    program: ProgramName,
    name: string,
  ) => Promise<Answer | Refused | Waits>;
  readonly retryable: () => Promise<readonly RetryOffer[] | Refused | Waits>;
  readonly retry: (
    program: ProgramName,
    account: PickedCredential,
    spent: QuotaSnapshot,
  ) => Promise<Answer | Refused | Waits>;
  readonly schedule: (
    program: ProgramName,
    name: string,
    reset: DailyReset | null,
  ) => Promise<Answer | Refused | Waits>;
  readonly signIn: (
    program: ProgramName,
    account: SignInAccount,
  ) => Promise<SignInStarted | Refused | Waits>;
  readonly finishSignIn: (
    key: string,
    code: string,
  ) => Promise<SignInStanding | Refused | Waits>;
  readonly signInStatus: (
    key: string,
  ) => Promise<SignInStanding | Refused | Waits>;
  readonly cancelSignIn: (
    key: string,
  ) => Promise<SignInStanding | Refused | Waits>;
};

export const accountCalls = (call: Call, machine: string): AccountCalls => ({
  list: () => call("accounts.list", { machine }),
  addKey: (program, name, key, endpoint, provider) =>
    call("accounts.addKey", {
      machine,
      program,
      provider,
      name,
      key,
      endpoint,
    }),
  providers: (program) => call("accounts.providers", { machine, program }),
  add: (program, name) => call("accounts.add", { machine, program, name }),
  remove: (program, name) =>
    call("accounts.remove", { machine, program, name }),
  retryable: () => call("accounts.retryable", { machine }),
  retry: (program, account, spent) =>
    call("accounts.retry", { machine, program, account, spent }),
  schedule: (program, name, reset) =>
    call("accounts.schedule", { machine, program, name, reset }),
  signIn: (program, account) =>
    call("accounts.signIn.begin", { machine, program, account }),
  finishSignIn: (key, code) =>
    call("accounts.signIn.complete", { machine, key, code }),
  signInStatus: (key) => call("accounts.signIn.status", { machine, key }),
  cancelSignIn: (key) => call("accounts.signIn.cancel", { machine, key }),
});

const SIGNED_OUT = "signed_out";

const STATE_WORDS = {
  signedIn: "signed in",
  signedOut: "signed out",
  unknown: "unknown",
} as const;

const STATE_TONES: Readonly<Record<keyof typeof STATE_WORDS, StatusTone>> = {
  signedIn: "fine",
  signedOut: "waits",
  unknown: "off",
};

type Clock = { readonly now: number; readonly viewer: ViewerClock };

export const spentWords = (
  spent: AccountSpent,
  clock: Clock,
): string | null => {
  if (spent.window === SIGNED_OUT) return null;
  const frees =
    spent.until === null
      ? "no reset time given"
      : `frees at ${instantWords(Date.parse(spent.until), clock.now, clock.viewer)}`;
  return [limitKindWords(spent.window, spent.reason), frees].join(" · ");
};

const spentStatus = (spent: AccountSpent): RowStatus =>
  spent.window === SIGNED_OUT
    ? { tone: STATE_TONES.signedOut, words: STATE_WORDS.signedOut }
    : { tone: "warn", words: spent.reason ?? "limit reached" };

const troubleOf = (row: AccountRow): readonly RowStatus[] => {
  if (row.spent !== null) return [spentStatus(row.spent)];
  return row.kind === "home" && row.state === "signedOut"
    ? [{ tone: STATE_TONES.signedOut, words: STATE_WORDS.signedOut }]
    : [];
};

const holdsAny = (row: AccountRow): boolean =>
  row.kind !== "own" || row.spent !== null;

const limitedWords = (count: number): string =>
  count === 1 ? "1 at its limit" : `${count} at their limit`;

const troubleStanding = (accounts: ListedAccounts): RowStatus | null => {
  const rows = accounts.accounts;
  const troubles = [
    ...rows.flatMap(troubleOf),
    ...accounts.providers.flatMap(({ spent }) =>
      spent === null ? [] : [spentStatus(spent)],
    ),
  ];
  const [first] = troubles;
  if (first === undefined) return null;
  if (rows.filter(holdsAny).length + accounts.providers.length <= 1)
    return first;
  const signedOut = troubles.filter((one) => one.tone === "waits").length;
  return signedOut > 0
    ? {
        tone: STATE_TONES.signedOut,
        words: `${signedOut} ${STATE_WORDS.signedOut}`,
      }
    : { tone: "warn", words: limitedWords(troubles.length) };
};

const HOW_WORDS: Readonly<Record<ProgramProvider["how"], string | null>> = {
  signIn: "Signed in",
  key: "API key",
  unknown: null,
};

const programStanding = (accounts: ListedAccounts): RowStatus | null => {
  const trouble = troubleStanding(accounts);
  if (trouble !== null) return trouble;
  const homes = accounts.accounts.filter((row) => row.kind === "home");
  if (homes.length === 0) return null;
  const state = homes.some((row) => row.state === "signedIn")
    ? "signedIn"
    : "unknown";
  return { tone: STATE_TONES[state], words: STATE_WORDS[state] };
};

const providerOfKey = (
  { named }: ListedAccounts,
  tag: string,
): string | null => {
  const provider = named.find((one) => one.tag === tag)?.provider ?? null;
  return provider === null ? null : providerName(provider);
};

const spentOn = (
  { named }: ListedAccounts,
  tag: string,
): QuotaSnapshot | null => named.find((one) => one.tag === tag)?.spent ?? null;

const UNDER_NAME = "row-inset-5.5";

const hostOf = (endpoint: string): string =>
  URL.canParse(endpoint) ? new URL(endpoint).host : endpoint;

const OWN_ONLY = "Runs on the machine's own sign-in";

const namesOf = (accounts: ListedAccounts): string => {
  const named = accounts.accounts.flatMap((row) =>
    row.kind === "own"
      ? []
      : [accounts.keys?.find((k) => k.tag === row.name)?.label ?? row.name],
  );
  const names = [
    ...accounts.providers.map(({ id }) => providerName(id)),
    ...named,
  ];
  return names.length === 0 ? OWN_ONLY : names.join(" · ");
};

const standing = (
  spent: AccountSpent | null,
  state: keyof typeof STATE_WORDS | null,
): RowStatus | null => {
  if (spent !== null) return spentStatus(spent);
  return state === null
    ? null
    : { tone: STATE_TONES[state], words: STATE_WORDS[state] };
};

const resetWords = (reset: DailyReset | null): string =>
  reset === null ? "Set daily reset" : `Resets daily ${reset.at} ${reset.zone}`;

const resetLine = (reset: DailyReset | null): string | null =>
  reset === null ? null : `resets daily ${reset.at} ${reset.zone}`;

type Draft = { readonly at: string; readonly zone: string };

const INPUT = cx(
  "h-6 min-w-0 rounded-press border border-line-strong bg-card px-2 font-mono text-ui text-ink placeholder:text-faint",
  FOCUS_RING,
);

function ZonePick({
  name,
  zone,
  onPick,
}: {
  readonly name: string;
  readonly zone: string;
  readonly onPick: (zone: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const close = {
    word: "Close",
    sentence: `Keep ${zone} as the zone ${name} resets in.`,
    act: () => setOpen(false),
  };
  const pick = (one: string): HeldPress => ({
    glyph: "clock",
    press: {
      word: one,
      sentence: `Reset ${name} daily in ${one}.`,
      act: () => {
        onPick(one);
        setOpen(false);
      },
    },
  });
  return (
    <>
      <span className="text-meta text-muted">in</span>
      <Press kind="quiet" icon="clock" onClick={() => setOpen(true)}>
        {zone}
      </Press>
      {open ? (
        <OverlaysIn place={IN_THE_WINDOW}>
          <ComboboxFace
            name={`The zone ${name} resets in`}
            close={close}
            presses={[
              "UTC",
              ...Intl.supportedValuesOf("timeZone").filter(
                (one) => one !== "UTC",
              ),
            ].map(pick)}
          />
        </OverlaysIn>
      ) : null}
    </>
  );
}

function Schedule({
  name,
  reset,
  onSave,
  onCancel,
}: {
  readonly name: string;
  readonly reset: DailyReset | null;
  readonly onSave: (reset: DailyReset | null) => void;
  readonly onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Draft>({
    at: reset?.at ?? "00:00",
    zone: reset?.zone ?? "UTC",
  });
  return (
    <div
      data-account-schedule=""
      className="flex flex-wrap items-center gap-2 py-1 pl-[22px]"
    >
      <span className="text-meta text-muted">Budget resets daily at</span>
      <TimeOfDay
        label={`${name} resets daily at`}
        value={draft.at}
        onSet={(at) => setDraft({ ...draft, at })}
      />
      <ZonePick
        name={name}
        zone={draft.zone}
        onPick={(zone) => setDraft({ ...draft, zone })}
      />
      <Press
        kind="quiet"
        icon="check"
        onClick={() => onSave({ at: draft.at.trim(), zone: draft.zone.trim() })}
      >
        Save
      </Press>
      {reset === null ? null : (
        <Press kind="ghost" icon="undo" onClick={() => onSave(null)}>
          No daily reset
        </Press>
      )}
      <GlyphPress
        glyph="x"
        words={`Cancel the daily reset of ${name}`}
        keys={null}
        look="row"
        current={false}
        disabled={false}
        onPress={onCancel}
      />
    </div>
  );
}

function AddForm({
  program,
  kind,
  onAdd,
  onClose,
}: {
  readonly program: string;
  readonly kind: string;
  readonly onAdd: (name: string) => Promise<string | null>;
  readonly onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [why, setWhy] = useState<string | null>(null);
  const close = (): void => {
    setWhy(null);
    onClose();
  };
  const add = async (): Promise<void> => {
    const typed = name.trim();
    if (typed === "") return;
    const refused = await onAdd(typed);
    if (refused === null) return close();
    setWhy(refused);
  };
  return (
    <div className={UNDER_NAME}>
      <div className={ROW_LINE}>
        <input
          type="text"
          {...TYPED}
          aria-label={`New ${program} ${kind} name`}
          placeholder={`${kind} name`}
          autoFocus
          value={name}
          className={cx(INPUT, "w-[180px]")}
          onChange={(event) => setName(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing)
              void add();
            if (event.key === "Escape") close();
          }}
        />
        <Press kind="quiet" icon="check" onClick={() => void add()}>
          Add
        </Press>
        <GlyphPress
          glyph="x"
          words={`Cancel the new ${program} ${kind}`}
          keys={null}
          look="row"
          current={false}
          disabled={false}
          onPress={close}
        />
      </div>
      <Note notice={why === null ? null : { words: why, tone: "error" }} />
    </div>
  );
}

type Signable = Exclude<AccountRow, { readonly kind: "tag" }>;

const signedOutBy = (spent: AccountSpent | null): boolean =>
  spent !== null && spent.window === SIGNED_OUT;

const offersSignIn = (row: Signable): boolean =>
  row.kind === "own"
    ? signedOutBy(row.spent)
    : row.state !== "signedIn" || signedOutBy(row.spent);

const signInAccountOf = (row: Signable): SignInAccount =>
  row.kind === "own" ? { kind: "own" } : { kind: "home", name: row.name };

const sameSignIn = (one: SignInAccount, other: SignInAccount): boolean =>
  one.kind === "own"
    ? other.kind === "own"
    : other.kind === "home" && other.name === one.name;

export type AccountsWhere = SignInWhere;

const placeName = (where: AccountsWhere): string =>
  where.kind === "here" ? "This machine" : where.name;

type Act = (
  call: () => Promise<Answer | Refused | Waits>,
) => Promise<string | null>;

type Signs = {
  readonly retries: readonly RetryOffer[];
  readonly shown: string;
  readonly signsIn: SignsIn;
  readonly underWay: readonly SignInUnderWay[];
  readonly where: AccountsWhere;
};

const removeItem = (act: () => void): MenuItem => ({
  kind: "danger",
  label: "Remove",
  icon: "trash",
  onSelect: act,
});

function More({
  name,
  items,
}: {
  readonly name: string;
  readonly items: readonly MenuItem[][];
}) {
  return (
    <MenuButton
      items={menuGroups(...items)}
      label={`More for ${name}`}
      width={240}
      disabled={false}
    />
  );
}

function Account({
  row,
  program,
  signs,
  clock,
  calls,
  act,
  reread,
}: {
  readonly row: Signable;
  readonly program: ProgramName;
  readonly signs: Signs;
  readonly clock: Clock;
  readonly calls: AccountCalls;
  readonly act: Act;
  readonly reread: () => Promise<void>;
}) {
  const spent = row.spent === null ? null : spentWords(row.spent, clock);
  const underWay =
    signs.underWay.find((one) =>
      sameSignIn(one.account, signInAccountOf(row)),
    ) ?? null;
  return (
    <SignableAccount
      row={row}
      program={program}
      signs={signs}
      underWay={underWay}
      spent={spent}
      calls={calls}
      act={act}
      reread={reread}
    />
  );
}

const countOf = (models: number): string =>
  models === 1 ? "1 model" : `${models} models`;

function TryAgain({ onPress }: { readonly onPress: () => void }) {
  return (
    <Press kind="quiet" icon="retry" onClick={onPress}>
      Try again now
    </Press>
  );
}

function UpdateFirst({ where }: { readonly where: AccountsWhere }) {
  return (
    <p className="m-0 py-1 text-meta text-muted">{`${placeName(where)} must be updated before this account can be signed in from here.`}</p>
  );
}

function SignableAccount({
  row,
  program,
  signs,
  underWay,
  spent,
  calls,
  act,
  reread,
}: {
  readonly row: Signable;
  readonly program: ProgramName;
  readonly signs: Signs;
  readonly underWay: SignInUnderWay | null;
  readonly spent: string | null;
  readonly calls: AccountCalls;
  readonly act: Act;
  readonly reread: () => Promise<void>;
}) {
  const account = signInAccountOf(row);
  const { signing, begin, finish, cancel } = useSignIn(
    {
      begin: () => calls.signIn(program, account),
      finish: calls.finishSignIn,
      status: calls.signInStatus,
      cancel: calls.cancelSignIn,
    },
    underWay,
    { kind: "own", signedIn: reread },
  );
  const held = signs.retries.find(
    ({ account: candidate, spent }) =>
      sameSignIn(candidate, account) &&
      row.spent !== null &&
      spent.window === row.spent.window &&
      spent.until === row.spent.until &&
      spent.reason === row.spent.reason,
  )?.spent;
  const mayBeOut = offersSignIn(row);
  const resting = signing.kind === "idle" || signing.kind === "refused";
  const press =
    signs.signsIn === "here" && mayBeOut && resting ? (
      <SignInPress onPress={() => void begin()} />
    ) : held !== undefined ? (
      <TryAgain
        onPress={() => void act(() => calls.retry(program, account, held))}
      />
    ) : null;
  const updateFirst =
    signs.signsIn === "afterUpdate" && mayBeOut ? (
      <UpdateFirst where={signs.where} />
    ) : null;
  const panel = (
    <SignInPanel
      shown={signs.shown}
      signing={signing}
      where={signs.where}
      onFinish={(started, code) => void finish(started, code)}
      onStartOver={() => void begin()}
      onCancel={() => void cancel()}
    />
  );
  const under =
    signing.kind === "idle" && updateFirst === null ? null : (
      <>
        {updateFirst}
        {panel}
      </>
    );
  if (row.kind === "own")
    return (
      <StatusRow
        marks={{ "data-account-row": `${program}/own` }}
        title={<RowLabel label={OWN_SIGN_IN_WORDS} sub={spent} />}
        status={standing(row.spent, null)}
        press={press}
        more={null}
        under={under}
      />
    );
  return (
    <StatusRow
      marks={{ "data-account-row": `${program}/${row.name}` }}
      title={<RowLabel label={row.name} sub={subLine(["Account", spent])} />}
      status={standing(row.spent, row.state)}
      press={press}
      more={
        <More
          name={row.name}
          items={[
            [{ kind: "note", label: row.home }],
            [removeItem(() => void act(() => calls.remove(program, row.name)))],
          ]}
        />
      }
      under={under}
    />
  );
}

function KeyAccount({
  row,
  label,
  again,
  facts,
  program,
  spent,
  calls,
  act,
}: {
  readonly label: string;
  readonly again: QuotaSnapshot | null;
  readonly facts: readonly (string | null)[];
  readonly row: Extract<AccountRow, { readonly kind: "tag" }>;
  readonly program: ProgramName;
  readonly spent: string | null;
  readonly calls: AccountCalls;
  readonly act: Act;
}) {
  const [scheduling, setScheduling] = useState(false);
  const scheduled = async (reset: DailyReset | null): Promise<void> => {
    if ((await act(() => calls.schedule(program, row.name, reset))) === null)
      setScheduling(false);
  };
  return (
    <StatusRow
      marks={{ "data-account-row": `${program}/${row.name}` }}
      title={
        <RowLabel
          label={label}
          sub={subLine(["Key", ...facts, resetLine(row.reset), spent])}
        />
      }
      status={standing(row.spent, null)}
      press={
        again === null ? null : (
          <TryAgain
            onPress={() =>
              void act(() =>
                calls.retry(program, { kind: "tag", name: row.name }, again),
              )
            }
          />
        )
      }
      more={
        <More
          name={label}
          items={[
            [
              {
                kind: "glyph",
                label: resetWords(row.reset),
                icon: "clock",
                onSelect: () => setScheduling(true),
              },
            ],
            [removeItem(() => void act(() => calls.remove(program, row.name)))],
          ]}
        />
      }
      under={
        scheduling ? (
          <Schedule
            name={label}
            reset={row.reset}
            onSave={(reset) => void scheduled(reset)}
            onCancel={() => setScheduling(false)}
          />
        ) : null
      }
    />
  );
}

function ProviderSignIn({
  one,
  program,
  clock,
  onRetry,
}: {
  readonly one: ProgramProvider;
  readonly program: ProgramName;
  readonly clock: Clock;
  readonly onRetry: (spent: QuotaSnapshot) => void;
}) {
  const { id, how, models, spent } = one;
  return (
    <StatusRow
      marks={{ "data-account-row": `${program}/${id}` }}
      title={
        <RowLabel
          label={providerName(id)}
          sub={subLine([
            HOW_WORDS[how],
            countOf(models),
            spent === null ? null : spentWords(spent, clock),
          ])}
        />
      }
      status={standing(spent, null)}
      press={
        spent !== null ? <TryAgain onPress={() => onRetry(spent)} /> : null
      }
      more={null}
      under={null}
    />
  );
}

const shownRow =
  (accounts: ProgramAccounts) =>
  (row: AccountRow): boolean =>
    row.kind !== "own" ||
    row.spent !== null ||
    accounts.underWay.some((one) => one.account.kind === "own");

function ProgramHead({
  accounts,
  status,
  on,
  open,
  list,
  onOpen,
  items,
}: {
  readonly accounts: ListedAccounts;
  readonly status: RowStatus | null;
  readonly on: string | null;
  readonly open: boolean | null;
  readonly list: string;
  readonly onOpen: () => void;
  readonly items: readonly MenuItem[];
}) {
  const head = (
    <>
      <span className="flex min-w-0 items-center gap-2">
        <ProgramMark kind={accounts.adapter} size={14} />
        <span data-row-label="" className="min-w-0 break-words font-semibold">
          {accounts.shown}
        </span>
      </span>
      <span
        data-row-sub=""
        className={cx(SUB, "pl-[22px] [overflow-wrap:anywhere]")}
      >
        {subLine([namesOf(accounts), on === null ? null : `on ${on}`])}
      </span>
    </>
  );
  return (
    <StatusRow
      marks={{ "data-program-row": accounts.program }}
      title={
        open === null ? (
          <span className="flex min-w-0 flex-1 flex-col">{head}</span>
        ) : (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={list}
            className={cx(ROW_PRESS, "-my-1 flex min-w-0 flex-1 flex-col")}
            onClick={onOpen}
          >
            {head}
          </button>
        )
      }
      status={status}
      under={null}
      press={null}
      more={
        items.length === 0 ? null : (
          <More name={accounts.shown} items={[[...items]]} />
        )
      }
    />
  );
}

function AddKeyForm({
  accounts,
  add,
  reread,
  onClose,
}: {
  readonly accounts: ListedAccounts;
  readonly add: AccountCalls["addKey"];
  readonly reread: () => Promise<void>;
  readonly onClose: () => void;
}) {
  const asksAddress = accounts.takesKeys?.address === "asked";
  const choices = accounts.providers.map(({ id }) => ({
    value: id,
    label: providerName(id),
  }));
  const [provider, setProvider] = useState(
    asksAddress ? null : (choices[0]?.value ?? null),
  );
  const usual =
    provider === null ? "Anthropic API" : `${providerName(provider)} 2`;
  const [name, setName] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [why, setWhy] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = "flex min-w-[min(100%,200px)] flex-1 flex-col gap-1 text-meta";
  return (
    <div
      role="group"
      aria-label={`New API key for ${accounts.shown}`}
      className={cx("flex min-w-0 flex-col gap-3 py-3", UNDER_NAME)}
    >
      <div className="flex min-w-0 flex-wrap gap-3">
        <label className={field}>
          Name
          <input
            {...TYPED}
            className={FIELD}
            maxLength={64}
            placeholder={usual}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {asksAddress ? (
          <label className={field}>
            Address
            <input
              {...TYPED}
              className={FIELD}
              type="url"
              placeholder="https://api.anthropic.com"
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
            />
          </label>
        ) : (
          <div className={field}>
            Provider
            <Select
              label="Provider"
              className={FIELD}
              value={provider}
              options={choices}
              onChoose={setProvider}
            />
          </div>
        )}
      </div>
      {busy ? (
        <span role="status" className="text-meta text-muted">
          Connecting…
        </span>
      ) : (
        <SecretEntry
          label="API key"
          onCancel={onClose}
          onSave={async (key) => {
            setBusy(true);
            const issue = savedNoticeOf(
              await add(
                accounts.program,
                name.trim() || usual,
                key,
                endpoint.trim(),
                provider,
              ),
            );
            setBusy(false);
            setWhy(issue);
            if (issue !== null) return;
            onClose();
            await reread();
          }}
        />
      )}
      <Note notice={why === null ? null : { words: why, tone: "error" }} />
    </div>
  );
}

export type ListedAccounts = ProgramAccounts & {
  readonly retries: readonly RetryOffer[];
  readonly providers: readonly ProgramProvider[];
  readonly takesKeys: KeysTaken | null;
  readonly named: ProgramProviders["named"];
};

export function AccountsOf({
  accounts,
  where,
  clock,
  calls,
  reread,
  children,
}: {
  readonly accounts: ListedAccounts;
  readonly where: AccountsWhere;
  readonly clock: Clock;
  readonly calls: AccountCalls;
  readonly reread: () => Promise<void>;
  readonly children: (parts: ProgramParts) => ReactNode;
}) {
  const list = useId();
  const [why, setWhy] = useState<string | null>(null);
  const [adding, setAdding] = useState<"account" | "key" | null>(null);
  const [open, setOpen] = useState(
    accounts.underWay.length > 0 || !!accounts.keys?.length,
  );
  const act = async (
    call: () => Promise<Answer | Refused | Waits>,
  ): Promise<string | null> => {
    const refused = savedNoticeOf(await call());
    setWhy(refused);
    await reread();
    return refused;
  };
  const { program, shown, takes } = accounts;
  const rows = accounts.accounts.filter(shownRow(accounts));
  const takesAKey =
    accounts.takesKeys?.address === "asked" ||
    (accounts.takesKeys !== null && accounts.providers.length > 0);
  const addsKeys = where.kind === "here" && takesAKey;
  const adds = (what: "account" | "key") => () => {
    setOpen(true);
    setAdding(what);
  };
  const items: readonly MenuItem[] = [
    ...(takes === "none"
      ? []
      : [
          {
            kind: "glyph",
            label: `Add ${CREDENTIAL_WORDS[takes]}`,
            icon: "plus",
            onSelect: adds("account"),
          } as const,
        ]),
    ...(takesAKey && where.kind === "away"
      ? [
          {
            kind: "note",
            label: `Add an API key on ${where.name} itself.`,
          } as const,
        ]
      : []),
    ...(!addsKeys
      ? []
      : [
          {
            kind: "glyph",
            label: "Add API key",
            icon: "key",
            onSelect: adds("key"),
          } as const,
        ]),
  ];
  const listing = open && rows.length + accounts.providers.length > 0;
  const body =
    !listing && adding === null && why === null ? null : (
      <>
        {listing ? (
          <ul
            id={list}
            aria-label={shown}
            className="m-0 list-none p-0 [&>li>[data-account-row]]:row-inset-5.5 [&>li:last-child>[data-account-row]]:border-b-0"
          >
            {accounts.providers.map((one) => (
              <li key={`provider ${one.id}`} data-list-item="">
                <ProviderSignIn
                  one={one}
                  program={program}
                  clock={clock}
                  onRetry={(spent) =>
                    void act(() =>
                      calls.retry(
                        program,
                        credentialOf({ kind: "signIn", provider: one.id }),
                        spent,
                      ),
                    )
                  }
                />
              </li>
            ))}
            {rows.map((row) => {
              const api =
                row.kind === "tag"
                  ? accounts.keys?.find((k) => k.tag === row.name)
                  : null;
              return (
                <li
                  key={row.kind === "own" ? "own" : row.name}
                  data-list-item=""
                >
                  {row.kind === "tag" ? (
                    <KeyAccount
                      row={row}
                      label={api?.label ?? row.name}
                      again={spentOn(accounts, row.name)}
                      facts={[
                        providerOfKey(accounts, row.name),
                        api ? hostOf(api.endpoint) || null : null,
                      ]}
                      program={program}
                      spent={
                        row.spent === null ? null : spentWords(row.spent, clock)
                      }
                      calls={calls}
                      act={act}
                    />
                  ) : (
                    <Account
                      row={row}
                      program={program}
                      signs={{
                        shown,
                        retries: accounts.retries,
                        signsIn: accounts.signsIn,
                        underWay: accounts.underWay,
                        where,
                      }}
                      clock={clock}
                      calls={calls}
                      act={act}
                      reread={reread}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}
        {adding === "key" && addsKeys ? (
          <AddKeyForm
            accounts={accounts}
            add={calls.addKey}
            reread={reread}
            onClose={() => setAdding(null)}
          />
        ) : null}
        {takes !== "none" && adding === "account" ? (
          <AddForm
            program={shown}
            kind={CREDENTIAL_WORDS[takes]}
            onAdd={async (name) => {
              const refused = savedNoticeOf(await calls.add(program, name));
              if (refused === null) await reread();
              return refused;
            }}
            onClose={() => setAdding(null)}
          />
        ) : null}
        {why === null ? null : (
          <div className={UNDER_NAME}>
            <Note notice={{ words: why, tone: "error" }} />
          </div>
        )}
      </>
    );
  return children({
    names: namesOf(accounts),
    standing: programStanding(accounts),
    items,
    open: rows.length + accounts.providers.length === 0 ? null : open,
    list,
    onOpen: () => setOpen(!open),
    body,
  });
}

export function Program({
  on,
  ...of
}: Omit<Parameters<typeof AccountsOf>[0], "children"> & {
  readonly on: string | null;
}) {
  const { program, shown } = of.accounts;
  return (
    <AccountsOf {...of}>
      {({ open, list, onOpen, items, body, standing }) => (
        <section
          aria-label={`${shown} accounts`}
          data-account-program={program}
        >
          <ProgramHead
            accounts={of.accounts}
            status={standing}
            on={on}
            open={open}
            list={list}
            onOpen={onOpen}
            items={items}
          />
          {body}
        </section>
      )}
    </AccountsOf>
  );
}

export function AccountsSection({
  calls,
  machine,
  on,
  where,
  now,
  viewer,
}: {
  readonly calls: AccountCalls;
  readonly machine: string;
  readonly on: string | null;
  readonly where: AccountsWhere;
  readonly now: number;
  readonly viewer: ViewerClock;
}) {
  const { listing, read } = useAccounts(calls);
  return (
    <section aria-label="Accounts" data-accounts={machine}>
      {listing.kind === "reading" ? (
        <LeadLine words="Reading the accounts." tone="quiet" />
      ) : null}
      {listing.kind === "refused" ? (
        <LeadLine words={listing.why} tone="error" />
      ) : null}
      {listing.kind === "read" && listing.programs.length === 0 ? (
        <p className="m-0 py-3 text-meta text-muted">
          No program here takes an account yet. Add one that does, such as
          Claude Code, under Programs, and its accounts show here.
        </p>
      ) : null}
      {listing.kind === "read"
        ? listing.programs.map((accounts) => (
            <Program
              key={accounts.program}
              accounts={accounts}
              on={on}
              where={where}
              clock={{ now, viewer }}
              calls={calls}
              reread={read}
            />
          ))
        : null}
    </section>
  );
}
